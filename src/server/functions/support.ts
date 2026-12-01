import { createServerFn } from '@tanstack/react-start'
import { PERMISSIONS } from '@/lib/permissions'
import { requirePermission } from '@/server/middleware/rbac'
import {
  assignTicketHandler,
  createTicketHandler,
  getTicketDetailHandler,
  listTicketsHandler,
  replyToTicketHandler,
} from './support.server'

export const listTickets = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.SUPPORT_VIEW)])
  .handler(async ({ context }) => listTicketsHandler(context))

export const getTicketDetail = createServerFn({ method: 'GET' })
  .middleware([requirePermission(PERMISSIONS.SUPPORT_VIEW)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => getTicketDetailHandler(context, data))

export const createTicket = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SUPPORT_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => createTicketHandler(context, data))

export const replyToTicket = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SUPPORT_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => replyToTicketHandler(context, data))

export const assignTicket = createServerFn({ method: 'POST' })
  .middleware([requirePermission(PERMISSIONS.SUPPORT_MANAGE)])
  .validator((data: unknown) => data)
  .handler(async ({ data, context }) => assignTicketHandler(context, data))
