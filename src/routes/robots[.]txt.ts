import { createFileRoute } from '@tanstack/react-router'
import { getServerEnv } from '@/server/env'

function resolveBaseUrl(request: Request): string {
  try {
    const env = getServerEnv()
    if (env.APP_URL) {
      return env.APP_URL.replace(/\/+$/, '')
    }
  } catch {
    // Fallback to request origin
  }
  return new URL(request.url).origin.replace(/\/+$/, '')
}

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const baseUrl = resolveBaseUrl(request)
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
      },
    },
  },
})
