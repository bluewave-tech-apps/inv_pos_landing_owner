import { createFileRoute, Link } from '@tanstack/react-router'
import { MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DEFAULT_LOCALE, translate, useT } from '@/i18n'

export const Route = createFileRoute('/_auth/auth/verify-email')({
  loader: ({ context }) => ({ locale: context.locale }),
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'auth.verifyEmail.metaTitle') },
    ],
  }),
  component: VerifyEmailPage,
})

function VerifyEmailPage() {
  const t = useT()

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <MailCheck className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">{t('auth.verifyEmail.title')}</CardTitle>
        <CardDescription>{t('auth.verifyEmail.subtitle')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t('auth.verifyEmail.body')}
        </p>
        <Button className="w-full" asChild>
          <Link to="/auth/login" search={{ redirect: undefined, reason: undefined }}>
            {t('auth.verifyEmail.continue')}
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}
