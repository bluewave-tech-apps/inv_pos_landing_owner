import { Link } from '@tanstack/react-router'
import { ArrowUpRight, LayoutDashboard, Layers, LogOut, Menu, UserCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { LanguageSwitcher } from '@/components/blocks/language-switcher'
import { ThemeSwitcher } from '@/components/blocks/theme-switcher'
import { signOutStaff, UserAvatarMenu } from '@/components/blocks/user-avatar-menu'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import type { PublicSiteConfigDTO } from '@/features/public/types'
import { useT } from '@/i18n'
import { getUserInitials } from '@/lib/avatar'
import { useResolvedAuthSession } from '@/stores/auth-store'
import type { PlatformSession } from '@/types/domain'

export interface PublicShellProps {
  siteSettings: PublicSiteConfigDTO
  initialSession?: PlatformSession | null
  children: ReactNode
}

export function PublicShell({ siteSettings, initialSession, children }: PublicShellProps) {
  const t = useT()
  const session = useResolvedAuthSession(initialSession)

  const navLinks = [
    { to: '/products' as const, label: t('public.nav.products') },
    { to: '/pricing' as const, label: t('public.nav.pricing') },
    { to: '/services' as const, label: t('public.nav.services') },
    { to: '/about' as const, label: t('public.nav.about') },
  ]

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Obsidian Editorial Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-editorial-border bg-editorial-canvas/95 text-editorial-foreground backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-8">
            <Link
              to="/"
              className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-editorial-foreground"
            >
              <span className="flex size-8 items-center justify-center rounded-md bg-primary text-white shadow-xs">
                <Layers className="size-4" aria-hidden="true" />
              </span>
              <span className="flex items-center gap-1.5">
                <span>{siteSettings.brandName}</span>
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              </span>
            </Link>

            <nav
              aria-label={t('public.nav.primaryNavLabel')}
              className="hidden items-center gap-6 md:flex"
            >
              {navLinks.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="text-sm font-medium text-editorial-muted transition-colors hover:text-editorial-foreground"
                  activeProps={{
                    className: 'text-sm font-semibold text-primary',
                  }}
                >
                  {item.label}
                </Link>
              ))}
              <a
                href="/contact"
                className="text-sm font-medium text-editorial-muted transition-colors hover:text-editorial-foreground"
              >
                {t('public.nav.contact')}
              </a>
            </nav>
          </div>

          <div className="ms-auto hidden items-center gap-2 md:flex">
            <ThemeSwitcher variant="editorial" size="icon" className="size-8" />
            <LanguageSwitcher variant="editorial" />
            {session ? (
              <UserAvatarMenu session={session} variant="editorial" />
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="text-editorial-muted hover:bg-editorial-surface hover:text-editorial-foreground"
                asChild
              >
                <a href="/auth/login">{t('public.nav.staffLogin')}</a>
              </Button>
            )}
            <Button size="sm" pill asChild>
              <a href="/request-workspace">
                {siteSettings.heroPrimaryCtaLabel}
                <ArrowUpRight className="ms-1 size-3.5 rtl:-scale-x-100" aria-hidden="true" />
              </a>
            </Button>
          </div>

          <div className="ms-auto flex items-center gap-2 md:hidden">
            <ThemeSwitcher variant="editorial" size="icon" className="size-8" />
            <LanguageSwitcher variant="editorial" />
            <Sheet>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('public.nav.openMenu')}
                  className="size-8 border border-editorial-border bg-editorial-surface text-editorial-foreground hover:bg-editorial-card"
                >
                  <Menu className="size-4" aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="end"
                className="w-80 border-editorial-border bg-editorial-canvas text-editorial-foreground"
              >
                <SheetHeader className="border-b border-editorial-border pb-4">
                  <SheetTitle className="flex items-center gap-2 text-editorial-foreground">
                    <span className="flex size-6 items-center justify-center rounded bg-primary text-white">
                      <Layers className="size-3.5" aria-hidden="true" />
                    </span>
                    <span>{siteSettings.brandName}</span>
                  </SheetTitle>
                  <SheetDescription className="text-editorial-muted">
                    {t('common.brand.tagline')}
                  </SheetDescription>
                </SheetHeader>
                <nav
                  aria-label={t('public.nav.mobileNavLabel')}
                  className="flex flex-col gap-1 px-4 py-2 text-start"
                >
                  <SheetClose asChild>
                    <Link
                      to="/"
                      className="rounded-md px-3 py-2 text-sm font-medium text-editorial-foreground hover:bg-editorial-surface"
                    >
                      {t('public.nav.home')}
                    </Link>
                  </SheetClose>
                  {navLinks.map((item) => (
                    <SheetClose key={item.to} asChild>
                      <Link
                        to={item.to}
                        className="rounded-md px-3 py-2 text-sm font-medium text-editorial-foreground hover:bg-editorial-surface"
                      >
                        {item.label}
                      </Link>
                    </SheetClose>
                  ))}
                  <SheetClose asChild>
                    <a
                      href="/contact"
                      className="rounded-md px-3 py-2 text-sm font-medium text-editorial-foreground hover:bg-editorial-surface"
                    >
                      {t('public.nav.contact')}
                    </a>
                  </SheetClose>
                </nav>
                <div className="mt-auto flex flex-col gap-2.5 border-t border-editorial-border p-4">
                  <div className="flex items-center gap-2">
                    <ThemeSwitcher
                      variant="editorial"
                      showLabel
                      className="flex-1 justify-center"
                    />
                    <LanguageSwitcher variant="editorial" className="flex-1 justify-center" />
                  </div>
                  {session ? (
                    <div className="space-y-2 rounded-lg border border-editorial-border bg-editorial-surface p-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-xs font-semibold text-white">
                          {getUserInitials(
                            session.platformUser.fullName,
                            session.platformUser.email,
                          )}
                        </span>
                        <div className="min-w-0 text-start">
                          <p className="truncate text-sm font-semibold text-editorial-foreground">
                            {session.platformUser.fullName}
                          </p>
                          <p dir="ltr" className="truncate text-start text-xs text-editorial-muted">
                            {session.platformUser.email}
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <SheetClose asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="border border-editorial-border text-editorial-foreground hover:bg-editorial-card"
                            asChild
                          >
                            <Link to="/admin">
                              <LayoutDashboard className="me-1.5 size-3.5" aria-hidden="true" />
                              {t('public.nav.controlPlane')}
                            </Link>
                          </Button>
                        </SheetClose>
                        <SheetClose asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="border border-editorial-border text-editorial-foreground hover:bg-editorial-card"
                            asChild
                          >
                            <Link to="/admin/profile">
                              <UserCircle className="me-1.5 size-3.5" aria-hidden="true" />
                              {t('public.nav.myProfile')}
                            </Link>
                          </Button>
                        </SheetClose>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void signOutStaff('/')}
                        className="w-full text-destructive hover:bg-editorial-card hover:text-destructive"
                      >
                        <LogOut className="me-1.5 size-3.5" aria-hidden="true" />
                        {t('public.nav.signOut')}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      className="border border-editorial-border text-editorial-foreground hover:bg-editorial-surface"
                      asChild
                    >
                      <a href="/auth/login">{t('public.nav.staffLogin')}</a>
                    </Button>
                  )}
                  <Button pill asChild>
                    <a href="/request-workspace">{siteSettings.heroPrimaryCtaLabel}</a>
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      {/* Obsidian Editorial Footer */}
      <footer className="border-t border-editorial-border bg-editorial-canvas text-editorial-foreground text-start">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 text-base font-semibold text-editorial-foreground">
                <span className="flex size-7 items-center justify-center rounded-md bg-primary text-white">
                  <Layers className="size-3.5" aria-hidden="true" />
                </span>
                <span>{siteSettings.brandName}</span>
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              </div>
              <p className="text-sm leading-relaxed text-editorial-muted">
                {siteSettings.aboutSummary}
              </p>
            </div>

            <div>
              <h3 className="mono-eyebrow text-editorial-muted">
                {t('public.footer.platformHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-editorial-muted">
                <li>
                  <Link
                    to="/products"
                    search={{ category: undefined }}
                    className="transition-colors hover:text-editorial-foreground"
                  >
                    {t('public.footer.productSuite')}
                  </Link>
                </li>
                <li>
                  <Link
                    to="/products/$slug"
                    params={{ slug: 'shipping-delivery' }}
                    className="transition-colors hover:text-editorial-foreground"
                  >
                    {t('public.footer.builtInShipping')}
                  </Link>
                </li>
                <li>
                  <Link to="/pricing" className="transition-colors hover:text-editorial-foreground">
                    {t('public.footer.plansPricing')}
                  </Link>
                </li>
                <li>
                  <Link
                    to="/services"
                    className="transition-colors hover:text-editorial-foreground"
                  >
                    {t('public.footer.implementationServices')}
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="mono-eyebrow text-editorial-muted">
                {t('public.footer.companyHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-editorial-muted">
                <li>
                  <Link to="/about" className="transition-colors hover:text-editorial-foreground">
                    {t('public.footer.aboutBrand')}
                  </Link>
                </li>
                <li>
                  <a
                    href="/request-workspace"
                    className="transition-colors hover:text-editorial-foreground"
                  >
                    {t('public.footer.requestWorkspace')}
                  </a>
                </li>
                <li>
                  <a href="/contact" className="transition-colors hover:text-editorial-foreground">
                    {t('public.footer.contactSales')}
                  </a>
                </li>
                <li>
                  <a
                    href={session ? '/admin' : '/auth/login'}
                    className="transition-colors hover:text-editorial-foreground"
                  >
                    {t('public.footer.controlPlanePortal')}
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="mono-eyebrow text-editorial-muted">
                {t('public.footer.contactHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-editorial-muted">
                <li>
                  <a
                    href={`mailto:${siteSettings.contactEmail}`}
                    className="transition-colors hover:text-editorial-foreground"
                  >
                    {siteSettings.contactEmail}
                  </a>
                </li>
                {siteSettings.contactPhone ? (
                  <li dir="ltr" className="font-mono text-xs text-start">
                    {siteSettings.contactPhone}
                  </li>
                ) : null}
                {siteSettings.officeAddress ? <li>{siteSettings.officeAddress}</li> : null}
              </ul>
            </div>
          </div>

          <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-editorial-border pt-6 text-xs text-editorial-muted sm:flex-row sm:items-center">
            <p>
              {t('public.footer.rightsReserved', {
                year: new Date().getFullYear(),
                brandName: siteSettings.brandName,
              })}
            </p>
            <p className="font-mono text-[11px]">{t('public.footer.architectureBadge')}</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
