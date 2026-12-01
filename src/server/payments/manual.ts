import crypto from 'node:crypto'
import type {
  CreatePaymentIntentInput,
  CreatePaymentIntentResult,
  PaymentProviderAdapter,
  RefundPaymentInput,
  VerifiedWebhookEvent,
} from './adapter'

export class ManualBankTransferAdapter implements PaymentProviderAdapter {
  public readonly providerCode = 'manual_bank_transfer'

  public async createCheckoutOrIntent(
    input: CreatePaymentIntentInput,
  ): Promise<CreatePaymentIntentResult> {
    return {
      providerCode: this.providerCode,
      externalReference: `BANK-${input.idempotencyKey.slice(0, 16).toUpperCase()}`,
      status: 'pending',
    }
  }

  public async refundPayment(
    input: RefundPaymentInput,
  ): Promise<{ externalRefundId: string; status: 'pending' | 'succeeded' | 'failed' }> {
    const hash = crypto
      .createHash('sha256')
      .update(`${input.paymentId}:${input.idempotencyKey}`)
      .digest('hex')
      .slice(0, 12)
      .toUpperCase()
    return {
      externalRefundId: `MAN-REF-${hash}`,
      status: 'succeeded',
    }
  }

  public async verifyWebhookSignature(): Promise<boolean> {
    return false
  }

  public async parseWebhookEvent(): Promise<VerifiedWebhookEvent> {
    throw new Error('Manual bank transfer does not accept external webhooks.')
  }
}
