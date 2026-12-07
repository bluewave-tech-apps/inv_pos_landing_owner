import { Link, useRouterState } from '@tanstack/react-router'
import { ChevronRight, ExternalLink, Menu, Search } from 'lucide-react'
import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { AdminCommandPalette } from '@/components/blocks/admin-command-palette'
import { buildAdminNavTree, resolveActiveNavTrail } from '@/components/blocks/admin-nav-tree'
import { AdminSidebar, getBranchLabel, getDomainLabel } from '@/components/blocks/admin-sidebar'
import { LanguageSwitcher } from '@/components/blocks/language-switcher'
import { ThemeSwitcher } from '@/components/blocks/theme-switcher'
import { UserAvatarMenu } from '@/components/blocks/user-avatar-menu'
import { Button } from '@/components/ui/button'
import { translateScreenTitle, useI18n } from '@/i18n'
import { hasPermission } from '@/lib/permissions'
import { useResolvedAuthSession } from '@/stores/auth-store'
import { useUiStore } from '@/stores/ui-store'
import type { PlatformSession } from '@/types/domain'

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

export interface AdminShellProps {
  session: PlatformSession
  children: ReactNode
}

export function AdminShell({ session: initialSession, children }: AdminShellProps) {
  const session = useResolvedAuthSession(initialSession) ?? initialSession
  const setMobileSidebarOpen = useUiStore((s) => s.setMobileSidebarOpen)
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen)
  const { locale, t } = useI18n()
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  const sections = useMemo(
    () => buildAdminNavTree(session.sidebarScreens),
    [session.sidebarScreens],
  )
  const activeTrail = useMemo(() => resolveActiveNavTrail(sections, pathname), [sections, pathname])

  return (
    <PlatformSessionContext.Provider value={session}>
      <div className="flex min-h-screen bg-muted/60 text-foreground dark:bg-background">
        <AdminSidebar session={session} sections={sections} activeTrail={activeTrail} />

        {/* Main workspace column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-background/90 px-4 backdrop-blur-md sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label={t('admin.shell.openMenu')}
                className="size-8 shrink-0 lg:hidden"
              >
                <Menu className="size-4" aria-hidden="true" />
              </Button>

              {/* Responsive Multi-Level Breadcrumb Trail */}
              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
                <Link
                  to="/admin"
                  className="shrink-0 font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  {t('common.brand.controlPlane')}
                </Link>

                {activeTrail ? (
                  <>
                    <ChevronRight
                      className="hidden size-3.5 shrink-0 text-muted-foreground/70 sm:inline rtl:rotate-180"
                      aria-hidden="true"
                    />
                    <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                      {getDomainLabel(t, activeTrail.domainId)}
                    </span>
                    {activeTrail.branch ? (
                      <>
                        <ChevronRight
                          className="hidden size-3.5 shrink-0 text-muted-foreground/70 md:inline rtl:rotate-180"
                          aria-hidden="true"
                        />
                        <span className="hidden truncate text-xs text-muted-foreground md:inline">
                          {getBranchLabel(locale, t, activeTrail.branch)}
                        </span>
                      </>
                    ) : null}
                    <ChevronRight
                      className="size-3.5 shrink-0 text-muted-foreground/70 rtl:rotate-180"
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold text-foreground">
                      {translateScreenTitle(
                        locale,
                        activeTrail.screen.code,
                        activeTrail.screen.title,
                      )}
                    </span>
                  </>
                ) : pathname === '/admin/profile' ? (
                  <>
                    <ChevronRight
                      className="size-3.5 shrink-0 text-muted-foreground/70 rtl:rotate-180"
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold text-foreground">
                      {t('admin.profile.breadcrumb')}
                    </span>
                  </>
                ) : null}
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCommandPaletteOpen(true)}
                className="h-8 gap-2 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <Search className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t('admin.shell.quickJump')}</span>
                <kbd className="hidden rounded border bg-muted px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground sm:inline">
                  Ctrl K
                </kbd>
              </Button>

              <ThemeSwitcher variant="ghost" size="icon" className="size-8" />
              <LanguageSwitcher variant="ghost" />

              <Button variant="ghost" size="sm" className="hidden sm:inline-flex" asChild>
                <Link to="/">
                  <span>{t('admin.shell.publicSite')}</span>
                  <ExternalLink
                    className="ms-1 size-3 opacity-70 rtl:-scale-x-100"
                    aria-hidden="true"
                  />
                </Link>
              </Button>

              <UserAvatarMenu session={session} variant="admin" />
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
        </div>
      </div>

      <AdminCommandPalette sections={sections} />
    </PlatformSessionContext.Provider>
  )
}
