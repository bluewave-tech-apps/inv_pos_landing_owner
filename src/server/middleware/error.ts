export class AppError extends Error {
  public readonly statusCode: number
  public readonly code: string
  public readonly exposeMessage: boolean
  public readonly details?: unknown

  constructor(
    message: string,
    options: {
      statusCode?: number
      code?: string
      exposeMessage?: boolean
      details?: unknown
    } = {},
  ) {
    super(message)
    this.name = new.target.name
    this.statusCode = options.statusCode ?? 500
    this.code = options.code ?? 'INTERNAL_ERROR'
    this.exposeMessage = options.exposeMessage ?? this.statusCode < 500
    this.details = options.details
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication required.', code = 'UNAUTHENTICATED') {
    super(message, { statusCode: 401, code, exposeMessage: true })
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Access denied.', code = 'FORBIDDEN') {
    super(message, { statusCode: 403, code, exposeMessage: true })
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Invalid request payload.', details?: unknown) {
    super(message, { statusCode: 400, code: 'VALIDATION_ERROR', exposeMessage: true, details })
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource was not found.') {
    super(message, { statusCode: 404, code: 'NOT_FOUND', exposeMessage: true })
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Operation conflicts with existing state.', code = 'CONFLICT') {
    super(message, { statusCode: 409, code, exposeMessage: true })
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds: number

  constructor(retryAfterSeconds = 60, message = 'Too many requests. Please try again later.') {
    super(message, { statusCode: 429, code: 'RATE_LIMITED', exposeMessage: true })
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export interface SerializedErrorBody {
  error: {
    code: string
    message: string
    correlationId?: string
    details?: unknown
  }
}

export function serializeError(
  err: unknown,
  correlationId?: string,
): { statusCode: number; body: SerializedErrorBody; headers: Record<string, string> } {
  if (err instanceof AppError) {
    const headers: Record<string, string> = {}
    if (err instanceof RateLimitError) {
      headers['Retry-After'] = String(err.retryAfterSeconds)
    }
    return {
      statusCode: err.statusCode,
      headers,
      body: {
        error: {
          code: err.code,
          message: err.exposeMessage ? err.message : 'An unexpected server error occurred.',
          ...(correlationId ? { correlationId } : {}),
          ...(err.exposeMessage && err.details !== undefined ? { details: err.details } : {}),
        },
      },
    }
  }

  return {
    statusCode: 500,
    headers: {},
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
        ...(correlationId ? { correlationId } : {}),
      },
    },
  }
}

export function toErrorResponse(err: unknown, correlationId?: string): Response {
  const { statusCode, body, headers } = serializeError(err, correlationId)
  return Response.json(body, {
    status: statusCode,
    headers,
  })
}

const SAFE_ERROR_CODE_REGEX = /^[A-Z0-9_]{2,64}$/

export interface SanitizedServerFnError {
  appError: AppError
  logTag: '[serverFn:error]' | '[serverFn:unhandled]'
  logPayload: Record<string, unknown>
}

export function formatSanitizedServerError(
  err: unknown,
  errorRef: string,
): SanitizedServerFnError {
  if (err instanceof AppError) {
    const safeCode = SAFE_ERROR_CODE_REGEX.test(err.code) ? err.code : 'INTERNAL_ERROR'
    return {
      logTag: '[serverFn:error]',
      logPayload: {
        ref: errorRef,
        code: err.code,
        statusCode: err.statusCode,
        message: err.message,
      },
      appError: new AppError(
        `An unexpected server error occurred. (Code: ${safeCode}, Ref: ${errorRef})`,
        {
          statusCode: err.statusCode,
          code: safeCode,
          exposeMessage: true,
        },
      ),
    }
  }

  return {
    logTag: '[serverFn:unhandled]',
    logPayload: {
      ref: errorRef,
      message: err instanceof Error ? err.message : String(err),
    },
    appError: new AppError(
      `An unexpected server error occurred. (Code: INTERNAL_ERROR, Ref: ${errorRef})`,
      {
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        exposeMessage: true,
      },
    ),
  }
}
