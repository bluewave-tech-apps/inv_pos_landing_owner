import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, Layers, ShieldCheck } from 'lucide-react'
import { buildAdminNavTree } from '@/components/blocks/admin-nav-tree'
import { usePlatformSession } from '@/components/blocks/admin-shell'
import { getDomainLabel, MODULE_ICONS } from '@/components/blocks/admin-sidebar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DEFAULT_LOCALE,
  translate,
  translateModuleName,
  translateRoleName,
  translateScreenTitle,
  useI18n,
} from '@/i18n'

export const Route = createFileRoute('/_admin/admin/')({
  loader: ({ context }) => ({ locale: context.locale }),
  head: ({ loaderData }) => ({
    meta: [{ title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'admin.index.metaTitle') }],
  }),
  component: AdminIndexPage,
})

function AdminIndexPage() {
  const session = usePlatformSession()
  const { locale, t } = useI18n()
  const sections = buildAdminNavTree(session.sidebarScreens)

  return (
    <div className="space-y-8 text-start">
      <div className="flex flex-col justify-between gap-4 border-b pb-6 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <p className="mono-eyebrow text-primary">{t('common.brand.controlPlane')}</p>
          <h1 className="display-heading text-2xl font-semibold text-foreground sm:text-3xl">
            {t('admin.index.welcome', { name: session.platformUser.fullName })}
          </h1>
          <p className="text-sm text-muted-foreground">{t('admin.index.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {session.platformUser.roles.map((r) => (
            <Badge key={r.id} variant="outline" className="gap-1.5">
              <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
              {translateRoleName(locale, r.code, r.name)}
            </Badge>
          ))}
        </div>
      </div>

      <div className="space-y-8">
        {sections.map((section) => {
          const screens = section.nodes.flatMap((n) =>
            n.type === 'leaf' ? [n.screen] : n.children,
          )
          return (
            <section key={section.domainId} className="space-y-3">
              <div className="flex items-center justify-between border-b pb-2">
                <h2 className="mono-eyebrow text-muted-foreground">
                  {getDomainLabel(t, section.domainId)}
                </h2>
                <Badge variant="mono">{screens.length}</Badge>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {screens.map((screen) => {
                  const Icon = MODULE_ICONS[screen.moduleCode] ?? Layers
                  return (
                    <Card
                      key={screen.id}
                      className="gap-4 transition-colors hover:border-primary/40"
                    >
                      <CardHeader className="pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="mono-eyebrow text-[10px] text-muted-foreground">
                            {translateModuleName(locale, screen.moduleCode, screen.moduleName)}
                          </span>
                          <span className="flex size-7 items-center justify-center rounded-md bg-accent text-primary">
                            <Icon className="size-3.5" aria-hidden="true" />
                          </span>
                        </div>
                        <CardTitle className="text-base">
                          {translateScreenTitle(locale, screen.code, screen.title)}
                        </CardTitle>
                        <CardDescription className="font-mono text-xs">
                          {screen.routePath}
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <Button variant="outline" size="sm" asChild>
                          <Link to={screen.routePath as never}>
                            {t('common.actions.open')}
                            <ArrowRight
                              className="ms-1.5 size-3.5 rtl:rotate-180"
                              aria-hidden="true"
                            />
                          </Link>
                        </Button>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
