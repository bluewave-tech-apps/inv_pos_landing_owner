/// <reference types="vite/client" />

import type { QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useRouter,
} from '@tanstack/react-router'
import { type ReactNode, useEffect } from 'react'
import { ErrorState } from '@/components/blocks/error-state'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { DEFAULT_LOCALE, getDirection, translate } from '@/i18n'
import { I18nProvider, useT } from '@/i18n/context'
import { getRequestLocale } from '@/i18n/server'
import { getCurrentPlatformSession } from '@/server/functions/auth'
import { useAuthStore } from '@/stores/auth-store'
import { type UiDirection, type UiLocale, useUiStore } from '@/stores/ui-store'
import appCss from '@/styles/app.css?url'
import type { PlatformSession } from '@/types/domain'

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('bw-ui-theme');var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',!!d);}catch(e){}})();`

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async (): Promise<{
    locale: UiLocale
    dir: UiDirection
    authSession: PlatformSession | null
    authReason: 'UNAUTHENTICATED' | 'NOT_PLATFORM_STAFF' | null
  }> => {
    const [localeResult, sessionResult] = await Promise.all([
      getRequestLocale().catch(() => ({
        locale: DEFAULT_LOCALE,
        dir: getDirection(DEFAULT_LOCALE),
      })),
      getCurrentPlatformSession().catch(() => ({
        authenticated: false as const,
        reason: 'UNAUTHENTICATED' as const,
      })),
    ])

    if (sessionResult.authenticated) {
      return {
        ...localeResult,
        authSession: sessionResult.session,
        authReason: null,
      }
    }

    return {
      ...localeResult,
      authSession: null,
      authReason: sessionResult.reason,
    }
  },
  loader: ({ context }) => ({
    locale: context.locale,
    dir: context.dir,
    authSession: context.authSession,
  }),
  head: ({ loaderData }) => {
    const locale = loaderData?.locale ?? DEFAULT_LOCALE
    return {
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { title: translate(locale, 'public.seo.homeTitle') },
        {
          name: 'description',
          content: translate(locale, 'public.seo.homeDescription'),
        },
      ],
      links: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600;700&display=swap',
        },
        { rel: 'stylesheet', href: appCss },
      ],
    }
  },
  component: RootComponent,
  errorComponent: RootErrorComponent,
  notFoundComponent: RootNotFoundComponent,
  shellComponent: RootDocument,
})

function ThemeSync() {
  const theme = useUiStore((s) => s.theme)
  const hydrateFromStorage = useUiStore((s) => s.hydrateFromStorage)

  useEffect(() => {
    hydrateFromStorage()
  }, [hydrateFromStorage])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const isDark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', isDark)
    }
    apply()
    if (theme === 'system') {
      media.addEventListener('change', apply)
      return () => media.removeEventListener('change', apply)
    }
    return undefined
  }, [theme])

  return null
}

function AuthStoreSync({ session }: { session: PlatformSession | null }) {
  const setSession = useAuthStore((s) => s.setSession)

  useEffect(() => {
    setSession(session)
  }, [session, setSession])

  return null
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  const loaderData = Route.useLoaderData()
  const router = useRouter()
  const locale: UiLocale = loaderData?.locale ?? DEFAULT_LOCALE
  const dir: UiDirection = loaderData?.dir ?? getDirection(locale)
  const authSession: PlatformSession | null = loaderData?.authSession ?? null

  return (
    <html lang={locale} dir={dir} suppressHydrationWarning>
      <head>
        <HeadContent />
        <script>{THEME_INIT_SCRIPT}</script>
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <ThemeSync />
        <AuthStoreSync session={authSession} />
        <I18nProvider
          initialLocale={locale}
          onLocaleChanged={async () => {
            await router.invalidate()
          }}
        >
          {children}
          <Toaster position={dir === 'rtl' ? 'top-left' : 'top-right'} dir={dir} richColors />
        </I18nProvider>
        <Scripts />
      </body>
    </html>
  )
}

function RootComponent() {
  return <Outlet />
}

function RootErrorComponent({ error }: { error: unknown }) {
  const router = useRouter()
  const t = useT()
  const message =
    error instanceof Error && process.env.NODE_ENV !== 'production'
      ? error.message
      : t('common.errors.unexpectedRenderError')

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center p-6">
      <ErrorState
        title={t('common.errors.applicationError')}
        description={message}
        onRetry={() => void router.invalidate()}
      />
    </main>
  )
}

function RootNotFoundComponent() {
  const t = useT()
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center p-6 text-center">
      <p className="text-xs font-semibold tracking-wider text-primary uppercase">
        {t('common.errors.notFoundCode')}
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
        {t('common.errors.notFoundTitle')}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('common.errors.notFoundDescription')}</p>
      <Button asChild className="mt-6" size="sm">
        <a href="/">{t('common.actions.returnHome')}</a>
      </Button>
    </main>
  )
}
