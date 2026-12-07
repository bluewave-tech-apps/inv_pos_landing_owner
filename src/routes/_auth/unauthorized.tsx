import { createFileRoute, Link } from '@tanstack/react-router'
import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DEFAULT_LOCALE, translate, useT } from '@/i18n'
import { logoutPlatformUser } from '@/server/functions/auth'
import { useAuthStore } from '@/stores/auth-store'

export const Route = createFileRoute('/_auth/unauthorized')({
  loader: ({ context }) => ({ locale: context.locale }),
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'auth.unauthorized.metaTitle') },
    ],
  }),
  component: UnauthorizedPage,
})

function UnauthorizedPage() {
  const t = useT()

  async function handleSignOut() {
    await logoutPlatformUser().catch(() => {})
    useAuthStore.getState().clearSession()
    window.location.assign('/')
  }

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
          <ShieldAlert className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">{t('auth.unauthorized.title')}</CardTitle>
        <CardDescription>{t('auth.unauthorized.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t('auth.unauthorized.body')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to="/">{t('auth.unauthorized.returnWebsite')}</Link>
          </Button>
          <Button type="button" onClick={() => void handleSignOut()}>
            {t('auth.unauthorized.signOut')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
