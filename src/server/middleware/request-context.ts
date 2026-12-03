import { createMiddleware } from '@tanstack/react-start'
import { buildRequestContext, type RequestContextData } from './request-context.server'

export type { RequestContextData }

export const requestContextMiddleware = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    return next({
      context: buildRequestContext(),
    })
  },
)
