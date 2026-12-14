import { createFileRoute } from '@tanstack/react-router'
import { processPaymentWebhookRequest } from '@/server/functions/payments.server'
import { AppError, toErrorResponse } from '@/server/middleware/error'

const MAX_WEBHOOK_BODY_BYTES = 512 * 1024

export const Route = createFileRoute('/api/webhooks/payments/$provider')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const contentLength = Number(request.headers.get('content-length') ?? '0')
          if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BODY_BYTES) {
            throw new AppError('Webhook payload exceeds maximum allowed size.', {
              statusCode: 413,
              code: 'PAYLOAD_TOO_LARGE',
              exposeMessage: true,
            })
          }

          const rawBody = await request.text()
          if (Buffer.byteLength(rawBody, 'utf8') > MAX_WEBHOOK_BODY_BYTES) {
            throw new AppError('Webhook payload exceeds maximum allowed size.', {
              statusCode: 413,
              code: 'PAYLOAD_TOO_LARGE',
              exposeMessage: true,
            })
          }

          const result = await processPaymentWebhookRequest(
            params.provider,
            rawBody,
            request.headers,
          )
          return Response.json(result.body, { status: result.statusCode })
        } catch (err) {
          return toErrorResponse(err)
        }
      },
    },
  },
})
