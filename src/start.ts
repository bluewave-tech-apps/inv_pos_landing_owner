import { isNotFound, isRedirect } from '@tanstack/react-router'
import {
  type CsrfMiddlewareOptions,
  createCsrfMiddleware,
  createMiddleware,
  createServerOnlyFn,
  createStart,
} from '@tanstack/react-start'
import { AppError, AuthorizationError, toErrorResponse } from '@/server/middleware/error'
import {
  buildSecurityHeaders,
  generateCspNonce,
  isAllowedCsrfOrigin,
  runWithRequestCspNonce,
  validateCsrfOrigin,
} from '@/server/middleware/security-headers.server'

function attachHeaders(response: Response, headersToAdd: Record<string, string>): Response {
  try {
    for (const [key, value] of Object.entries(headersToAdd)) {
      response.headers.set(key, value)
    }
    return response
  } catch {
    const clonedHeaders = new Headers(response.headers)
    for (const [key, value] of Object.entries(headersToAdd)) {
      clonedHeaders.set(key, value)
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: clonedHeaders,
    })
  }
}

const securityHeadersMiddleware = createMiddleware({ type: 'request' }).server(
  async ({ request, next }) => {
    const nonce = generateCspNonce()
    const secHeaders = buildSecurityHeaders(request, { nonce })
    try {
      validateCsrfOrigin(request)
    } catch (err) {
      if (err instanceof AuthorizationError) {
        return attachHeaders(toErrorResponse(err), secHeaders)
      }
      throw err
    }

    const result = await runWithRequestCspNonce(nonce, () => next())
    const response = attachHeaders(result.response, secHeaders)
    return {
      ...result,
      response,
    }
  },
)

const serverFnErrorSanitizerMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    try {
      return await next()
    } catch (err) {
      if (isRedirect(err) || isNotFound(err)) {
        throw err
      }

      if (err instanceof AppError) {
        if (!err.exposeMessage) {
          console.error('[serverFn:error]', {
            code: err.code,
            statusCode: err.statusCode,
            message: err.message,
          })
          throw new AppError('An unexpected server error occurred.', {
            statusCode: err.statusCode,
            code: err.code,
            exposeMessage: true,
          })
        }
        throw err
      }

      console.error('[serverFn:unhandled]', err instanceof Error ? err.message : String(err))
      throw new AppError('An unexpected server error occurred.', {
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        exposeMessage: true,
      })
    }
  },
)

const checkAllowedCsrfOrigin = createServerOnlyFn((origin: string, request: Request) =>
  isAllowedCsrfOrigin(origin, request),
)

const buildCsrfFailureResponse = createServerOnlyFn(() =>
  toErrorResponse(
    new AuthorizationError('Cross-site server function request rejected.', 'CSRF_ORIGIN_MISMATCH'),
  ),
)

export const serverFnCsrfOptions = {
  filter: (ctx) => ctx.handlerType === 'serverFn',
  origin: (origin, ctx) => checkAllowedCsrfOrigin(origin, ctx.request),
  failureResponse: () => buildCsrfFailureResponse(),
} satisfies CsrfMiddlewareOptions

export const csrfMiddleware = createCsrfMiddleware(serverFnCsrfOptions)

export const startInstance = createStart(() => ({
  requestMiddleware: [securityHeadersMiddleware, csrfMiddleware],
  functionMiddleware: [serverFnErrorSanitizerMiddleware],
}))
