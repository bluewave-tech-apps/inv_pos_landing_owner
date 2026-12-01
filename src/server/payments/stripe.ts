import crypto from 'node:crypto'
import { getServerEnv } from '@/server/env'
import type {
  CreatePaymentIntentInput,
  CreatePaymentIntentResult,
  NormalizedPaymentStatus,
  PaymentProviderAdapter,
  RefundPaymentInput,
  VerifiedWebhookEvent,
} from './adapter'

function parseStripeSignatureHeader(header: string): { timestamp: string; signatures: string[] } | null {
  const parts = header.split(',').map((p) => p.trim())
  let timestamp = ''
  const signatures: string[] = []
  for (const part of parts) {
    const [k, v] = part.split('=')
    if (k === 't' && v) timestamp = v
    if (k === 'v1' && v) signatures.push(v)
  }
  if (!timestamp || signatures.length === 0) return null
  return { timestamp, signatures }
}

function timingSafeHexEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex')
  const bufB = Buffer.from(b, 'hex')
  if (bufA.length === 0 || bufA.length !== bufB.length) return false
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
      return {
        providerCode: this.providerCode,
        externalReference: `pi_sim_${crypto.createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 18)}`,
        status: 'pending',
      }
    }

    const body = new URLSearchParams({
      amount: String(Math.round(Number(input.amount) * 100)),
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
    })

    if (!res.ok) {
      throw new Error(`Stripe PaymentIntent failed with HTTP ${res.status}`)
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
    if (!envSecret || input.externalReference.startsWith('pi_sim_') || !input.externalReference) {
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

    const body = new URLSearchParams({
      payment_intent: input.externalReference,
      amount: String(Math.round(Number(input.amount) * 100)),
    })

    const res = await fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${envSecret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': input.idempotencyKey,
      },
      body,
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

    const tsNum = Number(parsed.timestamp)
    if (!Number.isFinite(tsNum)) return false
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
    const evt = JSON.parse(rawBody) as {
      id: string
      type: string
      data?: {
        object?: {
          id?: string
          payment_intent?: string
          amount?: number
          amount_received?: number
          currency?: string
          metadata?: Record<string, unknown>
        }
      }
    }

    const obj = evt.data?.object ?? {}
    let status: NormalizedPaymentStatus | null = null
    if (evt.type === 'payment_intent.succeeded' || evt.type === 'invoice.paid') {
      status = 'succeeded'
    } else if (evt.type === 'payment_intent.payment_failed') {
      status = 'failed'
    } else if (evt.type === 'charge.refunded') {
      status = 'refunded'
    }

    const rawAmount = obj.amount_received ?? obj.amount
    const decimalAmount =
      typeof rawAmount === 'number' ? (rawAmount / 100).toFixed(4) : null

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
        metadata: obj.metadata ?? {},
      },
    }
  }
}
