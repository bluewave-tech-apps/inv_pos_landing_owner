import { translateModuleName, translateScreenTitle } from '@/i18n'
import type { UiLocale } from '@/stores/ui-store'
import type { PlatformScreenNavItem } from '@/types/domain'

export type AdminDomainId =
  | 'overview'
  | 'customers'
  | 'catalog'
  | 'billing'
  | 'operations'
  | 'governance'

export const ADMIN_DOMAIN_ORDER: readonly AdminDomainId[] = [
  'overview',
  'customers',
  'catalog',
  'billing',
  'operations',
  'governance',
] as const

const MODULE_TO_DOMAIN: Record<string, AdminDomainId> = {
  dashboard: 'overview',
  reports: 'overview',
  tenants: 'customers',
  registrations: 'customers',
  inquiries: 'customers',
  products: 'catalog',
  plans: 'catalog',
  features: 'catalog',
  subscriptions: 'billing',
  invoices: 'billing',
  payments: 'billing',
  usage: 'billing',
  support: 'operations',
  notifications: 'operations',
  rbac: 'governance',
  audit: 'governance',
  settings: 'governance',
}

const DOMAIN_MODULE_ORDER: Record<AdminDomainId, readonly string[]> = {
  overview: ['dashboard', 'reports'],
  customers: ['tenants', 'registrations', 'inquiries'],
  catalog: ['products', 'plans', 'features'],
  billing: ['subscriptions', 'invoices', 'payments', 'usage'],
  operations: ['support', 'notifications'],
  governance: ['rbac', 'audit', 'settings'],
}

export interface AdminNavLeaf {
  type: 'leaf'
  id: string
  moduleCode: string
  moduleName: string
  screen: PlatformScreenNavItem
}

export interface AdminNavBranch {
  type: 'branch'
  id: string
  moduleCode: string
  moduleName: string
  children: PlatformScreenNavItem[]
}

export type AdminNavNode = AdminNavLeaf | AdminNavBranch

export interface AdminNavSection {
  domainId: AdminDomainId
  nodes: AdminNavNode[]
}

export interface ActiveNavTrail {
  domainId: AdminDomainId
  branch?: AdminNavBranch
  screen: PlatformScreenNavItem
}

/**
 * Groups flat RBAC-filtered platform screens into 6 domain pillars with
 * multi-level collapsible branches for multi-screen modules (plans, usage, rbac, etc.).
 */
export function buildAdminNavTree(screens: readonly PlatformScreenNavItem[]): AdminNavSection[] {
  const byModule = new Map<string, { moduleName: string; items: PlatformScreenNavItem[] }>()

  for (const screen of screens) {
    const existing = byModule.get(screen.moduleCode)
    if (existing) {
      existing.items.push(screen)
    } else {
      byModule.set(screen.moduleCode, {
        moduleName: screen.moduleName,
        items: [screen],
      })
    }
  }

  for (const entry of byModule.values()) {
    entry.items.sort((a, b) => a.displayOrder - b.displayOrder)
  }

  const domainBuckets = new Map<AdminDomainId, string[]>()
  for (const domainId of ADMIN_DOMAIN_ORDER) {
    domainBuckets.set(domainId, [])
  }

  for (const moduleCode of byModule.keys()) {
    const domainId = MODULE_TO_DOMAIN[moduleCode] ?? 'governance'
    domainBuckets.get(domainId)?.push(moduleCode)
  }

  const sections: AdminNavSection[] = []

  for (const domainId of ADMIN_DOMAIN_ORDER) {
    const moduleCodes = domainBuckets.get(domainId) ?? []
    if (moduleCodes.length === 0) continue

    const preferredOrder = DOMAIN_MODULE_ORDER[domainId]
    moduleCodes.sort((a, b) => {
      const idxA = preferredOrder.indexOf(a)
      const idxB = preferredOrder.indexOf(b)
      if (idxA !== -1 && idxB !== -1) return idxA - idxB
      if (idxA !== -1) return -1
      if (idxB !== -1) return 1
      const firstA = byModule.get(a)?.items[0]?.displayOrder ?? 9999
      const firstB = byModule.get(b)?.items[0]?.displayOrder ?? 9999
      return firstA - firstB
    })

    const nodes: AdminNavNode[] = []
    for (const moduleCode of moduleCodes) {
      const group = byModule.get(moduleCode)
      if (!group || group.items.length === 0) continue

      if (group.items.length === 1) {
        const onlyScreen = group.items[0]
        if (onlyScreen) {
          nodes.push({
            type: 'leaf',
            id: onlyScreen.code,
            moduleCode,
            moduleName: group.moduleName,
            screen: onlyScreen,
          })
        }
      } else {
        nodes.push({
          type: 'branch',
          id: moduleCode,
          moduleCode,
          moduleName: group.moduleName,
          children: group.items,
        })
      }
    }

    if (nodes.length > 0) {
      sections.push({ domainId, nodes })
    }
  }

  return sections
}

/**
 * Resolves the single most-specific matching screen for the current pathname,
 * preventing parent route prefixes (e.g. `/admin/usage`) from shadowing child routes (`/admin/usage/pricing`).
 */
export function findBestMatchingScreen(
  screens: readonly PlatformScreenNavItem[],
  pathname: string,
): PlatformScreenNavItem | null {
  let best: PlatformScreenNavItem | null = null
  let bestLen = -1

  for (const screen of screens) {
    const matches =
      pathname === screen.routePath ||
      (screen.routePath !== '/admin' && pathname.startsWith(`${screen.routePath}/`))
    if (matches && screen.routePath.length > bestLen) {
      best = screen
      bestLen = screen.routePath.length
    }
  }

  return best
}

export function resolveActiveNavTrail(
  sections: readonly AdminNavSection[],
  pathname: string,
): ActiveNavTrail | null {
  const allScreens: PlatformScreenNavItem[] = []
  for (const section of sections) {
    for (const node of section.nodes) {
      if (node.type === 'leaf') {
        allScreens.push(node.screen)
      } else {
        allScreens.push(...node.children)
      }
    }
  }

  const active = findBestMatchingScreen(allScreens, pathname)
  if (!active) return null

  for (const section of sections) {
    for (const node of section.nodes) {
      if (node.type === 'leaf' && node.screen.id === active.id) {
        return { domainId: section.domainId, screen: active }
      }
      if (node.type === 'branch') {
        const matchedChild = node.children.find((child) => child.id === active.id)
        if (matchedChild) {
          return { domainId: section.domainId, branch: node, screen: matchedChild }
        }
      }
    }
  }

  return null
}

/**
 * Filters the multi-level navigation tree by localized screen title, module name, or route path.
 */
export function filterAdminNavTree(
  sections: readonly AdminNavSection[],
  query: string,
  locale: UiLocale,
): AdminNavSection[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...sections]

  const matchesScreen = (screen: PlatformScreenNavItem): boolean => {
    const translatedScreen = translateScreenTitle(locale, screen.code, screen.title).toLowerCase()
    const translatedModule = translateModuleName(
      locale,
      screen.moduleCode,
      screen.moduleName,
    ).toLowerCase()
    return (
      translatedScreen.includes(normalized) ||
      translatedModule.includes(normalized) ||
      screen.title.toLowerCase().includes(normalized) ||
      screen.routePath.toLowerCase().includes(normalized)
    )
  }

  const filtered: AdminNavSection[] = []

  for (const section of sections) {
    const nextNodes: AdminNavNode[] = []
    for (const node of section.nodes) {
      if (node.type === 'leaf') {
        if (matchesScreen(node.screen)) {
          nextNodes.push(node)
        }
      } else {
        const branchName = translateModuleName(
          locale,
          node.moduleCode,
          node.moduleName,
        ).toLowerCase()
        if (branchName.includes(normalized)) {
          nextNodes.push(node)
        } else {
          const matchedChildren = node.children.filter(matchesScreen)
          if (matchedChildren.length > 0) {
            nextNodes.push({
              ...node,
              children: matchedChildren,
            })
          }
        }
      }
    }
    if (nextNodes.length > 0) {
      filtered.push({ domainId: section.domainId, nodes: nextNodes })
    }
  }

  return filtered
}
