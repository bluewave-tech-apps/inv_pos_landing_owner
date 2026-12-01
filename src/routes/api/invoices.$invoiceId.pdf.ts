import { createFileRoute } from '@tanstack/react-router'
import { PERMISSIONS } from '@/lib/permissions'
import { requireStaffPermission, resolveAuthenticatedPlatformContext } from '@/server/functions/auth.server'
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
          const { filename, bytes } = await generateAndCacheInvoicePdf(
            ctx,
            params.invoiceId,
            preview,
          )

          return new Response(new Uint8Array(bytes), {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': `inline; filename="${filename}"`,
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
