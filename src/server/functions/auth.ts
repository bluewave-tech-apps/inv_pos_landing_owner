import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { authMiddleware } from '@/server/middleware/auth'
import { rateLimitMiddleware } from '@/server/middleware/rate-limit'
import { requestContextMiddleware } from '@/server/middleware/request-context'
import {
  handleAuthCallback,
  handleChangeMyPassword,
  handleGetMyProfileActivity,
  handlePlatformLogin,
  handlePlatformLogout,
  handleRequestPasswordReset,
  handleUpdatePassword,
  handleUpdateProfileName,
  resolveCurrentPlatformSession,
} from './auth.server'

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters.')
    .max(128, 'Password must be at most 128 characters.'),
})

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
})

const resetPasswordSchema = z.object({
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be at most 128 characters.'),
})

const authCallbackSchema = z
  .object({
    code: z.string().min(1).max(512).optional(),
    tokenHash: z.string().min(1).max(512).optional(),
    type: z.enum(['invite', 'recovery', 'email', 'magiclink']).optional(),
  })
  .refine((d) => Boolean(d.code) || (Boolean(d.tokenHash) && Boolean(d.type)), {
    message: 'Missing authentication callback code or verification token.',
  })

const updateProfileNameSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(120, 'Full name must be at most 120 characters.'),
})

const changeMyPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(128),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters.')
      .max(128, 'New password must be at most 128 characters.'),
    confirmPassword: z.string().min(1, 'Please confirm your new password.').max(128),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'New password must be different from your current password.',
    path: ['newPassword'],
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
  .handler(async ({ data, context }) =>
    handleRequestPasswordReset(context.supabase, data.email, {
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      correlationId: context.correlationId,
    }),
  )

export const completeAuthCallback = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('auth')])
  .validator(authCallbackSchema)
  .handler(async ({ data, context }) =>
    handleAuthCallback(context.supabase, data, {
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      correlationId: context.correlationId,
    }),
  )

export const completePlatformPasswordReset = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('auth')])
  .validator(resetPasswordSchema)
  .handler(async ({ data, context }) =>
    handleUpdatePassword(
      context.supabase,
      data.password,
      {
        ipAddress: context.ipAddress,
        userAgent: context.userAgent,
        correlationId: context.correlationId,
      },
      { requireRecoveryIntent: true },
    ),
  )

export const updateMyProfileName = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .validator(updateProfileNameSchema)
  .handler(async ({ data, context }) =>
    handleUpdateProfileName(context, data.fullName, {
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      correlationId: context.correlationId,
    }),
  )

export const changeMyPassword = createServerFn({ method: 'POST' })
  .middleware([rateLimitMiddleware('auth'), authMiddleware])
  .validator(changeMyPasswordSchema)
  .handler(async ({ data, context }) =>
    handleChangeMyPassword(context.supabase, context, data, {
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      correlationId: context.correlationId,
    }),
  )

export const getMyProfileActivity = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }) => handleGetMyProfileActivity(context))
