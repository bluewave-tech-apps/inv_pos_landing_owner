export const PERMISSIONS = {
  DASHBOARD_VIEW: 'dashboard.view',

  TENANTS_VIEW: 'tenants.view',
  TENANTS_CREATE: 'tenants.create',
  TENANTS_UPDATE: 'tenants.update',
  TENANTS_SUSPEND: 'tenants.suspend',
  TENANTS_EXPORT: 'tenants.export',
  TENANTS_DELETE: 'tenants.delete',

  REGISTRATIONS_VIEW: 'registrations.view',
  REGISTRATIONS_APPROVE: 'registrations.approve',
  REGISTRATIONS_REJECT: 'registrations.reject',

  PRODUCTS_VIEW: 'products.view',
  PRODUCTS_CREATE: 'products.create',
  PRODUCTS_UPDATE: 'products.update',

  PLANS_VIEW: 'plans.view',
  PLANS_CREATE: 'plans.create',
  PLANS_UPDATE: 'plans.update',

  FEATURES_VIEW: 'features.view',
  FEATURES_MANAGE: 'features.manage',
  FEATURES_ENABLE: 'features.enable',
  FEATURES_DISABLE: 'features.disable',
  FEATURES_OVERRIDE: 'features.override',

  SUBSCRIPTIONS_VIEW: 'subscriptions.view',
  SUBSCRIPTIONS_MANAGE: 'subscriptions.manage',

  INVOICES_VIEW: 'invoices.view',
  INVOICES_MANAGE: 'invoices.manage',
  INVOICES_CREATE: 'invoices.create',
  INVOICES_FINALIZE: 'invoices.finalize',
  INVOICES_VOID: 'invoices.void',
  CREDIT_NOTES_ISSUE: 'credit_notes.issue',

  PAYMENTS_VIEW: 'payments.view',
  PAYMENTS_RECORD: 'payments.record',
  PAYMENTS_RECONCILE: 'payments.reconcile',
  PAYMENTS_REFUND: 'payments.refund',

  USAGE_VIEW: 'usage.view',
  USAGE_MANAGE: 'usage.manage',
  USAGE_ADJUST: 'usage.adjust',

  SUPPORT_VIEW: 'support.view',
  SUPPORT_MANAGE: 'support.manage',
  SUPPORT_INTERNAL_NOTES: 'support.internal_notes',

  INQUIRIES_VIEW: 'inquiries.view',
  INQUIRIES_MANAGE: 'inquiries.manage',

  NOTIFICATIONS_VIEW: 'notifications.view',
  NOTIFICATIONS_MANAGE: 'notifications.manage',

  PLATFORM_USERS_VIEW: 'platform_users.view',
  PLATFORM_USERS_MANAGE: 'platform_users.manage',
  ROLES_VIEW: 'roles.view',
  ROLES_MANAGE: 'roles.manage',
  PERMISSIONS_VIEW: 'permissions.view',
  PERMISSIONS_OVERRIDE: 'permissions.override',

  SETTINGS_VIEW: 'settings.view',
  SETTINGS_UPDATE: 'settings.update',

  AUDIT_VIEW: 'audit.view',
  REPORTS_VIEW: 'reports.view',
} as const

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]

export type PermissionSet = ReadonlySet<string> | readonly string[]

export function hasPermission(
  granted: PermissionSet | null | undefined,
  required: PermissionCode | string,
): boolean {
  if (!granted) return false
  if (granted instanceof Set) {
    return granted.has(required)
  }
  return (granted as readonly string[]).includes(required)
}

export function hasAllPermissions(
  granted: PermissionSet | null | undefined,
  required: readonly (PermissionCode | string)[],
): boolean {
  return required.every((code) => hasPermission(granted, code))
}

export function hasAnyPermission(
  granted: PermissionSet | null | undefined,
  required: readonly (PermissionCode | string)[],
): boolean {
  return required.some((code) => hasPermission(granted, code))
}

const ADMIN_ROUTE_PERMISSION_RULES: ReadonlyArray<{
  match: (pathname: string) => boolean
  anyOf: readonly PermissionCode[]
}> = [
  { match: (p) => p === '/admin/dashboard', anyOf: [PERMISSIONS.DASHBOARD_VIEW] },
  { match: (p) => p === '/admin/reports', anyOf: [PERMISSIONS.REPORTS_VIEW] },
  {
    match: (p) => /^\/admin\/tenants\/[^/]+\/billing(?:\/|$)/.test(p),
    anyOf: [PERMISSIONS.INVOICES_VIEW, PERMISSIONS.TENANTS_VIEW],
  },
  {
    match: (p) => /^\/admin\/tenants\/[^/]+\/subscription(?:\/|$)/.test(p),
    anyOf: [PERMISSIONS.SUBSCRIPTIONS_VIEW, PERMISSIONS.TENANTS_VIEW],
  },
  {
    match: (p) => /^\/admin\/tenants\/[^/]+\/usage(?:\/|$)/.test(p),
    anyOf: [PERMISSIONS.USAGE_VIEW, PERMISSIONS.TENANTS_VIEW],
  },
  { match: (p) => p === '/admin/tenants' || p.startsWith('/admin/tenants/'), anyOf: [PERMISSIONS.TENANTS_VIEW] },
  {
    match: (p) => p === '/admin/registrations' || p.startsWith('/admin/registrations/'),
    anyOf: [PERMISSIONS.REGISTRATIONS_VIEW],
  },
  { match: (p) => p === '/admin/inquiries', anyOf: [PERMISSIONS.INQUIRIES_VIEW] },
  { match: (p) => p === '/admin/products' || p.startsWith('/admin/products/'), anyOf: [PERMISSIONS.PRODUCTS_VIEW] },
  { match: (p) => p === '/admin/plans' || p.startsWith('/admin/plans/') || p === '/admin/addons', anyOf: [PERMISSIONS.PLANS_VIEW] },
  { match: (p) => p === '/admin/features', anyOf: [PERMISSIONS.FEATURES_VIEW] },
  {
    match: (p) => p === '/admin/subscriptions' || p.startsWith('/admin/subscriptions/'),
    anyOf: [PERMISSIONS.SUBSCRIPTIONS_VIEW],
  },
  { match: (p) => p === '/admin/invoices' || p.startsWith('/admin/invoices/'), anyOf: [PERMISSIONS.INVOICES_VIEW] },
  { match: (p) => p === '/admin/payments' || p.startsWith('/admin/payments/'), anyOf: [PERMISSIONS.PAYMENTS_VIEW] },
  { match: (p) => p === '/admin/usage' || p.startsWith('/admin/usage/'), anyOf: [PERMISSIONS.USAGE_VIEW] },
  { match: (p) => p === '/admin/support' || p.startsWith('/admin/support/'), anyOf: [PERMISSIONS.SUPPORT_VIEW] },
  { match: (p) => p === '/admin/notifications', anyOf: [PERMISSIONS.NOTIFICATIONS_VIEW] },
  { match: (p) => p === '/admin/platform-users', anyOf: [PERMISSIONS.PLATFORM_USERS_VIEW] },
  { match: (p) => p === '/admin/roles', anyOf: [PERMISSIONS.ROLES_VIEW, PERMISSIONS.PERMISSIONS_VIEW] },
  { match: (p) => p === '/admin/permissions', anyOf: [PERMISSIONS.PERMISSIONS_VIEW, PERMISSIONS.ROLES_VIEW] },
  { match: (p) => p === '/admin/audit-logs', anyOf: [PERMISSIONS.AUDIT_VIEW] },
  { match: (p) => p === '/admin/settings', anyOf: [PERMISSIONS.SETTINGS_VIEW] },
]

export function getRequiredPermissionsForAdminPath(
  pathname: string,
): readonly PermissionCode[] | null {
  const normalized = pathname.replace(/\/+$/, '') || '/'
  for (const rule of ADMIN_ROUTE_PERMISSION_RULES) {
    if (rule.match(normalized)) {
      return rule.anyOf
    }
  }
  return null
}
