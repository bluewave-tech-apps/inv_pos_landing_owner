import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { Layers, ShieldCheck } from 'lucide-react'
import { LanguageSwitcher } from '@/components/blocks/language-switcher'
import { useT } from '@/i18n'

export const Route = createFileRoute('/_auth')({
  component: AuthLayoutComponent,
})

function AuthLayoutComponent() {
  const t = useT()

  return (
    <div className="flex min-h-screen flex-col justify-between bg-muted/30 px-4 py-8 sm:px-6">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2">
        <Link
          to="/"
          className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <Layers className="size-4" aria-hidden="true" />
          </span>
          <span>{t('common.brand.name')}</span>
        </Link>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-1.5 text-xs font-medium text-muted-foreground sm:inline-flex">
            <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
            {t('common.brand.internalControlPlane')}
          </span>
          <LanguageSwitcher variant="ghost" />
        </div>
      </div>

      <main className="mx-auto my-8 w-full max-w-md">
        <Outlet />
      </main>

      <footer className="mx-auto w-full max-w-md text-center text-xs text-muted-foreground">
        {t('auth.layout.footer')}
      </footer>
    </div>
  )
}
