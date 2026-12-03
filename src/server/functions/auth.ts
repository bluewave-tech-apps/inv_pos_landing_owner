import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { rateLimitMiddleware } from '@/server/middleware/rate-limit'
import { requestContextMiddleware } from '@/server/middleware/request-context'
import {
  handleAuthCallback,
  handlePlatformLogin,
  handlePlatformLogout,
  handleRequestPasswordReset,
  handleUpdatePassword,
  resolveCurrentPlatformSession,
} from './auth.server'

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
})

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
})

const resetPasswordSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters.'),
})

const authCallbackSchema = z.object({
  code: z.string().min(1).optional(),
  tokenHash: z.string().min(1).optional(),
  type: z.enum(['invite', 'recovery', 'email', 'magiclink']).optional(),
  accessToken: z.string().min(1).optional(),
  refreshToken: z.string().min(1).optional(),
})

export const getCurrentPlatformSession = createServerFn({ method: 'GET' })
  .middleware([requestContextMiddleware])
  .handler(async ({ context }) => resolveCurrentPlatformSession(context.supabase))

export const loginPlatformUser = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('auth')])
  .validator(loginSchema)
  .handler(async ({ data, context }) =>
    handlePlatformLogin(context.supabase, data.email, data.password, {
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      correlationId: context.correlationId,
    }),
  )

export const logoutPlatformUser = createServerFn({ method: 'POST' })
  .middleware([requestContextMiddleware])
  .handler(async ({ context }) =>
    handlePlatformLogout(context.supabase, {
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      correlationId: context.correlationId,
    }),
  )

export const requestPlatformPasswordReset = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('auth')])
  .validator(forgotPasswordSchema)
  .handler(async ({ data, context }) => handleRequestPasswordReset(context.supabase, data.email))

export const completeAuthCallback = createServerFn({ method: 'POST' })
  .middleware([requestContextMiddleware])
  .validator(authCallbackSchema)
  .handler(async ({ data, context }) => handleAuthCallback(context.supabase, data))

export const completePlatformPasswordReset = createServerFn({ method: 'POST' })
  .middleware([requestContextMiddleware])
  .validator(resetPasswordSchema)
  .handler(async ({ data, context }) =>
    handleUpdatePassword(context.supabase, data.password, {
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      correlationId: context.correlationId,
    }),
  )
