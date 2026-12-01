import { randomBytes } from 'node:crypto';
import { createDbClient } from './db';
import type { DbClient } from './db';
import { loadE2EEnv } from './env';
import type { E2EEnv } from './env';
import type { HttpClient, HttpResponse } from './http';

export type PlatformRoleCode =
  | 'sys_admin'
  | 'app_owner'
  | 'billing_manager'
  | 'support_agent'
  | 'sales_manager'
  | 'auditor';

export interface ProvisionedUser {
  authUserId: string;
  platformUserId: string | null;
  email: string;
  password: string;
  roleCode: PlatformRoleCode | 'operational_only';
  accessToken: string;
  refreshToken: string;
}

export interface AuthHelper {
  createAuthUser(input: {
    email: string;
    password: string;
    emailConfirm?: boolean;
    userMetadata?: Record<string, unknown>;
  }): Promise<{ authUserId: string; email: string }>;
  signInWithPassword(
    email: string,
    password: string,
  ): Promise<{ accessToken: string; refreshToken: string; authUserId: string }>;
  provisionUser(
    roleCode: PlatformRoleCode | 'operational_only',
    opts?: {
      runId?: string;
      fullName?: string;
      isActive?: boolean;
      status?: 'invited' | 'active' | 'suspended' | 'deactivated';
    },
  ): Promise<ProvisionedUser>;
  grantUserPermissionOverride(
    platformUserId: string,
    permissionCode: string,
    effect: 'allow' | 'deny',
    reason: string,
    expiresAt?: string | null,
  ): Promise<void>;
  loginViaApp(httpClient: HttpClient, email: string, password: string): Promise<HttpResponse<unknown>>;
  cleanupUser(authUserId: string): Promise<void>;
  cleanupAll(): Promise<void>;
}

interface GoTrueUserPayload {
  id: string;
  email: string;
}

interface GoTrueTokenPayload {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  token_type?: string;
  user?: { id: string; email?: string };
}

function buildSupabaseCookieName(supabaseUrl: string): string {
  const host = new URL(supabaseUrl).hostname;
  const projectRef = host.split('.')[0] || 'localhost';
  return `sb-${projectRef}-auth-token`;
}

function setSupabaseSessionCookies(httpClient: HttpClient, supabaseUrl: string, tokenPayload: GoTrueTokenPayload): void {
  const cookieName = buildSupabaseCookieName(supabaseUrl);
  const encoded = `base64-${Buffer.from(JSON.stringify(tokenPayload), 'utf8').toString('base64url')}`;
  const chunkSize = 3180;

  if (encoded.length <= chunkSize) {
    httpClient.setCookie(cookieName, encoded);
    return;
  }

  let idx = 0;
  for (let offset = 0; offset < encoded.length; offset += chunkSize) {
    httpClient.setCookie(`${cookieName}.${idx}`, encoded.slice(offset, offset + chunkSize));
    idx += 1;
  }
}

export function createAuthHelper(opts?: { env?: E2EEnv; db?: DbClient }): AuthHelper {
  const env = opts?.env ?? loadE2EEnv();
  const db = opts?.db ?? createDbClient(env);
  const ownedDb = !opts?.db;
  const createdAuthUserIds: string[] = [];

  function requireServiceRoleKey(): string {
    if (!env.supabaseServiceRoleKey) {
      throw new Error('Supabase service role key is not configured for E2E auth helper');
    }
    return env.supabaseServiceRoleKey;
  }

  async function createAuthUser(input: {
    email: string;
    password: string;
    emailConfirm?: boolean;
    userMetadata?: Record<string, unknown>;
  }): Promise<{ authUserId: string; email: string }> {
    const serviceKey = requireServiceRoleKey();
    const res = await fetch(`${env.supabaseUrl}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: input.email,
        password: input.password,
        email_confirm: input.emailConfirm ?? true,
        user_metadata: input.userMetadata ?? {},
      }),
    });

    const data = (await res.json()) as GoTrueUserPayload & { msg?: string; message?: string };
    if (!res.ok || !data.id) {
      throw new Error(`GoTrue admin createAuthUser failed (${res.status}): ${data.msg || data.message || 'unknown error'}`);
    }

    createdAuthUserIds.push(data.id);
    return {
      authUserId: data.id,
      email: data.email || input.email,
    };
  }

  async function signInWithPasswordRaw(email: string, password: string): Promise<GoTrueTokenPayload> {
    const apiKey = env.supabaseAnonKey || requireServiceRoleKey();
    const res = await fetch(`${env.supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    const data = (await res.json()) as GoTrueTokenPayload & { error_description?: string; msg?: string; message?: string };
    if (!res.ok || !data.access_token) {
      throw new Error(
        `GoTrue signInWithPassword failed (${res.status}): ${data.error_description || data.msg || data.message || 'unknown error'}`,
      );
    }
    return data;
  }

  async function signInWithPassword(
    email: string,
    password: string,
  ): Promise<{ accessToken: string; refreshToken: string; authUserId: string }> {
    const data = await signInWithPasswordRaw(email, password);
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      authUserId: data.user?.id ?? '',
    };
  }

  async function provisionUser(
    roleCode: PlatformRoleCode | 'operational_only',
    userOpts?: {
      runId?: string;
      fullName?: string;
      isActive?: boolean;
      status?: 'invited' | 'active' | 'suspended' | 'deactivated';
    },
  ): Promise<ProvisionedUser> {
    const runId = userOpts?.runId ?? `e2e_${Date.now().toString(36)}`;
    const suffix = randomBytes(4).toString('hex');
    const email = `${runId}_${roleCode}_${suffix}@bluewave-e2e.local`;
    const password = `BwE2e!${suffix}9xA`;
    const fullName = userOpts?.fullName ?? `E2E ${roleCode} ${suffix}`;

    const { authUserId } = await createAuthUser({
      email,
      password,
      emailConfirm: true,
      userMetadata: { full_name: fullName, e2e_run_id: runId },
    });

    const tokens = await signInWithPassword(email, password);
    let platformUserId: string | null = null;

    if (roleCode !== 'operational_only') {
      const isActive = userOpts?.isActive ?? true;
      const status = userOpts?.status ?? 'active';

      const insertedUsers = await db.querySql<{ id: string }>(
        `INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
         VALUES ($1::uuid, $2, $3, $4, $5)
         RETURNING id::text AS id`,
        [authUserId, email, fullName, status, isActive],
      );
      platformUserId = insertedUsers[0]?.id ?? null;

      if (!platformUserId) {
        throw new Error(`Failed to insert platform_users row for ${roleCode}`);
      }

      const roleRows = await db.querySql<{ id: string }>(
        'SELECT id::text AS id FROM bluewave_core.platform_roles WHERE code = $1 LIMIT 1',
        [roleCode],
      );
      const roleId = roleRows[0]?.id;
      if (!roleId) {
        throw new Error(`Platform role not found in bluewave_core.platform_roles: ${roleCode}`);
      }

      await db.querySql(
        `INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id)
         VALUES ($1::uuid, $2::uuid)
         ON CONFLICT (platform_user_id, role_id) DO NOTHING`,
        [platformUserId, roleId],
      );
    }

    return {
      authUserId,
      platformUserId,
      email,
      password,
      roleCode,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    };
  }

  async function grantUserPermissionOverride(
    platformUserId: string,
    permissionCode: string,
    effect: 'allow' | 'deny',
    reason: string,
    expiresAt: string | null = null,
  ): Promise<void> {
    const permRows = await db.querySql<{ id: string }>(
      'SELECT id::text AS id FROM bluewave_core.platform_permissions WHERE code = $1 LIMIT 1',
      [permissionCode],
    );
    const permissionId = permRows[0]?.id;
    if (!permissionId) {
      throw new Error(`Permission code not found in bluewave_core.platform_permissions: ${permissionCode}`);
    }

    await db.querySql(
      `INSERT INTO bluewave_core.platform_user_permission_overrides
         (platform_user_id, permission_id, effect, reason, expires_at)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5::timestamptz)
       ON CONFLICT (platform_user_id, permission_id)
       DO UPDATE SET effect = EXCLUDED.effect, reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at`,
      [platformUserId, permissionId, effect, reason, expiresAt],
    );
  }

  async function loginViaApp(httpClient: HttpClient, email: string, password: string): Promise<HttpResponse<unknown>> {
    const tokenPayload = await signInWithPasswordRaw(email, password);
    setSupabaseSessionCookies(httpClient, env.supabaseUrl, tokenPayload);
    return httpClient.get('/admin/dashboard', { followRedirects: false });
  }

  async function cleanupUser(authUserId: string): Promise<void> {
    try {
      await db.querySql(
        `DELETE FROM bluewave_core.platform_user_permission_overrides
         WHERE platform_user_id IN (SELECT id FROM bluewave_core.platform_users WHERE auth_user_id = $1::uuid)`,
        [authUserId],
      );
      await db.querySql(
        `DELETE FROM bluewave_core.platform_user_roles
         WHERE platform_user_id IN (SELECT id FROM bluewave_core.platform_users WHERE auth_user_id = $1::uuid)`,
        [authUserId],
      );
      await db.querySql('DELETE FROM bluewave_core.platform_users WHERE auth_user_id = $1::uuid', [authUserId]);
    } catch {
      // Ignore if bluewave_core is not yet migrated or user has retained audit references
    }

    const serviceKey = env.supabaseServiceRoleKey;
    if (serviceKey) {
      await fetch(`${env.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
        method: 'DELETE',
        headers: {
          apikey: serviceKey,
          authorization: `Bearer ${serviceKey}`,
        },
      }).catch(() => undefined);
    }
  }

  async function cleanupAll(): Promise<void> {
    const ids = createdAuthUserIds.splice(0, createdAuthUserIds.length).reverse();
    for (const id of ids) {
      await cleanupUser(id);
    }
    if (ownedDb) {
      await db.close();
    }
  }

  return {
    createAuthUser,
    signInWithPassword,
    provisionUser,
    grantUserPermissionOverride,
    loginViaApp,
    cleanupUser,
    cleanupAll,
  };
}
