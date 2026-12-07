import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LOCALE,
  getDirection,
  getIntlLocale,
  normalizeLocale,
  pluralize,
  translate,
  translateModuleName,
  translatePaymentMethod,
  translatePaymentProvider,
  translatePlanField,
  translateProductField,
  translateRoleName,
  translateStatus,
  translateSupportCategory,
  translateSupportPriority,
} from '@/i18n'
import { arMessages, enMessages } from '@/i18n/messages'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format'
import { shapePdfText } from '@/server/billing/arabic-pdf-text'
import { generateInvoicePdfBytes } from '@/server/billing/pdf-generator'

function flattenEntries(obj: Record<string, unknown>, prefix = ''): Array<[string, string]> {
  const entries: Array<[string, string]> = []
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') {
      entries.push([path, value])
    } else if (value && typeof value === 'object') {
      entries.push(...flattenEntries(value as Record<string, unknown>, path))
    }
  }
  return entries
}

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{\{(\w+)\}\}/g) ?? []
  return [...new Set(matches)].sort()
}

describe('i18n dictionaries and parity', () => {
  it('maintains 100% key and interpolation placeholder parity between en and ar', () => {
    const enEntries = flattenEntries(enMessages as unknown as Record<string, unknown>)
    const arEntries = flattenEntries(arMessages as unknown as Record<string, unknown>)

    const enMap = new Map(enEntries)
    const arMap = new Map(arEntries)

    expect(enMap.size).toBeGreaterThan(200)
    expect([...arMap.keys()].sort()).toEqual([...enMap.keys()].sort())

    for (const [key, enVal] of enEntries) {
      const arVal = arMap.get(key)
      expect(arVal, `Missing ar key ${key}`).toBeDefined()
      if (enVal.trim().length > 0) {
        expect(arVal?.trim().length, `Empty ar translation for ${key}`).toBeGreaterThan(0)
      }
      expect(extractPlaceholders(arVal ?? ''), `Placeholder mismatch on ${key}`).toEqual(
        extractPlaceholders(enVal),
      )
    }
  })

  it('normalizes locales, directions, and Intl tags safely', () => {
    expect(DEFAULT_LOCALE).toBe('en')
    expect(normalizeLocale(undefined)).toBe('en')
    expect(normalizeLocale('ar-EG')).toBe('ar')
    expect(normalizeLocale('fr')).toBe('en')
    expect(getDirection('en')).toBe('ltr')
    expect(getDirection('ar')).toBe('rtl')
    expect(getIntlLocale('ar')).toBe('ar-EG-u-nu-latn')
  })

  it('interpolates parameters and applies Egyptian Arabic plural rules', () => {
    expect(translate('ar', 'admin.invoices.toastFinalized', { number: 'BW-INV-100' })).toContain(
      'BW-INV-100',
    )

    const forms = {
      zero: 'مفيش رسائل',
      one: 'رسالة واحدة',
      two: 'رسالتين',
      few: '{{count}} رسائل',
      many: '{{count}} رسالة',
      other: '{{count}} رسالة',
    }
    expect(pluralize('ar', 0, forms)).toBe('مفيش رسائل')
    expect(pluralize('ar', 1, forms)).toBe('رسالة واحدة')
    expect(pluralize('ar', 2, forms)).toBe('رسالتين')
    expect(pluralize('ar', 5, forms)).toBe('5 رسائل')
    expect(pluralize('ar', 15, forms)).toBe('15 رسالة')
  })

  it('translates statuses and catalog lookups in Egyptian Arabic', () => {
    expect(translateStatus('en', 'past_due')).toBe('Past Due')
    expect(translateStatus('ar', 'past_due')).toBe('متأخرة الدفع')
    expect(translateStatus('ar', 'PAID')).toBe('مدفوعة')

    expect(translateProductField('ar', 'pos', 'name', 'POS')).not.toBe('POS')
    expect(translatePlanField('ar', 'growth', 'name', 'Growth')).toBeTruthy()
    expect(translateRoleName('ar', 'billing_manager', 'Billing Manager')).not.toBe(
      'Billing Manager',
    )
    expect(translateModuleName('ar', 'Tenants', 'Tenants')).toBe('الشركات والعملاء')
    expect(translateSupportCategory('ar', 'Billing & Invoices', 'Billing & Invoices')).not.toBe(
      'Billing & Invoices',
    )
    expect(translateSupportPriority('ar', 'urgent', 'Urgent')).not.toBe('Urgent')
    expect(translatePaymentProvider('ar', 'stripe', 'Stripe')).toBeTruthy()
    expect(translatePaymentMethod('ar', 'bank_transfer')).toBeTruthy()
  })
})

describe('locale-aware formatters', () => {
  it('formats numbers, currencies, and dates with Western digits in ar locale', () => {
    const arNum = formatNumber(12345.5, 'ar')
    expect(arNum).toMatch(/[0-9]/)
    expect(arNum).not.toMatch(/[\u0660-\u0669]/)

    const arMoney = formatCurrency(199, 'USD', 'ar')
    expect(arMoney).toMatch(/199/)

    const enDate = formatDate('2026-03-15T10:30:00Z', 'en')
    const arDate = formatDate('2026-03-15T10:30:00Z', 'ar')
    const arDateTime = formatDateTime('2026-03-15T10:30:00Z', 'ar')

    expect(enDate).toContain('2026')
    expect(arDate).toContain('2026')
    expect(arDate).toMatch(/مارس/)
    expect(arDateTime).toMatch(/2026/)
  })
})

describe('bilingual invoice PDF generation', () => {
  const samplePayload = {
    invoiceNumber: 'BW-INV-2026-0042',
    status: 'issued',
    currencyCode: 'USD',
    issuedAt: '2026-03-15T10:00:00Z',
    dueAt: '2026-03-30T10:00:00Z',
    companyName: 'Nile Logistics Co.',
    legalName: 'شركة النيل للوجستيات',
    billingEmail: 'billing@nilelogistics.eg',
    taxId: 'EG-300-400-500',
    subtotalAmount: 298,
    discountAmount: 20,
    taxAmount: 38.92,
    totalAmount: 316.92,
    amountPaid: 100,
    amountDue: 216.92,
    lines: [
      {
        description: 'Growth Plan Monthly Subscription & Fleet Dispatch Add-on',
        quantity: 1,
        unitAmount: 298,
        lineTotal: 298,
      },
    ],
  }

  it('shapes Arabic text for visual BiDi PDF rendering', () => {
    const shaped = shapePdfText('فاتورة رقم BW-INV-2026-0042 بمبلغ 316.92', 'rtl')
    expect(shaped.length).toBeGreaterThan(10)
    expect(shaped).toContain('BW-INV-2026-0042')
    expect(shaped).toContain('316.92')
  })

  it('generates valid PDF bytes in both English (LTR) and Arabic (RTL)', async () => {
    const enBytes = await generateInvoicePdfBytes({ ...samplePayload, locale: 'en' })
    const arBytes = await generateInvoicePdfBytes({ ...samplePayload, locale: 'ar' })

    expect(Buffer.from(enBytes).toString('utf8', 0, 8)).toContain('%PDF-1.7')
    expect(Buffer.from(arBytes).toString('utf8', 0, 8)).toContain('%PDF-1.7')
    expect(enBytes.byteLength).toBeGreaterThan(2000)
    expect(arBytes.byteLength).toBeGreaterThan(2000)
  })
})
