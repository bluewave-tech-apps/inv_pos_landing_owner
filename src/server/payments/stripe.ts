import crypto from 'node:crypto'
import { z } from 'zod'
import { sanitizeAuditValue } from '@/server/audit'
import { getServerEnv } from '@/server/env'
import { AppError } from '@/server/middleware/error'
import type {
  CreatePaymentIntentInput,
  CreatePaymentIntentResult,
  NormalizedPaymentStatus,
  PaymentProviderAdapter,
  RefundPaymentInput,
  VerifiedWebhookEvent,
} from './adapter'

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'RWF', 'PYG'])
const THREE_DECIMAL_CURRENCIES = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND'])
const STRIPE_HEX_SIG_REGEX = /^[0-9a-f]{64}$/i
const STRIPE_TS_REGEX = /^\d+$/

function getCurrencyMinorUnitFactor(currencyCode: string | null | undefined): number {
  const code = (currencyCode ?? 'USD').trim().toUpperCase()
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 1
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 1000
  return 100
}

function getCurrencyDecimals(currencyCode: string | null | undefined): number {
  const factor = getCurrencyMinorUnitFactor(currencyCode)
  if (factor === 1) return 0
  if (factor === 1000) return 3
  return 2
}

function isSimulationPermitted(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false
  }
  return process.env.ALLOW_PAYMENT_SIMULATION === 'true' || process.env.NODE_ENV === 'test'
}

const stripeWebhookSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.string().min(1).max(120),
  data: z
    .object({
      object: z
        .object({
          id: z.string().optional(),
          payment_intent: z.string().nullable().optional(),
          amount: z.number().finite().nonnegative().optional(),
          amount_received: z.number().finite().nonnegative().optional(),
          amount_refunded: z.number().finite().nonnegative().optional(),
          currency: z.string().min(3).max(3).optional(),
          metadata: z.record(z.string(), z.unknown()).optional(),
        })
        .passthrough()
        .optional(),
    })
    .optional(),
})

function parseStripeSignatureHeader(
  header: string,
): { timestamp: string; signatures: string[] } | null {
  const parts = header.split(',').map((p) => p.trim())
  let timestamp = ''
  const signatures: string[] = []
  for (const part of parts) {
    const eqIdx = part.indexOf('=')
    if (eqIdx <= 0) continue
    const k = part.slice(0, eqIdx)
    const v = part.slice(eqIdx + 1)
    if (k === 't' && v) timestamp = v
    if (k === 'v1' && v) signatures.push(v)
  }
  if (!timestamp || !STRIPE_TS_REGEX.test(timestamp) || signatures.length === 0) return null
  return { timestamp, signatures }
}

function timingSafeHexEquals(a: string, b: string): boolean {
  if (!STRIPE_HEX_SIG_REGEX.test(a) || !STRIPE_HEX_SIG_REGEX.test(b)) return false
  const bufA = Buffer.from(a, 'hex')
  const bufB = Buffer.from(b, 'hex')
  if (bufA.length !== 32 || bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export class StripePaymentAdapter implements PaymentProviderAdapter {
  public readonly providerCode = 'stripe'

  private getWebhookSecret(): string | null {
    try {
      return getServerEnv().STRIPE_WEBHOOK_SECRET ?? process.env.STRIPE_WEBHOOK_SECRET ?? null
    } catch {
      return process.env.STRIPE_WEBHOOK_SECRET ?? null
    }
  }

  public async createCheckoutOrIntent(
    input: CreatePaymentIntentInput,
  ): Promise<CreatePaymentIntentResult> {
    const envSecret = process.env.STRIPE_SECRET_KEY
    if (!envSecret) {
      if (!isSimulationPermitted()) {
        throw new AppError('Stripe secret key is not configured for payment processing.', {
          statusCode: 503,
          code: 'PAYMENT_PROVIDER_UNCONFIGURED',
          exposeMessage: true,
        })
      }
      return {
        providerCode: this.providerCode,
        externalReference: `pi_sim_${crypto.createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 18)}`,
        status: 'pending',
      }
    }

    const factor = getCurrencyMinorUnitFactor(input.currencyCode)
    const body = new URLSearchParams({
      amount: String(Math.round(Number(input.amount) * factor)),
      currency: input.currencyCode.toLowerCase(),
      receipt_email: input.billingEmail,
      'metadata[tenantId]': input.tenantId,
      'metadata[invoiceId]': input.invoiceId,
    })

    const res = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${envSecret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': input.idempotencyKey,
      },
      body,
      signal: AbortSignal.timeout(15_000),
    })

    if (!res.ok) {
      throw new AppError(`Stripe PaymentIntent failed with HTTP ${res.status}`, {
        statusCode: 502,
        code: 'STRIPE_INTENT_FAILED',
      })
    }
    const data = (await res.json()) as { id: string; status: string }
    return {
      providerCode: this.providerCode,
      externalReference: data.id,
      status: data.status === 'succeeded' ? 'succeeded' : 'processing',
    }
  }

  public async refundPayment(
    input: RefundPaymentInput,
  ): Promise<{ externalRefundId: string; status: 'pending' | 'succeeded' | 'failed' }> {
    const envSecret = process.env.STRIPE_SECRET_KEY
    const isMissingOrSimRef =
      !input.externalReference || input.externalReference.startsWith('pi_sim_')
    if (!envSecret || isMissingOrSimRef) {
      if (!isSimulationPermitted()) {
        throw new AppError(
          'Stripe refund cannot be processed without live credentials and a valid Stripe payment reference.',
          {
            statusCode: 503,
            code: 'STRIPE_REFUND_UNAVAILABLE',
            exposeMessage: true,
          },
        )
      }
      const suffix = crypto
        .createHash('sha256')
        .update(`${input.paymentId}:${input.idempotencyKey}`)
        .digest('hex')
        .slice(0, 14)
      return {
        externalRefundId: `re_sim_${suffix}`,
        status: 'succeeded',
      }
    }

    const factor = getCurrencyMinorUnitFactor(input.currencyCode)
    const body = new URLSearchParams({
      payment_intent: input.externalReference,
      amount: String(Math.round(Number(input.amount) * factor)),
    })

    const res = await fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${envSecret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': input.idempotencyKey,
      },
      body,
      signal: AbortSignal.timeout(15_000),
    })

    if (!res.ok) {
      return { externalRefundId: '', status: 'failed' }
    }
    const data = (await res.json()) as { id: string; status: string }
    return {
      externalRefundId: data.id,
      status: data.status === 'failed' ? 'failed' : 'succeeded',
    }
  }

  public async verifyWebhookSignature(rawBody: string, headers: Headers): Promise<boolean> {
    const secret = this.getWebhookSecret()
    const sigHeader = headers.get('stripe-signature')
    if (!secret || !sigHeader) return false

    const parsed = parseStripeSignatureHeader(sigHeader)
    if (!parsed) return false

    const tsNum = Number.parseInt(parsed.timestamp, 10)
    if (!Number.isSafeInteger(tsNum)) return false
    // Allow 5-minute replay tolerance
    if (Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
      return false
    }

    const signedPayload = `${parsed.timestamp}.${rawBody}`
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(signedPayload, 'utf8')
      .digest('hex')

    return parsed.signatures.some((sig) => timingSafeHexEquals(sig, expectedSig))
  }

  public async parseWebhookEvent(rawBody: string): Promise<VerifiedWebhookEvent> {
    let rawJson: unknown
    try {
      rawJson = JSON.parse(rawBody)
    } catch {
      throw new AppError('Malformed Stripe webhook JSON payload.', {
        statusCode: 400,
        code: 'INVALID_WEBHOOK_JSON',
        exposeMessage: true,
      })
    }

    const parsed = stripeWebhookSchema.safeParse(rawJson)
    if (!parsed.success) {
      throw new AppError('Invalid Stripe webhook event schema.', {
        statusCode: 400,
        code: 'INVALID_WEBHOOK_PAYLOAD',
        exposeMessage: true,
      })
    }

    const evt = parsed.data
    const obj = evt.data?.object ?? {}
    let status: NormalizedPaymentStatus | null = null
    if (evt.type === 'payment_intent.succeeded' || evt.type === 'invoice.paid') {
      status = 'succeeded'
    } else if (evt.type === 'payment_intent.payment_failed') {
      status = 'failed'
    } else if (evt.type === 'charge.refunded') {
      if (
        typeof obj.amount_refunded === 'number' &&
        typeof obj.amount === 'number' &&
        obj.amount > 0 &&
        obj.amount_refunded < obj.amount
      ) {
        status = 'partially_refunded'
      } else {
        status = 'refunded'
      }
    }

    const factor = getCurrencyMinorUnitFactor(obj.currency)
    const decimals = Math.max(2, getCurrencyDecimals(obj.currency))
    const rawAmount =
      evt.type === 'charge.refunded'
        ? (obj.amount_refunded ?? obj.amount)
        : (obj.amount_received ?? obj.amount)
    const decimalAmount =
      typeof rawAmount === 'number' ? (rawAmount / factor).toFixed(Math.max(4, decimals)) : null

    return {
      externalEventId: evt.id,
      eventType: evt.type,
      externalPaymentReference: obj.payment_intent ?? obj.id ?? null,
      status,
      amount: decimalAmount,
      currencyCode: obj.currency ? obj.currency.toUpperCase() : null,
      sanitizedPayload: {
        id: evt.id,
        type: evt.type,
        objectId: obj.id ?? null,
        metadata: sanitizeAuditValue(obj.metadata ?? {}),
      },
    }
  }
}
