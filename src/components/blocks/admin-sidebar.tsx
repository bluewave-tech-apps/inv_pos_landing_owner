import { Link } from '@tanstack/react-router'
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  ChevronDown,
  ClipboardCheck,
  CreditCard,
  FileText,
  Gauge,
  KeyRound,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  type LucideIcon,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Settings,
  Shield,
  Sliders,
  Users,
  X,
} from 'lucide-react'
import { useState } from 'react'
import {
  type ActiveNavTrail,
  type AdminDomainId,
  type AdminNavBranch,
  type AdminNavSection,
  filterAdminNavTree,
} from '@/components/blocks/admin-nav-tree'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translateModuleName, translateRoleName, translateScreenTitle, useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import type { PlatformSession } from '@/types/domain'

export const MODULE_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  tenants: Building2,
  registrations: ClipboardCheck,
  products: Package,
  plans: Layers,
  features: Sliders,
  subscriptions: CreditCard,
  invoices: Receipt,
  payments: FileText,
  usage: Gauge,
  support: LifeBuoy,
  inquiries: MessageSquare,
  notifications: Bell,
  rbac: Shield,
  settings: Settings,
  audit: Activity,
  reports: BarChart3,
}

export function getDomainLabel(
  t: ReturnType<typeof useI18n>['t'],
  domainId: AdminDomainId,
): string {
  return t(`admin.shell.groups.${domainId}`)
}

export function getBranchLabel(
  locale: 'en' | 'ar',
  t: ReturnType<typeof useI18n>['t'],
  branch: AdminNavBranch,
): string {
  if (branch.moduleCode === 'plans') return t('admin.shell.branches.plans')
  if (branch.moduleCode === 'usage') return t('admin.shell.branches.usage')
  if (branch.moduleCode === 'rbac') return t('admin.shell.branches.rbac')
  return translateModuleName(locale, branch.moduleCode, branch.moduleName)
}

interface SidebarContentProps {
  session: PlatformSession
  sections: AdminNavSection[]
  activeTrail: ActiveNavTrail | null
  collapsed: boolean
  isMobileDrawer?: boolean
  onNavigate?: () => void
}

function SidebarContent({
  session,
  sections,
  activeTrail,
  collapsed,
  isMobileDrawer = false,
  onNavigate,
}: SidebarContentProps) {
  const { locale, dir, t } = useI18n()
  const toggleSidebar = useUiStore((s) => s.toggleSidebar)
  const expandedNavNodes = useUiStore((s) => s.expandedNavNodes)
  const setNavNodeExpanded = useUiStore((s) => s.setNavNodeExpanded)
  const setMobileSidebarOpen = useUiStore((s) => s.setMobileSidebarOpen)
  const [filterQuery, setFilterQuery] = useState('')

  const visibleSections = collapsed ? sections : filterAdminNavTree(sections, filterQuery, locale)

  const activeScreenId = activeTrail?.screen.id ?? null

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand Header */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b border-sidebar-border px-3',
          collapsed ? 'justify-center' : 'justify-between gap-2',
        )}
      >
        <Link
          to="/admin"
          onClick={onNavigate}
          className={cn(
            'flex items-center gap-2.5 overflow-hidden text-sm font-semibold tracking-tight text-sidebar-foreground',
            collapsed && 'justify-center',
          )}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground shadow-xs">
            <Layers className="size-4" aria-hidden="true" />
          </span>
          {!collapsed ? (
            <span className="flex items-center gap-1.5 truncate">
              <span className="truncate">{t('common.brand.plane')}</span>
              <span className="rounded border border-sidebar-border bg-sidebar-surface px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wider text-sidebar-muted uppercase">
                CTRL
              </span>
            </span>
          ) : null}
        </Link>

        {isMobileDrawer ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label={t('admin.shell.closeMenu')}
            className="size-8 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        ) : !collapsed ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            aria-label={t('admin.shell.collapseSidebar')}
            className="size-8 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <PanelLeftClose className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {/* Expand rail button when collapsed */}
      {collapsed && !isMobileDrawer ? (
        <div className="flex justify-center border-b border-sidebar-border py-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={toggleSidebar}
                aria-label={t('admin.shell.expandSidebar')}
                className="size-8 text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground"
              >
                <PanelLeftOpen className="size-4 rtl:rotate-180" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side={dir === 'rtl' ? 'left' : 'right'}>
              {t('admin.shell.expandSidebar')}
            </TooltipContent>
          </Tooltip>
        </div>
      ) : null}

      {/* Inline Quick Filter (Expanded Mode) */}
      {!collapsed ? (
        <div className="border-b border-sidebar-border/80 px-3 py-2.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-sidebar-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder={t('admin.shell.filterPlaceholder')}
              aria-label={t('admin.shell.filterPlaceholder')}
              className="h-8 w-full rounded-md border border-sidebar-border bg-sidebar-surface ps-8 pe-7 text-xs text-sidebar-foreground placeholder:text-sidebar-muted focus:border-sidebar-primary focus:outline-none"
            />
            {filterQuery ? (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                aria-label={t('common.actions.clear')}
                className="absolute end-2 top-1/2 -translate-y-1/2 text-sidebar-muted hover:text-sidebar-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Multi-Level Navigation */}
      <nav
        aria-label={t('admin.shell.navAria')}
        className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3"
      >
        {visibleSections.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-sidebar-muted">
            {t('admin.shell.noMatchingScreens')}
          </p>
        ) : (
          visibleSections.map((section, sectionIndex) => (
            <div
              key={section.domainId}
              className={cn(
                'space-y-1',
                collapsed && sectionIndex > 0 && 'border-t border-sidebar-border/60 pt-2.5',
              )}
            >
              {!collapsed ? (
                <p className="mono-eyebrow px-2.5 pb-0.5 text-[10px] text-sidebar-muted">
                  {getDomainLabel(t, section.domainId)}
                </p>
              ) : null}

              {section.nodes.map((node) => {
                const Icon = MODULE_ICONS[node.moduleCode] ?? Layers

                if (node.type === 'leaf') {
                  const isActive = activeScreenId === node.screen.id
                  const label = translateScreenTitle(locale, node.screen.code, node.screen.title)

                  if (collapsed) {
                    return (
                      <Tooltip key={node.id}>
                        <TooltipTrigger asChild>
                          <Link
                            to={node.screen.routePath as never}
                            onClick={onNavigate}
                            aria-label={label}
                            className={cn(
                              'relative mx-auto flex size-10 items-center justify-center rounded-md transition-colors',
                              isActive
                                ? 'bg-sidebar-accent text-sidebar-foreground before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary'
                                : 'text-sidebar-muted hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
                            )}
                          >
                            <Icon
                              className={cn('size-4', isActive && 'text-sidebar-primary')}
                              aria-hidden="true"
                            />
                          </Link>
                        </TooltipTrigger>
                        <TooltipContent side={dir === 'rtl' ? 'left' : 'right'}>
                          {label}
                        </TooltipContent>
                      </Tooltip>
                    )
                  }

                  return (
                    <Link
                      key={node.id}
                      to={node.screen.routePath as never}
                      onClick={onNavigate}
                      className={cn(
                        'relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        isActive
                          ? 'bg-sidebar-accent text-sidebar-foreground before:absolute before:inset-y-1.5 before:start-0 before:w-[3px] before:rounded-full before:bg-sidebar-primary'
                          : 'text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                      )}
                    >
                      <Icon
                        className={cn(
                          'size-4 shrink-0',
                          isActive ? 'text-sidebar-primary' : 'text-sidebar-muted',
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate">{label}</span>
                    </Link>
                  )
                }

                // Multi-level collapsible branch node
                const branchLabel = getBranchLabel(locale, t, node)
                const isBranchActive = node.children.some((c) => c.id === activeScreenId)
                const hasQuery = filterQuery.trim().length > 0
                const isExpanded = hasQuery || (expandedNavNodes[node.id] ?? isBranchActive)

                if (collapsed) {
                  return (
                    <DropdownMenu key={node.id}>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={branchLabel}
                          title={branchLabel}
                          className={cn(
                            'relative mx-auto flex size-10 items-center justify-center rounded-md transition-colors',
                            isBranchActive
                              ? 'bg-sidebar-accent text-sidebar-foreground before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary'
                              : 'text-sidebar-muted hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
                          )}
                        >
                          <Icon
                            className={cn('size-4', isBranchActive && 'text-sidebar-primary')}
                            aria-hidden="true"
                          />
                          <span
                            className={cn(
                              'absolute end-1.5 bottom-1.5 size-1.5 rounded-full',
                              isBranchActive ? 'bg-sidebar-primary' : 'bg-sidebar-muted/70',
                            )}
                            aria-hidden="true"
                          />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        side={dir === 'rtl' ? 'left' : 'right'}
                        align="start"
                        sideOffset={10}
                        className="w-56 border-sidebar-border bg-sidebar text-sidebar-foreground"
                      >
                        <DropdownMenuLabel className="flex items-center justify-between text-xs font-semibold text-sidebar-foreground">
                          <span>{branchLabel}</span>
                          <span className="font-mono text-[10px] text-sidebar-muted">
                            {node.children.length}
                          </span>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator className="bg-sidebar-border" />
                        {node.children.map((child) => {
                          const childLabel = translateScreenTitle(locale, child.code, child.title)
                          const childActive = activeScreenId === child.id
                          return (
                            <DropdownMenuItem
                              key={child.id}
                              asChild
                              className={cn(
                                'cursor-pointer text-xs focus:bg-sidebar-accent focus:text-sidebar-foreground',
                                childActive &&
                                  'bg-sidebar-accent font-semibold text-sidebar-primary',
                              )}
                            >
                              <Link to={child.routePath as never} onClick={onNavigate}>
                                <span
                                  className={cn(
                                    'size-1.5 rounded-full',
                                    childActive ? 'bg-sidebar-primary' : 'bg-sidebar-muted/50',
                                  )}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{childLabel}</span>
                              </Link>
                            </DropdownMenuItem>
                          )
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )
                }

                return (
                  <div key={node.id} className="space-y-0.5">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded
                          ? t('admin.shell.collapseGroup', { name: branchLabel })
                          : t('admin.shell.expandGroup', { name: branchLabel })
                      }
                      onClick={() => setNavNodeExpanded(node.id, !isExpanded)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                        isBranchActive
                          ? 'bg-sidebar-surface text-sidebar-foreground'
                          : 'text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={cn(
                            'size-4 shrink-0',
                            isBranchActive ? 'text-sidebar-primary' : 'text-sidebar-muted',
                          )}
                          aria-hidden="true"
                        />
                        <span className="truncate">{branchLabel}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className="rounded bg-sidebar-surface px-1.5 py-0.5 font-mono text-[10px] text-sidebar-muted tabular-nums">
                          {t('admin.shell.itemsCount', { count: node.children.length })}
                        </span>
                        <ChevronDown
                          className={cn(
                            'size-3.5 text-sidebar-muted transition-transform duration-150',
                            !isExpanded && '-rotate-90 rtl:rotate-90',
                          )}
                          aria-hidden="true"
                        />
                      </span>
                    </button>

                    {isExpanded ? (
                      <div className="ms-4 space-y-0.5 border-s border-sidebar-border ps-3 pt-0.5 pb-1">
                        {node.children.map((child) => {
                          const childLabel = translateScreenTitle(locale, child.code, child.title)
                          const childActive = activeScreenId === child.id
                          return (
                            <Link
                              key={child.id}
                              to={child.routePath as never}
                              onClick={onNavigate}
                              className={cn(
                                'relative flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                                childActive
                                  ? 'bg-sidebar-accent text-sidebar-foreground before:absolute before:inset-y-1.5 before:start-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary'
                                  : 'text-sidebar-muted hover:bg-sidebar-accent/50 hover:text-sidebar-foreground',
                              )}
                            >
                              <span
                                className={cn(
                                  'size-1.5 shrink-0 rounded-full',
                                  childActive ? 'bg-sidebar-primary' : 'bg-sidebar-border',
                                )}
                                aria-hidden="true"
                              />
                              <span className="truncate">{childLabel}</span>
                            </Link>
                          )
                        })}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          ))
        )}
      </nav>

      {/* Staff Roles Footer */}
      <div className="shrink-0 border-t border-sidebar-border p-3">
        {!collapsed ? (
          <div className="flex items-center gap-2 rounded-md border border-sidebar-border/80 bg-sidebar-surface/70 px-2.5 py-2 text-xs text-sidebar-muted">
            <KeyRound className="size-3.5 shrink-0 text-sidebar-primary" aria-hidden="true" />
            <span className="truncate font-medium text-sidebar-foreground/90">
              {session.platformUser.roles
                .map((r) => translateRoleName(locale, r.code, r.name))
                .join(' · ')}
            </span>
          </div>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex justify-center">
                <span className="flex size-8 items-center justify-center rounded-md border border-sidebar-border bg-sidebar-surface text-sidebar-muted">
                  <Users className="size-4" aria-hidden="true" />
                </span>
              </div>
            </TooltipTrigger>
            <TooltipContent side={dir === 'rtl' ? 'left' : 'right'}>
              {session.platformUser.roles
                .map((r) => translateRoleName(locale, r.code, r.name))
                .join(' · ')}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  )
}

export interface AdminSidebarProps {
  session: PlatformSession
  sections: AdminNavSection[]
  activeTrail: ActiveNavTrail | null
}

export function AdminSidebar({ session, sections, activeTrail }: AdminSidebarProps) {
  const { t } = useI18n()
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed)
  const mobileSidebarOpen = useUiStore((s) => s.mobileSidebarOpen)
  const setMobileSidebarOpen = useUiStore((s) => s.setMobileSidebarOpen)

  return (
    <>
      {/* Desktop Sticky Multi-Level Sidebar */}
      <aside
        className={cn(
          'hidden shrink-0 border-e border-sidebar-border bg-sidebar transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col',
          sidebarCollapsed ? 'w-16' : 'w-[268px]',
        )}
      >
        <SidebarContent
          session={session}
          sections={sections}
          activeTrail={activeTrail}
          collapsed={sidebarCollapsed}
        />
      </aside>

      {/* Mobile & Tablet Slide-Out Multi-Level Drawer */}
      <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
        <SheetContent
          side="start"
          hideClose
          className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground sm:max-w-xs"
        >
          <SheetTitle className="sr-only">{t('admin.shell.navAria')}</SheetTitle>
          <SidebarContent
            session={session}
            sections={sections}
            activeTrail={activeTrail}
            collapsed={false}
            isMobileDrawer
            onNavigate={() => setMobileSidebarOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  )
}
