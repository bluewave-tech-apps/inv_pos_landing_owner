import { createFileRoute } from '@tanstack/react-router'
import { getServerEnv } from '@/server/env'

function resolveBaseUrl(): string {
  const env = getServerEnv()
  return env.APP_URL.replace(/\/+$/, '')
}

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: async () => {
        try {
          const baseUrl = resolveBaseUrl()
          const body = [
            'User-agent: *',
            'Allow: /',
            'Disallow: /admin/',
            'Disallow: /api/',
            'Disallow: /auth/',
            'Disallow: /unauthorized',
            '',
            `Sitemap: ${baseUrl}/sitemap.xml`,
            '',
          ].join('\n')

          return new Response(body, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'public, max-age=3600',
            },
          })
        } catch {
          return new Response('Configuration unavailable.', { status: 500 })
        }
      },
    },
  },
})
