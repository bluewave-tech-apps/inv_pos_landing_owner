import { createFileRoute, Link, Outlet } from '@tanstack/react-router'
import { Activity, Gauge, Layers, ShieldCheck } from 'lucide-react'
import { LanguageSwitcher } from '@/components/blocks/language-switcher'
import { ThemeSwitcher } from '@/components/blocks/theme-switcher'
import { useT } from '@/i18n'

export const Route = createFileRoute('/_auth')({
  component: AuthLayoutComponent,
})

function AuthLayoutComponent() {
  const t = useT()

  const pillars = [
    {
      icon: ShieldCheck,
      title: t('auth.layout.pillar1Title'),
      body: t('auth.layout.pillar1Body'),
      tone: 'text-primary bg-primary/15',
    },
    {
      icon: Gauge,
      title: t('auth.layout.pillar2Title'),
      body: t('auth.layout.pillar2Body'),
      tone: 'text-purple-300 bg-brand-violet/25',
    },
    {
      icon: Activity,
      title: t('auth.layout.pillar3Title'),
      body: t('auth.layout.pillar3Body'),
      tone: 'text-success bg-success/15',
    },
  ]

  return (
    <div className="grid min-h-screen lg:grid-cols-12">
      {/* Inline-Start Obsidian Editorial Brand Panel */}
      <aside className="surface-editorial-dark hidden flex-col justify-between border-e border-editorial-border p-10 text-start lg:col-span-5 lg:flex xl:p-14">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-base font-semibold tracking-tight text-editorial-foreground"
          >
            <span className="flex size-8 items-center justify-center rounded-md bg-primary text-white">
              <Layers className="size-4" aria-hidden="true" />
            </span>
            <span className="flex items-center gap-1.5">
              <span>{t('common.brand.name')}</span>
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
            </span>
          </Link>
        </div>

        <div className="my-auto space-y-8 py-12">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-editorial-border bg-editorial-surface px-3 py-1">
              <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
              <span className="mono-eyebrow text-editorial-foreground">
                {t('auth.layout.eyebrow')}
              </span>
            </div>
            <h1 className="display-heading text-3xl font-semibold text-editorial-foreground xl:text-4xl">
              {t('auth.layout.headline')}
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-editorial-muted">
              {t('auth.layout.subheadline')}
            </p>
          </div>

          <div className="space-y-3">
            {pillars.map((pillar) => {
              const Icon = pillar.icon
              return (
                <div
                  key={pillar.title}
                  className="flex items-start gap-3.5 rounded-lg border border-editorial-border bg-editorial-surface/80 p-4"
                >
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-md ${pillar.tone}`}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-editorial-foreground">
                      {pillar.title}
                    </p>
                    <p className="text-xs leading-relaxed text-editorial-muted">{pillar.body}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <p className="text-xs leading-relaxed text-editorial-muted">{t('auth.layout.footer')}</p>
      </aside>

      {/* Inline-End Form Workspace */}
      <div className="flex flex-col justify-between bg-muted/50 px-4 py-6 sm:px-8 dark:bg-background lg:col-span-7">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2 lg:max-w-lg">
          <Link
            to="/"
            className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground lg:invisible"
          >
            <span className="flex size-8 items-center justify-center rounded-md bg-primary text-white">
              <Layers className="size-4" aria-hidden="true" />
            </span>
            <span>{t('common.brand.name')}</span>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeSwitcher variant="ghost" size="icon" className="size-8" />
            <LanguageSwitcher variant="ghost" />
          </div>
        </div>

        <main className="mx-auto my-8 w-full max-w-md">
          <Outlet />
        </main>

        <footer className="mx-auto w-full max-w-md text-center text-xs text-muted-foreground lg:invisible">
          {t('auth.layout.footer')}
        </footer>
      </div>
    </div>
  )
}
