import { createFileRoute } from '@tanstack/react-router'
import { isSupportedLocale } from '@/i18n/config'
import { resolveServerLocale } from '@/i18n/locale.server'
import { PERMISSIONS } from '@/lib/permissions'
import { sanitizeFilename } from '@/lib/url-safety'
import {
  requireStaffPermission,
  resolveAuthenticatedPlatformContext,
} from '@/server/functions/auth.server'
import { generateAndCacheInvoicePdf } from '@/server/functions/invoices.server'
import { toErrorResponse } from '@/server/middleware/error'
import { createSupabaseServerClient } from '@/server/supabase'

export const Route = createFileRoute('/api/invoices/$invoiceId/pdf')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const supabase = createSupabaseServerClient()
          const ctx = await resolveAuthenticatedPlatformContext(supabase)
          requireStaffPermission(ctx, PERMISSIONS.INVOICES_VIEW)

          const url = new URL(request.url)
          const preview = url.searchParams.get('preview') === 'true'
          const queryLang = url.searchParams.get('lang')
          const locale = isSupportedLocale(queryLang) ? queryLang : await resolveServerLocale()
          const { filename, bytes } = await generateAndCacheInvoicePdf(
            ctx,
            params.invoiceId,
            preview,
            locale,
          )

          const safeName = sanitizeFilename(filename, 'invoice.pdf')
          return new Response(new Uint8Array(bytes), {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': `inline; filename="${safeName}"`,
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'private, no-store',
            },
          })
        } catch (err) {
          return toErrorResponse(err)
        }
      },
    },
  },
})
