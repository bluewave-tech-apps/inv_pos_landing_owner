import { useEffect, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { AlertCircle, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DEFAULT_LOCALE, translate, useI18n } from '@/i18n'
import { completeAuthCallback } from '@/server/functions/auth'

type CallbackOtpType = 'invite' | 'recovery' | 'email' | 'magiclink'

const VALID_OTP_TYPES = new Set<string>(['invite', 'recovery', 'email', 'magiclink'])

function parseOtpType(value: unknown): CallbackOtpType | undefined {
  return typeof value === 'string' && VALID_OTP_TYPES.has(value)
    ? (value as CallbackOtpType)
    : undefined
}

function getSafeNextPath(
  nextParam: string | undefined,
  resolvedType: CallbackOtpType | undefined,
  staffStatus: string,
): string {
  if (nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//')) {
    return nextParam
  }
  if (resolvedType === 'invite' || resolvedType === 'recovery' || staffStatus === 'invited') {
    return '/auth/reset-password'
  }
  return '/admin'
}

export const Route = createFileRoute('/_auth/auth/callback')({
  loader: ({ context }) => ({ locale: context.locale }),
  validateSearch: (search: Record<string, unknown>) => ({
    code: typeof search.code === 'string' ? search.code : undefined,
    token_hash: typeof search.token_hash === 'string' ? search.token_hash : undefined,
    type: parseOtpType(search.type),
    next: typeof search.next === 'string' ? search.next : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
    error_description:
      typeof search.error_description === 'string' ? search.error_description : undefined,
  }),
  head: ({ loaderData }) => ({
    meta: [
      { title: translate(loaderData?.locale ?? DEFAULT_LOCALE, 'auth.callback.metaTitle') },
    ],
  }),
  component: AuthCallbackPage,
})

function AuthCallbackPage() {
  const navigate = useNavigate()
  const search = Route.useSearch()
  const { locale, t } = useI18n()
  const startedRef = useRef(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true

    async function runCallback() {
      const rawHash = window.location.hash.replace(/^#/, '')
      const hashParams = new URLSearchParams(rawHash)

      const urlError =
        search.error_description ||
        search.error ||
        hashParams.get('error_description') ||
        hashParams.get('error')

      if (urlError) {
        setErrorMessage(urlError)
        return
      }

      const accessToken = hashParams.get('access_token') || undefined
      const refreshToken = hashParams.get('refresh_token') || undefined
      const resolvedType = search.type ?? parseOtpType(hashParams.get('type'))

      try {
        const result = await completeAuthCallback({
          data: {
            code: search.code,
            tokenHash: search.token_hash,
            type: resolvedType,
            accessToken,
            refreshToken,
          },
        })

        if (result.status === 'unauthorized') {
          await navigate({ to: '/unauthorized' })
          return
        }

        const target = getSafeNextPath(search.next, resolvedType, result.staffStatus)
        window.location.assign(target)
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : translate(locale, 'auth.callback.errorFallback'),
        )
      }
    }

    void runCallback()
  }, [
    locale,
    navigate,
    search.code,
    search.error,
    search.error_description,
    search.next,
    search.token_hash,
    search.type,
  ])

  if (errorMessage) {
    return (
      <Card className="surface-hairline text-start">
        <CardHeader className="space-y-2">
          <div className="flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" aria-hidden="true" />
          </div>
          <CardTitle className="text-xl">{t('auth.callback.errorTitle')}</CardTitle>
          <CardDescription>{errorMessage}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button className="w-full" asChild>
            <Link to="/auth/login" search={{ redirect: undefined, reason: undefined }}>
              {t('auth.callback.returnToSignIn')}
            </Link>
          </Button>
          <Button variant="outline" className="w-full" asChild>
            <Link to="/auth/forgot-password">{t('auth.callback.requestNewLink')}</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="surface-hairline text-start">
      <CardHeader className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-lg bg-accent text-primary">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">{t('auth.callback.verifyingTitle')}</CardTitle>
        <CardDescription>{t('auth.callback.verifyingSubtitle')}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">{t('auth.callback.verifyingBody')}</p>
      </CardContent>
    </Card>
  )
}
