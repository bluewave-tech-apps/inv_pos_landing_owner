import fs from 'node:fs/promises'
import path from 'node:path'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  sanitizePdfText,
  splitPdfBidiRuns,
  wrapBidiText,
} from '@/server/billing/arabic-pdf-text'
import {
  formatPdfCurrency,
  generateInvoicePdfBytes,
  type InvoicePdfPayload,
} from '@/server/billing/pdf-generator'

describe('Arabic BiDi PDF text engine & static Cairo fonts', () => {
  it('strips invisible BiDi marks and normalizes non-breaking spaces', () => {
    const raw = '\u200F1,430.00\u00A0US$\u200E\uFEFF\nLine 2'
    expect(sanitizePdfText(raw)).toBe('1,430.00 US$ Line 2')
  })

  it('segments mixed Arabic/Latin/date strings into forward LTR runs and logical RTL Arabic runs', () => {
    const headerRuns = splitPdfBidiRuns('منصة BlueWave Tech - فاتورة تجارية', 'rtl')
    expect(headerRuns.some((r) => r.kind === 'ltr' && r.text === 'BlueWave Tech')).toBe(true)
    expect(headerRuns.some((r) => r.kind === 'rtl-ar' && r.text.includes('منصة'))).toBe(true)
    expect(headerRuns.some((r) => r.kind === 'rtl-ar' && r.text.includes('فاتورة تجارية'))).toBe(
      true,
    )

    const dateRuns = splitPdfBidiRuns('7 ديسمبر 2026 - 7 ديسمبر 2027', 'rtl')
    const ltrTokens = dateRuns.filter((r) => r.kind === 'ltr').map((r) => r.text)
    expect(ltrTokens).toEqual(['2027', '7', '2026', '7'])

    const emailRuns = splitPdfBidiRuns('بريد الفوترة: bluewavetechapps@gmail.com', 'rtl')
    expect(emailRuns[0]).toEqual({ kind: 'ltr', text: 'bluewavetechapps@gmail.com' })
    expect(emailRuns[1]?.kind).toBe('rtl-ar')
  })

  it('mirrors brackets properly inside Arabic RTL runs for fontkit OpenType layout', async () => {
    const fontBytes = await fs.readFile(
      path.resolve(process.cwd(), 'src/server/billing/fonts/Cairo-Regular.ttf'),
    )
    const fkFont = fontkit.create(fontBytes)
    const runs = splitPdfBidiRuns('الباقة (تجريبي)', 'rtl')
    expect(runs).toHaveLength(1)
    const arabicRun = runs[0]
    expect(arabicRun?.kind).toBe('rtl-ar')

    const laid = fkFont.layout(arabicRun?.text ?? '')
    const glyphNames = laid.glyphs.map((g) => (g as unknown as { name: string }).name)
    const leftParenIdx = glyphNames.indexOf('parenleft')
    const rightParenIdx = glyphNames.indexOf('parenright')

    expect(leftParenIdx).toBeGreaterThanOrEqual(0)
    expect(rightParenIdx).toBeGreaterThan(leftParenIdx)
    expect(laid.glyphs.filter((g) => g.id === 0)).toHaveLength(0)
  })

  it('loads all 3 static Cairo weights with zero missing glyphs for Arabic, ligatures, and symbols', async () => {
    const samples = [
      'فاتورة تجارية - منصة BlueWave Tech',
      'الإجمالي النهائي والمبلغ المستحق',
      'لا لإ لأ بر 7 ديسمبر 2026 – 7 ديسمبر 2027',
      '$1,430.00 -$20.00 1,430.00 ج.م 500.00 ر.س',
    ]

    for (const file of ['Cairo-Regular.ttf', 'Cairo-SemiBold.ttf', 'Cairo-Bold.ttf']) {
      const bytes = await fs.readFile(path.resolve(process.cwd(), 'src/server/billing/fonts', file))
      const fkFont = fontkit.create(bytes) as unknown as {
        variationAxes: Record<string, unknown>
        layout: ReturnType<typeof fontkit.create>['layout']
      }
      expect(Object.keys(fkFont.variationAxes)).toHaveLength(0)

      for (const sample of samples) {
        for (const run of splitPdfBidiRuns(sample, 'rtl')) {
          const laid = fkFont.layout(run.text)
          const missing = laid.glyphs.filter((g) => g.id === 0)
          expect(missing, `Missing glyph in ${file} for run "${run.text}"`).toHaveLength(0)
        }
      }
    }
  })

  it('formats PDF currencies cleanly without invisible BiDi marks or reversed $US', () => {
    expect(formatPdfCurrency(1430, 'USD', 'ar')).toEqual({
      text: '$1,430.00',
      baseDirection: 'ltr',
    })
    expect(formatPdfCurrency(-20, 'USD', 'ar')).toEqual({
      text: '-$20.00',
      baseDirection: 'ltr',
    })
    expect(formatPdfCurrency(1430, 'EGP', 'ar')).toEqual({
      text: '1,430.00 ج.م',
      baseDirection: 'rtl',
    })
    expect(formatPdfCurrency(1430, 'EGP', 'en')).toEqual({
      text: 'EGP 1,430.00',
      baseDirection: 'ltr',
    })
  })

  it('wraps long unbroken tokens cleanly within maxWidth', async () => {
    const doc = await PDFDocument.create()
    doc.registerFontkit(fontkit)
    const bytes = await fs.readFile(
      path.resolve(process.cwd(), 'src/server/billing/fonts/Cairo-Regular.ttf'),
    )
    const font = await doc.embedFont(bytes, { subset: true })

    const lines = wrapBidiText(
      'very.long.billing.department.address@enterprise-customer-domain.example.com',
      font,
      9,
      120,
      'ltr',
    )
    expect(lines.length).toBeGreaterThan(1)
  })
})

describe('Commercial bilingual invoice PDF generator', () => {
  const richPayload: InvoicePdfPayload = {
    invoiceNumber: 'BW-INV-2026-0099',
    invoiceType: 'subscription',
    status: 'partially_paid',
    currencyCode: 'USD',
    issuedAt: '2026-12-07T10:00:00Z',
    dueAt: '2026-12-21T10:00:00Z',
    isDraft: false,
    tenantCode: 'TEN-BLUEWAVE',
    companyName: 'BlueWave Tech Apps',
    legalName: 'شركة الموجة الزرقاء للتقنية',
    billingEmail: 'bluewavetechapps@gmail.com',
    customerPhone: '+20 100 555 0199',
    billingAddressLines: ['14 El-Tahrir St, Dokki', 'Giza, 12311', 'Egypt'],
    taxId: 'EG-501-992-110',
    taxExempt: false,
    issuer: {
      name: 'BlueWave Tech',
      supportEmail: 'billing@bluewavetech.io',
      supportPhone: '+1 (415) 555-0140',
      defaultDueDays: 14,
    },
    subtotalAmount: 1630,
    discountAmount: 200,
    taxAmount: 200.2,
    totalAmount: 1630.2,
    amountPaid: 500,
    amountDue: 1130.2,
    subscriptionSummary: {
      planName: 'Growth',
      planVersionNumber: 1,
      billingIntervalCode: 'annual',
      periodStart: '2026-12-07T00:00:00Z',
      periodEnd: '2027-12-07T00:00:00Z',
      includedProducts: ['POS Terminal', 'Inventory Core', 'Shipping Hub', 'B2B Marketplace'],
    },
    taxes: [
      {
        taxName: 'VAT',
        ratePercent: 14,
        taxableAmount: 1430,
        taxAmount: 200.2,
      },
    ],
    allocations: [
      {
        paymentNumber: 'PAY-2026-0041',
        amount: 500,
        allocatedAt: '2026-12-07T12:00:00Z',
      },
    ],
    creditNotes: [
      {
        creditNoteNumber: 'BW-CN-2026-0003',
        reason: 'Onboarding credit',
        totalAmount: 50,
        issuedAt: '2026-12-07T13:00:00Z',
      },
    ],
    lines: [
      {
        lineType: 'subscription',
        description: 'Growth (v1) — annual (2026-12-07 – 2027-12-07)',
        quantity: 1,
        unitAmount: 1430,
        discountAmount: 200,
        lineTotal: 1230,
        periodStart: '2026-12-07T00:00:00Z',
        periodEnd: '2027-12-07T00:00:00Z',
        metadata: {
          planName: 'Growth',
          planVersionNumber: 1,
          billingIntervalCode: 'annual',
        },
      },
      {
        lineType: 'addon',
        description: 'Extra POS Branch Terminal Pack',
        quantity: 2,
        unitAmount: 100,
        discountAmount: 0,
        lineTotal: 200,
        periodStart: '2026-12-07T00:00:00Z',
        periodEnd: '2027-12-07T00:00:00Z',
      },
    ],
  }

  it('generates detailed commercial PDFs in both English and Arabic', async () => {
    const enBytes = await generateInvoicePdfBytes({ ...richPayload, locale: 'en' })
    const arBytes = await generateInvoicePdfBytes({ ...richPayload, locale: 'ar' })

    const enDoc = await PDFDocument.load(enBytes)
    const arDoc = await PDFDocument.load(arBytes)

    expect(enDoc.getPageCount()).toBe(1)
    expect(arDoc.getPageCount()).toBe(1)
    expect(enBytes.byteLength).toBeGreaterThan(10000)
    expect(arBytes.byteLength).toBeGreaterThan(10000)
  })

  it('paginates long invoices cleanly across multiple pages with repeating headers', async () => {
    const manyLines = Array.from({ length: 24 }, (_, idx) => ({
      lineType: 'addon',
      description: `Warehouse & POS Module Expansion Pack #${idx + 1} — Multi-branch Sync`,
      quantity: idx + 1,
      unitAmount: 45,
      discountAmount: 0,
      lineTotal: (idx + 1) * 45,
      periodStart: '2026-12-07T00:00:00Z',
      periodEnd: '2027-01-07T00:00:00Z',
    }))

    const arMultiBytes = await generateInvoicePdfBytes({
      ...richPayload,
      status: 'draft',
      isDraft: true,
      invoiceNumber: 'DRAFT-0B2EFCF1',
      lines: manyLines,
      locale: 'ar',
    })
    const arMultiDoc = await PDFDocument.load(arMultiBytes)
    expect(arMultiDoc.getPageCount()).toBeGreaterThanOrEqual(2)
  })
})
