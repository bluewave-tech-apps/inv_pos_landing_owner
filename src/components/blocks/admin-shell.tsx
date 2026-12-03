import { createContext, useContext, type ReactNode } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  ClipboardCheck,
  CreditCard,
  FileText,
  Gauge,
  KeyRound,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings,
  Shield,
  Sliders,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { LanguageSwitcher } from '@/components/blocks/language-switcher'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  translateModuleName,
  translateRoleName,
  translateScreenTitle,
  useI18n,
} from '@/i18n'
import { hasPermission } from '@/lib/permissions'
import { logoutPlatformUser } from '@/server/functions/auth'
import { useUiStore } from '@/stores/ui-store'
import type { PlatformScreenNavItem, PlatformSession } from '@/types/domain'

const PlatformSessionContext = createContext<PlatformSession | null>(null)

export function usePlatformSession(): PlatformSession {
  const ctx = useContext(PlatformSessionContext)
  if (!ctx) {
    throw new Error('usePlatformSession must be used inside AdminShell / _admin layout.')
  }
  return ctx
}

export function useStaffPermission(code: string): boolean {
  const session = usePlatformSession()
  return hasPermission(session.permissions, code)
}

const MODULE_ICONS: Record<string, LucideIcon> = {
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

function groupScreensByModule(
  screens: readonly PlatformScreenNavItem[],
): Array<{ moduleCode: string; moduleName: string; items: PlatformScreenNavItem[] }> {
  const groups = new Map<
    string,
    { moduleCode: string; moduleName: string; items: PlatformScreenNavItem[] }
  >()
  for (const screen of screens) {
    const existing = groups.get(screen.moduleCode)
    if (existing) {
      existing.items.push(screen)
    } else {
      groups.set(screen.moduleCode, {
        moduleCode: screen.moduleCode,
        moduleName: screen.moduleName,
        items: [screen],
      })
    }
  }
  return Array.from(groups.values())
}

export interface AdminShellProps {
  session: PlatformSession
  children: ReactNode
}

export function AdminShell({ session, children }: AdminShellProps) {
  const { sidebarCollapsed, toggleSidebar } = useUiStore()
  const { locale, t } = useI18n()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const grouped = groupScreensByModule(session.sidebarScreens)
  const activeScreen = session.sidebarScreens.find(
    (s) =>
      pathname === s.routePath || (s.routePath !== '/admin' && pathname.startsWith(`${s.routePath}/`)),
  )

  async function handleLogout() {
    await logoutPlatformUser().catch(() => {})
    window.location.assign('/auth/login')
  }

  return (
    <PlatformSessionContext.Provider value={session}>
      <div className="flex min-h-screen bg-muted/20 text-foreground">
        {/* Sidebar */}
        <aside
          className={`flex shrink-0 flex-col border-e bg-sidebar text-sidebar-foreground transition-all duration-150 ${
            sidebarCollapsed ? 'w-16' : 'w-64'
          }`}
        >
          <div className="flex h-14 items-center justify-between border-b px-3">
            <Link
              to="/admin"
              className="flex items-center gap-2.5 overflow-hidden text-sm font-semibold tracking-tight text-foreground"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Layers className="size-4" aria-hidden="true" />
              </span>
              {!sidebarCollapsed ? (
                <span className="truncate">{t('common.brand.plane')}</span>
              ) : null}
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              aria-label={
                sidebarCollapsed
                  ? t('admin.shell.expandSidebar')
                  : t('admin.shell.collapseSidebar')
              }
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="size-4 rtl:rotate-180" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="size-4 rtl:rotate-180" aria-hidden="true" />
              )}
            </Button>
          </div>

          <nav aria-label={t('admin.shell.navAria')} className="flex-1 space-y-4 overflow-y-auto p-2.5">
            {grouped.map((group) => {
              const Icon = MODULE_ICONS[group.moduleCode] ?? Layers
              const moduleLabel = translateModuleName(locale, group.moduleCode, group.moduleName)
              return (
                <div key={group.moduleCode} className="space-y-1">
                  {!sidebarCollapsed ? (
                    <p className="px-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      {moduleLabel}
                    </p>
                  ) : null}
                  {group.items.map((screen) => {
                    const isActive =
                      pathname === screen.routePath ||
                      (screen.routePath !== '/admin' && pathname.startsWith(`${screen.routePath}/`))
                    const screenLabel = translateScreenTitle(locale, screen.code, screen.title)
                    return (
                      <Link
                        key={screen.id}
                        to={screen.routePath as never}
                        title={screenLabel}
                        className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-accent text-accent-foreground'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        {!sidebarCollapsed ? <span className="truncate">{screenLabel}</span> : null}
                      </Link>
                    )
                  })}
                </div>
              )
            })}
          </nav>

          <div className="border-t p-3">
            {!sidebarCollapsed ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <KeyRound className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">
                  {session.platformUser.roles
                    .map((r) => translateRoleName(locale, r.code, r.name))
                    .join('، ')}
                </span>
              </div>
            ) : (
              <div className="flex justify-center">
                <Users className="size-4 text-muted-foreground" aria-hidden="true" />
              </div>
            )}
          </div>
        </aside>

        {/* Main column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b bg-background/95 px-4 backdrop-blur-sm sm:px-6">
            <div className="flex items-center gap-2 text-sm">
              <Link to="/admin" className="font-medium text-muted-foreground hover:text-foreground">
                {t('common.brand.controlPlane')}
              </Link>
              {activeScreen ? (
                <>
                  <span className="text-muted-foreground">/</span>
                  <span className="font-semibold text-foreground">
                    {translateScreenTitle(locale, activeScreen.code, activeScreen.title)}
                  </span>
                </>
              ) : null}
            </div>

            <div className="flex items-center gap-2.5">
              <LanguageSwitcher variant="ghost" />
              <Button variant="ghost" size="sm" asChild>
                <Link to="/">{t('admin.shell.publicSite')}</Link>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2">
                    <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                      {session.platformUser.fullName.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="hidden max-w-36 truncate sm:inline">
                      {session.platformUser.fullName}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="space-y-1">
                    <p className="text-sm font-semibold">{session.platformUser.fullName}</p>
                    <p className="text-xs font-normal text-muted-foreground">
                      {session.platformUser.email}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {session.platformUser.roles.map((role) => (
                        <Badge key={role.id} variant="secondary" className="text-[10px]">
                          {role.code}
                        </Badge>
                      ))}
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => void handleLogout()}>
                    <LogOut className="me-2 size-4" aria-hidden="true" />
                    {t('admin.shell.signOut')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
        </div>
      </div>
    </PlatformSessionContext.Provider>
  )
}
