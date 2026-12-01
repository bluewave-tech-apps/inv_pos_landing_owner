/// <reference types="vite/client" />
import type { ReactNode } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouter,
} from '@tanstack/react-router'
import { ErrorState } from '@/components/blocks/error-state'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import appCss from '@/styles/app.css?url'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'BlueWave Tech | Modular SaaS Platform & Built-In Shipping' },
      {
        name: 'description',
        content:
          'Enterprise Inventory, POS, ERP, Clinic, Gym, Property, and Built-In Shipping & Delivery SaaS platform.',
      },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  component: RootComponent,
  errorComponent: RootErrorComponent,
  notFoundComponent: RootNotFoundComponent,
  shellComponent: RootDocument,
})

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" dir="ltr">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        {children}
        <Toaster position="top-right" richColors />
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
  const message =
    error instanceof Error && process.env.NODE_ENV !== 'production'
      ? error.message
      : 'An unexpected error occurred while rendering this page.'

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center p-6">
      <ErrorState
        title="Application Error"
        description={message}
        onRetry={() => void router.invalidate()}
      />
    </main>
  )
}

function RootNotFoundComponent() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center p-6 text-center">
      <p className="text-xs font-semibold tracking-wider text-primary uppercase">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">Page not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The requested route does not exist or has been moved.
      </p>
      <Button asChild className="mt-6" size="sm">
        <a href="/">Return home</a>
      </Button>
    </main>
  )
}
