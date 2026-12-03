import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { usePlatformSession } from '@/components/blocks/admin-shell'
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

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {t('admin.index.welcome', { name: session.platformUser.fullName })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('admin.index.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {session.platformUser.roles.map((r) => (
            <Badge key={r.id} variant="outline">
              <ShieldCheck className="me-1 size-3.5 text-primary" aria-hidden="true" />
              {translateRoleName(locale, r.code, r.name)}
            </Badge>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {session.sidebarScreens.map((screen) => (
          <Card key={screen.id} className="surface-hairline">
            <CardHeader className="pb-2">
              <p className="text-xs font-medium text-muted-foreground uppercase">
                {translateModuleName(locale, screen.moduleCode, screen.moduleName)}
              </p>
              <CardTitle className="text-base">
                {translateScreenTitle(locale, screen.code, screen.title)}
              </CardTitle>
              <CardDescription className="font-mono text-xs">{screen.routePath}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" size="sm" asChild>
                <Link to={screen.routePath as never}>
                  {t('common.actions.open')}
                  <ArrowRight className="ms-1.5 size-3.5 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
