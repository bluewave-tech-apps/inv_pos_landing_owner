import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Layers, Menu } from 'lucide-react'
import type { ReactNode } from 'react'
import { LanguageSwitcher } from '@/components/blocks/language-switcher'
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

export interface PublicShellProps {
  siteSettings: PublicSiteConfigDTO
  children: ReactNode
}

export function PublicShell({ siteSettings, children }: PublicShellProps) {
  const t = useT()

  const navLinks = [
    { to: '/products' as const, label: t('public.nav.products') },
    { to: '/pricing' as const, label: t('public.nav.pricing') },
    { to: '/services' as const, label: t('public.nav.services') },
    { to: '/about' as const, label: t('public.nav.about') },
  ]

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-8">
            <Link
              to="/"
              className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-foreground"
            >
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                <Layers className="size-4" aria-hidden="true" />
              </span>
              <span>{siteSettings.brandName}</span>
            </Link>

            <nav
              aria-label={t('public.nav.primaryNavLabel')}
              className="hidden items-center gap-6 md:flex"
            >
              {navLinks.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                  activeProps={{ className: 'text-sm font-semibold text-primary' }}
                >
                  {item.label}
                </Link>
              ))}
              <a
                href="/contact"
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {t('public.nav.contact')}
              </a>
            </nav>
          </div>

          <div className="ms-auto hidden items-center gap-2.5 md:flex">
            <LanguageSwitcher variant="ghost" />
            <Button variant="ghost" size="sm" asChild>
              <a href="/auth/login">{t('public.nav.staffLogin')}</a>
            </Button>
            <Button size="sm" asChild>
              <a href="/request-workspace">
                {siteSettings.heroPrimaryCtaLabel}
                <ArrowUpRight className="ms-1 size-3.5 rtl:-scale-x-100" aria-hidden="true" />
              </a>
            </Button>
          </div>

          <div className="ms-auto flex items-center gap-2 md:hidden">
            <LanguageSwitcher variant="outline" />
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" aria-label={t('public.nav.openMenu')}>
                  <Menu className="size-4" aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="end" className="w-80">
                <SheetHeader>
                  <SheetTitle>{siteSettings.brandName}</SheetTitle>
                  <SheetDescription>{t('common.brand.tagline')}</SheetDescription>
                </SheetHeader>
                <nav
                  aria-label={t('public.nav.mobileNavLabel')}
                  className="flex flex-col gap-1 px-4 py-2 text-start"
                >
                  <SheetClose asChild>
                    <Link
                      to="/"
                      className="rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
                    >
                      {t('public.nav.home')}
                    </Link>
                  </SheetClose>
                  {navLinks.map((item) => (
                    <SheetClose key={item.to} asChild>
                      <Link
                        to={item.to}
                        className="rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
                      >
                        {item.label}
                      </Link>
                    </SheetClose>
                  ))}
                  <SheetClose asChild>
                    <a
                      href="/contact"
                      className="rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
                    >
                      {t('public.nav.contact')}
                    </a>
                  </SheetClose>
                </nav>
                <div className="mt-auto flex flex-col gap-2 border-t p-4">
                  <LanguageSwitcher variant="outline" className="w-full justify-center" />
                  <Button variant="outline" asChild>
                    <a href="/auth/login">{t('public.nav.staffLogin')}</a>
                  </Button>
                  <Button asChild>
                    <a href="/request-workspace">{siteSettings.heroPrimaryCtaLabel}</a>
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t bg-muted/60 text-start">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-base font-semibold text-foreground">
                <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                  <Layers className="size-3.5" aria-hidden="true" />
                </span>
                <span>{siteSettings.brandName}</span>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {siteSettings.aboutSummary}
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold tracking-wider text-foreground uppercase">
                {t('public.footer.platformHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                <li>
                  <Link
                    to="/products"
                    search={{ category: undefined }}
                    className="hover:text-foreground"
                  >
                    {t('public.footer.productSuite')}
                  </Link>
                </li>
                <li>
                  <Link
                    to="/products/$slug"
                    params={{ slug: 'shipping-delivery' }}
                    className="hover:text-foreground"
                  >
                    {t('public.footer.builtInShipping')}
                  </Link>
                </li>
                <li>
                  <Link to="/pricing" className="hover:text-foreground">
                    {t('public.footer.plansPricing')}
                  </Link>
                </li>
                <li>
                  <Link to="/services" className="hover:text-foreground">
                    {t('public.footer.implementationServices')}
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold tracking-wider text-foreground uppercase">
                {t('public.footer.companyHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                <li>
                  <Link to="/about" className="hover:text-foreground">
                    {t('public.footer.aboutBrand')}
                  </Link>
                </li>
                <li>
                  <a href="/request-workspace" className="hover:text-foreground">
                    {t('public.footer.requestWorkspace')}
                  </a>
                </li>
                <li>
                  <a href="/contact" className="hover:text-foreground">
                    {t('public.footer.contactSales')}
                  </a>
                </li>
                <li>
                  <a href="/auth/login" className="hover:text-foreground">
                    {t('public.footer.controlPlanePortal')}
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold tracking-wider text-foreground uppercase">
                {t('public.footer.contactHeading')}
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                <li>
                  <a href={`mailto:${siteSettings.contactEmail}`} className="hover:text-foreground">
                    {siteSettings.contactEmail}
                  </a>
                </li>
                {siteSettings.contactPhone ? (
                  <li dir="ltr" className="text-start">
                    {siteSettings.contactPhone}
                  </li>
                ) : null}
                {siteSettings.officeAddress ? <li>{siteSettings.officeAddress}</li> : null}
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-start justify-between gap-4 border-t pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center">
            <p>
              {t('public.footer.rightsReserved', {
                year: new Date().getFullYear(),
                brandName: siteSettings.brandName,
              })}
            </p>
            <p>{t('public.footer.architectureBadge')}</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
