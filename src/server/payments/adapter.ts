import { ManualBankTransferAdapter } from './manual'
import { StripePaymentAdapter } from './stripe'

export type NormalizedPaymentStatus =
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'partially_refunded'
  | 'refunded'
  | 'cancelled'

export interface CreatePaymentIntentInput {
  tenantId: string
  invoiceId: string
  amount: string
  currencyCode: string
  billingEmail: string
  idempotencyKey: string
  metadata?: Record<string, string>
}

export interface CreatePaymentIntentResult {
  providerCode: string
  externalReference: string
  clientActionUrl?: string
  status: NormalizedPaymentStatus
}

export interface RefundPaymentInput {
  paymentId: string
  externalReference: string
  amount: string
  currencyCode: string
  reason: string
  idempotencyKey: string
}

export interface VerifiedWebhookEvent {
  externalEventId: string
  eventType: string
  externalPaymentReference: string | null
  status: NormalizedPaymentStatus | null
  amount: string | null
  currencyCode: string | null
  sanitizedPayload: Record<string, unknown>
}

export interface PaymentProviderAdapter {
  readonly providerCode: string
  createCheckoutOrIntent(input: CreatePaymentIntentInput): Promise<CreatePaymentIntentResult>
  refundPayment(
    input: RefundPaymentInput,
  ): Promise<{ externalRefundId: string; status: 'pending' | 'succeeded' | 'failed' }>
  verifyWebhookSignature(rawBody: string, headers: Headers): Promise<boolean>
  parseWebhookEvent(rawBody: string): Promise<VerifiedWebhookEvent>
}

const ADAPTERS: Record<string, PaymentProviderAdapter> = {
  manual_bank_transfer: new ManualBankTransferAdapter(),
  stripe: new StripePaymentAdapter(),
}

export function getPaymentProviderAdapter(providerCode: string): PaymentProviderAdapter | null {
  return ADAPTERS[providerCode.toLowerCase()] ?? null
}
