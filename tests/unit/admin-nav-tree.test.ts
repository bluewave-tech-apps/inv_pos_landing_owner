import { describe, expect, it } from 'vitest'
import {
  buildAdminNavTree,
  filterAdminNavTree,
  findBestMatchingScreen,
  resolveActiveNavTrail,
} from '@/components/blocks/admin-nav-tree'
import type { PlatformScreenNavItem } from '@/types/domain'

function makeScreen(
  moduleCode: string,
  moduleName: string,
  code: string,
  routePath: string,
  title: string,
  displayOrder: number,
): PlatformScreenNavItem {
  return {
    id: code,
    moduleCode,
    moduleName,
    code,
    routePath,
    title,
    requiredPermissionCode: `${moduleCode}.view`,
    displayOrder,
    isSidebarVisible: true,
  }
}

const ALL_VISIBLE_SCREENS: PlatformScreenNavItem[] = [
  makeScreen(
    'dashboard',
    'Executive Dashboard',
    'adm_dashboard',
    '/admin/dashboard',
    'Dashboard',
    10,
  ),
  makeScreen('tenants', 'Tenants', 'adm_tenants_list', '/admin/tenants', 'Tenants', 20),
  makeScreen(
    'registrations',
    'Workspace Registrations',
    'adm_registrations_list',
    '/admin/registrations',
    'Registrations',
    30,
  ),
  makeScreen('products', 'Products', 'adm_products_list', '/admin/products', 'Products', 40),
  makeScreen('plans', 'Plans & Add-ons', 'adm_plans_list', '/admin/plans', 'Plans', 50),
  makeScreen('features', 'Features Catalog', 'adm_features', '/admin/features', 'Features', 60),
  makeScreen('plans', 'Plans & Add-ons', 'adm_addons', '/admin/addons', 'Add-ons', 65),
  makeScreen(
    'subscriptions',
    'Subscriptions',
    'adm_subscriptions_list',
    '/admin/subscriptions',
    'Subscriptions',
    70,
  ),
  makeScreen(
    'invoices',
    'Invoices & Credit Notes',
    'adm_invoices_list',
    '/admin/invoices',
    'Invoices',
    80,
  ),
  makeScreen(
    'payments',
    'Payments & Refunds',
    'adm_payments_list',
    '/admin/payments',
    'Payments',
    90,
  ),
  makeScreen(
    'usage',
    'Shipping & Usage Metering',
    'adm_usage_overview',
    '/admin/usage',
    'Usage & Shipping',
    100,
  ),
  makeScreen(
    'usage',
    'Shipping & Usage Metering',
    'adm_usage_pricing',
    '/admin/usage/pricing',
    'Usage Pricing',
    101,
  ),
  makeScreen(
    'usage',
    'Shipping & Usage Metering',
    'adm_usage_transactions',
    '/admin/usage/transactions',
    'Usage Ledger',
    102,
  ),
  makeScreen(
    'support',
    'Support Tickets',
    'adm_support_list',
    '/admin/support',
    'Support Tickets',
    110,
  ),
  makeScreen(
    'inquiries',
    'Public Inquiries',
    'adm_inquiries',
    '/admin/inquiries',
    'Public Inquiries',
    120,
  ),
  makeScreen(
    'notifications',
    'Notifications',
    'adm_notifications',
    '/admin/notifications',
    'Notifications',
    130,
  ),
  makeScreen(
    'rbac',
    'RBAC & Staff',
    'adm_platform_users',
    '/admin/platform-users',
    'Platform Staff',
    140,
  ),
  makeScreen('rbac', 'RBAC & Staff', 'adm_roles', '/admin/roles', 'Roles & Matrix', 141),
  makeScreen(
    'rbac',
    'RBAC & Staff',
    'adm_permissions',
    '/admin/permissions',
    'Permissions & Overrides',
    142,
  ),
  makeScreen('settings', 'Platform Settings', 'adm_settings', '/admin/settings', 'Settings', 150),
  makeScreen('audit', 'Audit Logs', 'adm_audit_logs', '/admin/audit-logs', 'Audit Logs', 160),
  makeScreen('reports', 'Analytics & Reports', 'adm_reports', '/admin/reports', 'Reports', 170),
]

describe('admin multi-level navigation tree', () => {
  it('groups all 22 visible screens into 6 ordered domain pillars with nested multi-screen branches', () => {
    const sections = buildAdminNavTree(ALL_VISIBLE_SCREENS)
    expect(sections.map((s) => s.domainId)).toEqual([
      'overview',
      'customers',
      'catalog',
      'billing',
      'operations',
      'governance',
    ])

    const catalog = sections.find((s) => s.domainId === 'catalog')
    const plansBranch = catalog?.nodes.find((n) => n.id === 'plans')
    expect(plansBranch?.type).toBe('branch')
    if (plansBranch?.type === 'branch') {
      expect(plansBranch.children.map((c) => c.routePath)).toEqual([
        '/admin/plans',
        '/admin/addons',
      ])
    }

    const billing = sections.find((s) => s.domainId === 'billing')
    const usageBranch = billing?.nodes.find((n) => n.id === 'usage')
    expect(usageBranch?.type).toBe('branch')
    if (usageBranch?.type === 'branch') {
      expect(usageBranch.children.map((c) => c.routePath)).toEqual([
        '/admin/usage',
        '/admin/usage/pricing',
        '/admin/usage/transactions',
      ])
    }

    const governance = sections.find((s) => s.domainId === 'governance')
    const rbacBranch = governance?.nodes.find((n) => n.id === 'rbac')
    expect(rbacBranch?.type).toBe('branch')
    if (rbacBranch?.type === 'branch') {
      expect(rbacBranch.children.length).toBe(3)
    }
  })

  it('prunes empty domain sections when RBAC permits only a subset of screens', () => {
    const supportOnly = ALL_VISIBLE_SCREENS.filter((s) => s.moduleCode === 'support')
    const sections = buildAdminNavTree(supportOnly)
    expect(sections).toHaveLength(1)
    expect(sections[0]?.domainId).toBe('operations')
    expect(sections[0]?.nodes).toHaveLength(1)
    expect(sections[0]?.nodes[0]?.type).toBe('leaf')
  })

  it('resolves exact nested trail without prefix collisions on /admin/usage/pricing', () => {
    const sections = buildAdminNavTree(ALL_VISIBLE_SCREENS)

    const best = findBestMatchingScreen(ALL_VISIBLE_SCREENS, '/admin/usage/pricing')
    expect(best?.code).toBe('adm_usage_pricing')

    const trail = resolveActiveNavTrail(sections, '/admin/usage/pricing')
    expect(trail?.domainId).toBe('billing')
    expect(trail?.branch?.id).toBe('usage')
    expect(trail?.screen.code).toBe('adm_usage_pricing')

    const tenantDetailTrail = resolveActiveNavTrail(sections, '/admin/tenants/123/billing')
    expect(tenantDetailTrail?.domainId).toBe('customers')
    expect(tenantDetailTrail?.branch).toBeUndefined()
    expect(tenantDetailTrail?.screen.code).toBe('adm_tenants_list')
  })

  it('filters sections and branches in both English and Arabic', () => {
    const sections = buildAdminNavTree(ALL_VISIBLE_SCREENS)

    const enFiltered = filterAdminNavTree(sections, 'pricing', 'en')
    expect(enFiltered).toHaveLength(1)
    expect(enFiltered[0]?.domainId).toBe('billing')
    const usageNode = enFiltered[0]?.nodes[0]
    expect(usageNode?.type).toBe('branch')
    if (usageNode?.type === 'branch') {
      expect(usageNode.children.map((c) => c.code)).toEqual(['adm_usage_pricing'])
    }

    const arFiltered = filterAdminNavTree(sections, 'الصلاحيات', 'ar')
    expect(arFiltered.some((s) => s.domainId === 'governance')).toBe(true)
  })
})
