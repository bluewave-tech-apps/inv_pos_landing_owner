import { createFileRoute } from '@tanstack/react-router'
import { getServerEnv } from '@/server/env'
import { createSupabaseServerClient } from '@/server/supabase'

const STATIC_PUBLIC_PATHS = [
  '/',
  '/products',
  '/pricing',
  '/services',
  '/about',
  '/contact',
  '/request-workspace',
]

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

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

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const baseUrl = resolveBaseUrl(request)
        const supabase = createSupabaseServerClient()
        const { data: products } = await supabase
          .from('v_public_products')
          .select('slug, updated_at')
          .order('display_order', { ascending: true })

        const entries: Array<{ loc: string; lastmod?: string }> = STATIC_PUBLIC_PATHS.map(
          (path) => ({
            loc: `${baseUrl}${path}`,
          }),
        )

        for (const product of products ?? []) {
          entries.push({
            loc: `${baseUrl}/products/${encodeURIComponent(product.slug)}`,
            lastmod: product.updated_at ? new Date(product.updated_at).toISOString() : undefined,
          })
        }

        const xmlRows = entries
          .map((entry) => {
            const lastmodTag = entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ''
            return `  <url><loc>${escapeXml(entry.loc)}</loc>${lastmodTag}</url>`
          })
          .join('\n')

        const xml = [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          xmlRows,
          '</urlset>',
          '',
        ].join('\n')

        return new Response(xml, {
          status: 200,
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
          },
        })
      },
    },
  },
})
