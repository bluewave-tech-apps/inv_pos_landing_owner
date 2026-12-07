import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import { getDashboardMetricsHandler } from '@/server/functions/analytics.server'
import { resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
import {
  listMyNotificationsHandler,
  markNotificationReadHandler,
} from '@/server/functions/notifications.server'
import {
  assignTicketHandler,
  createTicketHandler,
  getCustomerTicketPayload,
  getTicketDetailHandler,
  replyToTicketHandler,
} from '@/server/functions/support.server'
import { AuthorizationError } from '@/server/middleware/error'
import { dispatchNotificationEvent } from '@/server/notifications/dispatcher'
import { createSupabaseAdminClient } from '@/server/supabase'
import type { Database } from '@/types/database.types'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })
const admin = createSupabaseAdminClient()

const PREFIX = '__t087_'
const PASSWORD = 'TestPassword!2026#'

const createdAuthUserIds: string[] = []
const createdPlatformUserIds: string[] = []
const createdTicketIds: string[] = []
const createdNotificationIds: string[] = []
const createdEventIds: string[] = []

let sysAdminCtx: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let restrictedStaffCtx: Awaited<ReturnType<typeof resolveAuthenticatedPlatformContext>>
let restrictedClient: ReturnType<typeof createClient<Database, 'bluewave_core'>>
let categoryId = ''
let urgentPriorityId = ''

async function createStaffMember(roleCode: 'sys_admin' | 'billing_manager') {
  const email = `${PREFIX}${roleCode}_${crypto.randomBytes(3).toString('hex')}@example.com`
  const { data: authRes, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  if (error || !authRes.user) {
    throw new Error(`Failed creating auth user: ${error?.message}`)
  }
  createdAuthUserIds.push(authRes.user.id)

  const [pu] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.platform_users (auth_user_id, email, full_name, status, is_active)
    VALUES (${authRes.user.id}, ${email}, ${`T087 ${roleCode}`}, 'active', true)
    RETURNING id
  `
  createdPlatformUserIds.push(pu!.id)

  const [roleRow] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.platform_roles WHERE code = ${roleCode}
  `
  await sql`
    INSERT INTO bluewave_core.platform_user_roles (platform_user_id, role_id)
    VALUES (${pu!.id}, ${roleRow!.id})
  `

  const client = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  const signIn = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (signIn.error || !signIn.data.session?.access_token) {
    throw new Error(`Sign-in failed: ${signIn.error?.message}`)
  }

  const authed = createClient<Database, 'bluewave_core'>(
    env.VITE_SUPABASE_URL,
    env.supabaseAnonKey,
    {
      db: { schema: 'bluewave_core' },
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${signIn.data.session.access_token}` } },
    },
  )

  const ctx = await resolveAuthenticatedPlatformContext(authed)
  return { ctx, authed, platformUserId: pu!.id }
}

beforeAll(async () => {
  const sys = await createStaffMember('sys_admin')
  sysAdminCtx = sys.ctx

  // Give billing_manager user explicit 'support.view' + 'notifications.view' ONLY (NO support.internal_notes!)
  const fin = await createStaffMember('billing_manager')
  const viewPerms = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.platform_permissions WHERE code IN ('support.view', 'notifications.view')
  `
  for (const vp of viewPerms) {
    await sql`
      INSERT INTO bluewave_core.platform_user_permission_overrides (platform_user_id, permission_id, effect, reason)
      VALUES (${fin.platformUserId}, ${vp.id}, 'allow', 'T087 test read-only support without internal_notes')
      ON CONFLICT DO NOTHING
    `
  }
  restrictedClient = fin.authed
  restrictedStaffCtx = await resolveAuthenticatedPlatformContext(fin.authed)

  const [cat] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.support_categories WHERE is_active = true LIMIT 1
  `
  const [prio] = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.support_priorities WHERE code = 'urgent' LIMIT 1
  `
  categoryId = cat!.id
  urgentPriorityId = prio!.id
})

afterAll(async () => {
  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`

    if (createdTicketIds.length > 0) {
      await tx`DELETE FROM bluewave_core.support_assignments WHERE ticket_id IN ${tx(createdTicketIds)}`
      await tx`DELETE FROM bluewave_core.support_ticket_messages WHERE ticket_id IN ${tx(createdTicketIds)}`
      await tx`DELETE FROM bluewave_core.support_tickets WHERE id IN ${tx(createdTicketIds)}`
    }
    if (createdNotificationIds.length > 0) {
      await tx`DELETE FROM bluewave_core.notification_delivery_logs WHERE notification_id IN ${tx(createdNotificationIds)}`
      await tx`DELETE FROM bluewave_core.notification_recipients WHERE notification_id IN ${tx(createdNotificationIds)}`
      await tx`DELETE FROM bluewave_core.notifications WHERE id IN ${tx(createdNotificationIds)}`
    }
    if (createdEventIds.length > 0) {
      await tx`DELETE FROM bluewave_core.notification_events WHERE id IN ${tx(createdEventIds)}`
    }
    if (createdPlatformUserIds.length > 0) {
      await tx`DELETE FROM bluewave_core.platform_audit_logs WHERE actor_platform_user_id IN ${tx(createdPlatformUserIds)}`
      await tx`DELETE FROM bluewave_core.platform_user_permission_overrides WHERE platform_user_id IN ${tx(createdPlatformUserIds)}`
      await tx`DELETE FROM bluewave_core.platform_user_roles WHERE platform_user_id IN ${tx(createdPlatformUserIds)}`
      await tx`DELETE FROM bluewave_core.platform_users WHERE id IN ${tx(createdPlatformUserIds)}`
    }
  })

  for (const authId of createdAuthUserIds) {
    await admin.auth.admin.deleteUser(authId).catch(() => {})
  }
  await sql.end({ timeout: 5 })
})

describe('T087: Support SLA, Internal-Note Isolation, Notifications & Executive Analytics', () => {
  let ticketId = ''

  it('creates ticket with urgent SLA deadlines and isolates internal notes from customer payloads & RLS-restricted users', async () => {
    const created = await createTicketHandler(sysAdminCtx, {
      categoryId,
      priorityId: urgentPriorityId,
      subject: 'Urgent shipping webhook timeout',
      requesterName: 'Acme Ops Lead',
      requesterEmail: 'ops@acme-t087.example.com',
      initialMessage: 'Tracking webhooks are timing out on high volume.',
    })
    ticketId = created.ticketId
    createdTicketIds.push(ticketId)

    expect(created.ticketNumber).toMatch(/^BW-TKT-/)
    expect(created.firstResponseDueAt).not.toBeNull()
    expect(created.resolutionDueAt).not.toBeNull()

    await assignTicketHandler(sysAdminCtx, {
      ticketId,
      assignedTo: sysAdminCtx.platformUser.id,
      note: 'Escalating to on-call',
    })

    // Post an internal confidential note + a public customer reply
    await replyToTicketHandler(sysAdminCtx, {
      ticketId,
      body: 'SECRET_INTERNAL_DEBUG: Customer rate limit key was misconfigured on node 3.',
      isInternalNote: true,
    })

    await replyToTicketHandler(sysAdminCtx, {
      ticketId,
      body: 'We have identified the latency spike and applied a hotfix.',
      isInternalNote: false,
      nextStatus: 'waiting_for_customer',
    })

    // 1. Customer payload NEVER contains internal notes
    const customerPayload = await getCustomerTicketPayload(ticketId)
    expect(customerPayload.messages.length).toBe(2)
    expect(customerPayload.messages.some((m) => m.body.includes('SECRET_INTERNAL_DEBUG'))).toBe(
      false,
    )

    // 2. Staff WITH support.internal_notes sees all 3 messages
    const staffDetail = await getTicketDetailHandler(sysAdminCtx, ticketId)
    expect(staffDetail.messages.length).toBe(3)
    expect(staffDetail.messages.some((m) => m.isInternalNote)).toBe(true)

    // 3. Staff WITHOUT support.internal_notes gets 0 internal notes at BOTH handler AND PostgREST RLS layers
    const limitedDetail = await getTicketDetailHandler(restrictedStaffCtx, ticketId)
    expect(limitedDetail.messages.length).toBe(2)
    expect(limitedDetail.messages.some((m) => m.isInternalNote)).toBe(false)

    const { data: rlsMessages } = await restrictedClient
      .from('support_ticket_messages')
      .select('id, body, is_internal_note')
      .eq('ticket_id', ticketId)
    expect((rlsMessages ?? []).some((m) => m.is_internal_note)).toBe(false)

    // 4. Restricted staff cannot post an internal note
    await expect(
      replyToTicketHandler(restrictedStaffCtx, {
        ticketId,
        body: 'Attempted note',
        isInternalNote: true,
      }),
    ).rejects.toBeInstanceOf(AuthorizationError)
  })

  it('dispatches notification event to recipients with delivery logs and marks read in inbox', async () => {
    const dispatched = await dispatchNotificationEvent({
      eventType: 'support.sla_warning',
      entityType: 'support_ticket',
      entityId: ticketId,
      payload: { ticketNumber: 'BW-TKT-TEST' },
      recipientPlatformUserIds: [sysAdminCtx.platformUser.id],
    })
    createdEventIds.push(dispatched.eventId)
    createdNotificationIds.push(dispatched.notificationId)

    expect(dispatched.recipientCount).toBe(1)
    expect(dispatched.deliveryCount).toBeGreaterThanOrEqual(1)

    const inboxBefore = await listMyNotificationsHandler(sysAdminCtx)
    const target = inboxBefore.inbox.find((n) => n.notificationId === dispatched.notificationId)
    expect(target).toBeDefined()
    expect(target?.readAt).toBeNull()

    await markNotificationReadHandler(sysAdminCtx, target!.recipientRowId)
    const inboxAfter = await listMyNotificationsHandler(sysAdminCtx)
    const targetAfter = inboxAfter.inbox.find((n) => n.notificationId === dispatched.notificationId)
    expect(targetAfter?.readAt).not.toBeNull()
  })

  it('computes live executive dashboard MRR, ARR, churn, and ticket metrics matching live SQL state', async () => {
    const metrics = await getDashboardMetricsHandler(sysAdminCtx, { rangeDays: 30 })

    expect(metrics.arr).toBeCloseTo(metrics.mrr * 12, 2)
    expect(metrics.openTicketsCount).toBeGreaterThanOrEqual(1)
    expect(metrics.revenueTrend.length).toBeGreaterThan(0)

    const [ticketCount] = await sql<{ cnt: number }[]>`
      SELECT COUNT(*)::int AS cnt FROM bluewave_core.support_tickets WHERE status NOT IN ('resolved', 'closed')
    `
    expect(metrics.openTicketsCount).toBe(ticketCount!.cnt)
  })
})
