import { createFileRoute } from '@tanstack/react-router'
import { processPaymentWebhookRequest } from '@/server/functions/payments.server'

export const Route = createFileRoute('/api/webhooks/payments/$provider')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const rawBody = await request.text()
        const result = await processPaymentWebhookRequest(
          params.provider,
          rawBody,
          request.headers,
        )
        return Response.json(result.body, { status: result.statusCode })
      },
    },
  },
})
