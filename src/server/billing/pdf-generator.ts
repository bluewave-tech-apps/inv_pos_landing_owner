import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, type PDFFont, type PDFPage, rgb } from 'pdf-lib'
import {
  DEFAULT_LOCALE,
  translate,
  translateInterval,
  translateStatus,
  type UiLocale,
} from '@/i18n'
import { formatDate, formatNumber } from '@/lib/format'
import {
  drawBidiText,
  measureBidiTextWidth,
  sanitizePdfText,
  wrapBidiText,
} from './arabic-pdf-text'

export interface InvoicePdfPayload {
  invoiceNumber: string
  invoiceType?: string
  status: string
  currencyCode: string
  issuedAt: string | null
  dueAt: string | null
  paidAt?: string | null
  isDraft?: boolean
  tenantCode?: string
  companyName: string
  legalName: string
  billingEmail: string
  customerPhone?: string | null
  billingAddressLines?: string[]
  taxId: string | null
  taxExempt?: boolean
  issuer?: {
    name: string
    supportEmail?: string | null
    supportPhone?: string | null
    defaultDueDays?: number | null
  }
  subtotalAmount: number
  discountAmount: number
  taxAmount: number
  totalAmount: number
  amountPaid: number
  amountDue: number
  locale?: UiLocale
  subscriptionSummary?: {
    planName: string
    planVersionNumber: number
    billingIntervalCode: string
    periodStart: string | null
    periodEnd: string | null
    includedProducts: string[]
  } | null
  taxes?: Array<{
    taxName: string
    ratePercent: number
    taxableAmount: number
    taxAmount: number
  }>
  allocations?: Array<{
    paymentNumber: string
    amount: number
    allocatedAt: string
  }>
  creditNotes?: Array<{
    creditNoteNumber: string
    reason: string
    totalAmount: number
    issuedAt: string | null
  }>
  lines: Array<{
    lineType?: string
    description: string
    quantity: number
    unitAmount: number
    discountAmount?: number
    taxAmount?: number
    lineTotal: number
    periodStart?: string | null
    periodEnd?: string | null
    metadata?: Record<string, unknown>
  }>
}

type FontWeight = 'regular' | 'semibold' | 'bold'
type FontSet = Record<FontWeight, PDFFont>

const FONT_FILENAMES: Record<FontWeight, string> = {
  regular: 'Cairo-Regular.ttf',
  semibold: 'Cairo-SemiBold.ttf',
  bold: 'Cairo-Bold.ttf',
}

const cachedFontBytes: Partial<Record<FontWeight, Uint8Array>> = {}

async function loadCairoWeightBytes(weight: FontWeight): Promise<Uint8Array> {
  const existing = cachedFontBytes[weight]
  if (existing) return existing

  const filename = FONT_FILENAMES[weight]
  const moduleDir = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    path.resolve(moduleDir, 'fonts', filename),
    path.resolve(process.cwd(), 'src/server/billing/fonts', filename),
  ]

  for (const candidate of candidates) {
    try {
      const bytes = await fs.readFile(candidate)
      const uint8 = new Uint8Array(bytes)
      cachedFontBytes[weight] = uint8
      return uint8
    } catch {
      // Try next candidate path
    }
  }

  throw new Error(`${filename} font asset not found for PDF generation.`)
}

async function loadCairoFontSet(doc: PDFDocument): Promise<FontSet> {
  const [regBytes, semiBytes, boldBytes] = await Promise.all([
    loadCairoWeightBytes('regular'),
    loadCairoWeightBytes('semibold'),
    loadCairoWeightBytes('bold'),
  ])

  const [regular, semibold, bold] = await Promise.all([
    doc.embedFont(regBytes, { subset: true }),
    doc.embedFont(semiBytes, { subset: true }),
    doc.embedFont(boldBytes, { subset: true }),
  ])

  return { regular, semibold, bold }
}

const ARABIC_CURRENCY_SYMBOLS: Record<string, string> = {
  EGP: 'ج.م',
  SAR: 'ر.س',
  AED: 'د.إ',
  KWD: 'د.ك',
  QAR: 'ر.ق',
  BHD: 'د.ب',
  OMR: 'ر.ع',
  JOD: 'د.أ',
}

const SYMBOL_PREFIX_CURRENCIES: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
}

const THREE_DECIMAL_CURRENCIES = new Set(['KWD', 'BHD', 'OMR', 'JOD'])
const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW'])

export function formatPdfCurrency(
  amount: number,
  currencyCode: string,
  locale: UiLocale,
): { text: string; baseDirection: 'ltr' | 'rtl' } {
  const safe = Number.isFinite(amount) ? amount : 0
  const isNegative = safe < 0
  const abs = Math.abs(safe)
  const code = (currencyCode || 'USD').trim().toUpperCase()
  const decimals = ZERO_DECIMAL_CURRENCIES.has(code)
    ? 0
    : THREE_DECIMAL_CURRENCIES.has(code)
      ? 3
      : 2

  const formattedNum = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs)

  const sign = isNegative ? '-' : ''
  const symbolPrefix = SYMBOL_PREFIX_CURRENCIES[code]
  if (symbolPrefix) {
    return {
      text: `${sign}${symbolPrefix}${formattedNum}`,
      baseDirection: 'ltr',
    }
  }

  if (locale === 'ar' && ARABIC_CURRENCY_SYMBOLS[code]) {
    const arSymbol = ARABIC_CURRENCY_SYMBOLS[code]
    return {
      text: `${sign}${formattedNum} ${arSymbol}`,
      baseDirection: 'rtl',
    }
  }

  return {
    text: `${sign}${code} ${formattedNum}`,
    baseDirection: 'ltr',
  }
}

function formatPdfDiscount(
  amount: number,
  currencyCode: string,
  locale: UiLocale,
): { text: string; baseDirection: 'ltr' | 'rtl' } {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0
  if (safe <= 0.0001) {
    return formatPdfCurrency(0, currencyCode, locale)
  }
  return formatPdfCurrency(-safe, currencyCode, locale)
}

const PALETTE = {
  obsidian: rgb(0.071, 0.075, 0.102), // #12131a
  obsidianSoft: rgb(0.11, 0.118, 0.161), // #1c1e29
  ink: rgb(0.043, 0.043, 0.043), // #0b0b0b
  muted: rgb(0.314, 0.357, 0.424), // #505b6c
  subtle: rgb(0.561, 0.596, 0.671), // #8f98ab
  headerMuted: rgb(0.75, 0.78, 0.85),
  coral: rgb(1.0, 0.353, 0.173), // #ff5a2c
  coralSoft: rgb(1.0, 0.945, 0.925), // #fff1ec
  violet: rgb(0.357, 0.129, 0.714), // #5b21b6
  violetSoft: rgb(0.953, 0.937, 0.996), // #f3effe
  violetBorder: rgb(0.847, 0.804, 0.973),
  emerald: rgb(0.0, 0.624, 0.506), // #009f81
  emeraldDark: rgb(0.02, 0.45, 0.36),
  emeraldSoft: rgb(0.914, 0.98, 0.961),
  amber: rgb(0.74, 0.39, 0.02),
  amberSoft: rgb(0.996, 0.953, 0.878),
  amberBorder: rgb(0.96, 0.84, 0.61),
  danger: rgb(0.82, 0.08, 0.08),
  dangerSoft: rgb(0.996, 0.929, 0.929),
  dangerBorder: rgb(0.96, 0.78, 0.78),
  surface: rgb(0.965, 0.969, 0.98), // #f6f7fa
  zebra: rgb(0.984, 0.986, 0.992),
  border: rgb(0.898, 0.906, 0.933), // #e5e7ee
  white: rgb(1, 1, 1),
}

function getStatusBadgeTheme(status: string): {
  bg: ReturnType<typeof rgb>
  fg: ReturnType<typeof rgb>
} {
  const normalized = status.trim().toLowerCase()
  if (normalized === 'paid' || normalized === 'succeeded' || normalized === 'completed') {
    return { bg: PALETTE.emerald, fg: PALETTE.white }
  }
  if (normalized === 'void' || normalized === 'overdue' || normalized === 'failed' || normalized === 'uncollectible') {
    return { bg: PALETTE.danger, fg: PALETTE.white }
  }
  if (normalized === 'draft') {
    return { bg: rgb(0.24, 0.27, 0.35), fg: PALETTE.white }
  }
  if (normalized === 'partially_paid' || normalized === 'past_due') {
    return { bg: PALETTE.amber, fg: PALETTE.white }
  }
  return { bg: PALETTE.coral, fg: PALETTE.white }
}

const KNOWN_LINE_TYPES = new Set([
  'subscription',
  'addon',
  'usage',
  'one_time',
  'discount',
  'proration',
  'adjustment',
])

const KNOWN_INVOICE_TYPES = new Set([
  'subscription',
  'renewal',
  'addon',
  'usage',
  'one_time',
  'adjustment',
])

function resolveLocalizedLineDescription(
  line: InvoicePdfPayload['lines'][number],
  locale: UiLocale,
): string {
  const cleanDesc = sanitizePdfText(line.description)
  if (locale !== 'ar' || !line.metadata) {
    return cleanDesc
  }

  const meta = line.metadata
  const planName = typeof meta.planName === 'string' ? meta.planName : null
  const planVersion =
    typeof meta.planVersionNumber === 'number' || typeof meta.planVersionNumber === 'string'
      ? String(meta.planVersionNumber)
      : null
  const intervalCode = typeof meta.billingIntervalCode === 'string' ? meta.billingIntervalCode : null

  if (line.lineType === 'subscription' && planName) {
    const intervalLabel = intervalCode ? translateInterval('ar', intervalCode) : ''
    const versionPart = planVersion ? ` (v${planVersion})` : ''
    return intervalLabel
      ? `اشتراك باقة ${planName}${versionPart} — ${intervalLabel}`
      : `اشتراك باقة ${planName}${versionPart}`
  }

  return cleanDesc
}

function formatDateRange(start: string | null, end: string | null, locale: UiLocale): string | null {
  if (!start || !end) return null
  return `${formatDate(start, locale)} – ${formatDate(end, locale)}`
}

export async function generateInvoicePdfBytes(payload: InvoicePdfPayload): Promise<Uint8Array> {
  const locale: UiLocale = payload.locale ?? DEFAULT_LOCALE
  const isRtl = locale === 'ar'
  const baseDir: 'ltr' | 'rtl' = isRtl ? 'rtl' : 'ltr'
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate(locale, key, params)

  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fonts = await loadCairoFontSet(doc)

  const pageWidth = 595.28
  const pageHeight = 841.89
  const margin = 40
  const contentWidth = pageWidth - margin * 2
  const footerReserve = 52

  const primaryAlign = isRtl ? 'right' : 'left'
  const secondaryAlign = isRtl ? 'left' : 'right'
  const primaryX = isRtl ? pageWidth - margin : margin
  const secondaryX = isRtl ? margin : pageWidth - margin

  let page = doc.addPage([pageWidth, pageHeight])

  // 1. Top Coral Strip & Obsidian Brand Header Banner
  const topStripHeight = 5
  const headerBannerHeight = 88
  page.drawRectangle({
    x: 0,
    y: pageHeight - topStripHeight,
    width: pageWidth,
    height: topStripHeight,
    color: PALETTE.coral,
  })
  page.drawRectangle({
    x: 0,
    y: pageHeight - topStripHeight - headerBannerHeight,
    width: pageWidth,
    height: headerBannerHeight,
    color: PALETTE.obsidian,
  })

  const issuerName = sanitizePdfText(payload.issuer?.name || t('common.brand.name'))
  const issuerEmail = sanitizePdfText(payload.issuer?.supportEmail || 'support@bluewavetech.io')
  const issuerPhone = payload.issuer?.supportPhone ? sanitizePdfText(payload.issuer.supportPhone) : null
  const issuerContact = issuerPhone ? `${issuerEmail}  ·  ${issuerPhone}` : issuerEmail

  // Geometric emblem (3 layered coral/violet/white bars)
  const emblemSize = 22
  const emblemX = isRtl ? primaryX - emblemSize : primaryX
  const emblemTopY = pageHeight - 25
  page.drawRectangle({
    x: emblemX,
    y: emblemTopY - emblemSize,
    width: emblemSize,
    height: emblemSize,
    color: PALETTE.obsidianSoft,
    borderColor: PALETTE.coral,
    borderWidth: 1.2,
  })
  page.drawRectangle({
    x: emblemX + 4,
    y: emblemTopY - 8,
    width: 14,
    height: 3.5,
    color: PALETTE.coral,
  })
  page.drawRectangle({
    x: emblemX + 4,
    y: emblemTopY - 13.5,
    width: 10,
    height: 3.5,
    color: PALETTE.white,
  })
  page.drawRectangle({
    x: emblemX + 4,
    y: emblemTopY - 19,
    width: 12,
    height: 3,
    color: PALETTE.violet,
  })

  const brandTextX = isRtl ? emblemX - 10 : emblemX + emblemSize + 10
  drawBidiText(page, issuerName, {
    x: brandTextX,
    y: pageHeight - 36,
    font: fonts.bold,
    size: 16,
    color: PALETTE.white,
    align: primaryAlign,
    baseDirection: baseDir,
  })

  drawBidiText(page, t('common.pdf.title'), {
    x: brandTextX,
    y: pageHeight - 54,
    font: fonts.semibold,
    size: 10,
    color: PALETTE.coral,
    align: primaryAlign,
    baseDirection: baseDir,
  })

  drawBidiText(page, issuerContact, {
    x: brandTextX,
    y: pageHeight - 72,
    font: fonts.regular,
    size: 8.2,
    color: PALETTE.headerMuted,
    align: primaryAlign,
    baseDirection: 'ltr',
  })

  // Secondary Header Side: Invoice Number + Status Pill + Currency Pill
  drawBidiText(page, payload.invoiceNumber, {
    x: secondaryX,
    y: pageHeight - 38,
    font: fonts.bold,
    size: 13.5,
    color: PALETTE.white,
    align: secondaryAlign,
    baseDirection: 'ltr',
  })

  const statusLabel = translateStatus(locale, payload.status)
  const statusTheme = getStatusBadgeTheme(payload.status)
  const statusPillPadX = 9
  const statusTextWidth = measureBidiTextWidth(statusLabel, fonts.semibold, 8.5, baseDir)
  const statusPillWidth = statusTextWidth + statusPillPadX * 2
  const pillHeight = 18
  const pillY = pageHeight - 66

  const currencyLabel = payload.currencyCode.trim().toUpperCase()
  const currencyPillPadX = 7
  const currencyTextWidth = measureBidiTextWidth(currencyLabel, fonts.semibold, 8, 'ltr')
  const currencyPillWidth = currencyTextWidth + currencyPillPadX * 2

  const statusPillX = isRtl ? secondaryX : secondaryX - statusPillWidth
  const currencyPillX = isRtl
    ? statusPillX + statusPillWidth + 6
    : statusPillX - currencyPillWidth - 6

  page.drawRectangle({
    x: statusPillX,
    y: pillY,
    width: statusPillWidth,
    height: pillHeight,
    color: statusTheme.bg,
  })
  drawBidiText(page, statusLabel, {
    x: statusPillX + statusPillWidth / 2,
    y: pillY + 5.5,
    font: fonts.semibold,
    size: 8.5,
    color: statusTheme.fg,
    align: 'center',
    baseDirection: baseDir,
  })

  page.drawRectangle({
    x: currencyPillX,
    y: pillY,
    width: currencyPillWidth,
    height: pillHeight,
    color: PALETTE.obsidianSoft,
    borderColor: rgb(0.28, 0.31, 0.4),
    borderWidth: 0.8,
  })
  drawBidiText(page, currencyLabel, {
    x: currencyPillX + currencyPillWidth / 2,
    y: pillY + 5.5,
    font: fonts.semibold,
    size: 8,
    color: PALETTE.headerMuted,
    align: 'center',
    baseDirection: 'ltr',
  })

  let y = pageHeight - topStripHeight - headerBannerHeight - 16

  // 2. Draft / Void Notice Strip
  const normalizedStatus = payload.status.trim().toLowerCase()
  const showDraftNotice = Boolean(payload.isDraft) || normalizedStatus === 'draft'
  const showVoidNotice = normalizedStatus === 'void'
  if (showDraftNotice || showVoidNotice) {
    const bannerH = 22
    page.drawRectangle({
      x: margin,
      y: y - bannerH,
      width: contentWidth,
      height: bannerH,
      color: showVoidNotice ? PALETTE.dangerSoft : PALETTE.amberSoft,
      borderColor: showVoidNotice ? PALETTE.dangerBorder : PALETTE.amberBorder,
      borderWidth: 0.8,
    })
    drawBidiText(
      page,
      showVoidNotice ? t('common.pdf.voidBanner') : t('common.pdf.draftBanner'),
      {
        x: pageWidth / 2,
        y: y - 14.5,
        font: fonts.semibold,
        size: 8.5,
        color: showVoidNotice ? PALETTE.danger : PALETTE.amber,
        align: 'center',
        baseDirection: baseDir,
      },
    )
    y -= bannerH + 14
  }

  // 3. Two-Column Party & Metadata Cards (Mirrored in RTL vs LTR)
  const colGap = 14
  const cardWidth = (contentWidth - colGap) / 2
  const cardPadX = 12
  const cardInnerWidth = cardWidth - cardPadX * 2

  const primaryCardX = isRtl ? pageWidth - margin - cardWidth : margin
  const secondaryCardX = isRtl ? margin : pageWidth - margin - cardWidth

  // Build Billed-To lines
  const cleanLegal = sanitizePdfText(payload.legalName || payload.companyName || '—')
  const cleanCompany = sanitizePdfText(payload.companyName || '')
  const showSeparateCompany =
    cleanCompany.length > 0 && cleanCompany.toLowerCase() !== cleanLegal.toLowerCase()

  const legalWrapped = wrapBidiText(cleanLegal, fonts.bold, 10, cardInnerWidth, baseDir)
  const billedToRows: Array<{
    text: string
    font: PDFFont
    size: number
    color: ReturnType<typeof rgb>
    dir: 'ltr' | 'rtl'
    gapAfter: number
  }> = []

  for (const line of legalWrapped) {
    billedToRows.push({
      text: line,
      font: fonts.bold,
      size: 10,
      color: PALETTE.ink,
      dir: baseDir,
      gapAfter: 13,
    })
  }
  if (showSeparateCompany) {
    for (const line of wrapBidiText(cleanCompany, fonts.regular, 8.5, cardInnerWidth, baseDir)) {
      billedToRows.push({
        text: line,
        font: fonts.regular,
        size: 8.5,
        color: PALETTE.muted,
        dir: baseDir,
        gapAfter: 12,
      })
    }
  }

  const partyMetaPairs: Array<{ text: string; dir: 'ltr' | 'rtl' }> = []
  if (payload.tenantCode) {
    partyMetaPairs.push({
      text: `${t('common.pdf.accountCode')}: ${payload.tenantCode}`,
      dir: baseDir,
    })
  }
  for (const addrLine of payload.billingAddressLines ?? []) {
    const cleanAddr = sanitizePdfText(addrLine)
    if (cleanAddr) partyMetaPairs.push({ text: cleanAddr, dir: baseDir })
  }
  if (payload.billingEmail) {
    partyMetaPairs.push({
      text: `${t('common.pdf.billingEmail')}: ${payload.billingEmail}`,
      dir: baseDir,
    })
  }
  if (payload.customerPhone) {
    partyMetaPairs.push({
      text: `${t('common.pdf.phone')}: ${payload.customerPhone}`,
      dir: baseDir,
    })
  }
  if (payload.taxId) {
    partyMetaPairs.push({
      text: `${t('common.pdf.taxId')}: ${payload.taxId}`,
      dir: baseDir,
    })
  }

  for (const entry of partyMetaPairs) {
    for (const wrapped of wrapBidiText(entry.text, fonts.regular, 8.5, cardInnerWidth, entry.dir)) {
      billedToRows.push({
        text: wrapped,
        font: fonts.regular,
        size: 8.5,
        color: PALETTE.muted,
        dir: entry.dir,
        gapAfter: 12,
      })
    }
  }

  // Build Invoice Details key-value rows
  const invoiceTypeKey =
    payload.invoiceType && KNOWN_INVOICE_TYPES.has(payload.invoiceType)
      ? (`common.pdf.invoiceTypes.${payload.invoiceType}` as Parameters<typeof translate>[1])
      : null
  const invoiceTypeLabel = invoiceTypeKey ? t(invoiceTypeKey) : (payload.invoiceType ?? '—')

  const issuedLabel = payload.issuedAt
    ? formatDate(payload.issuedAt, locale)
    : t('common.pdf.draft')
  const dueLabel = payload.dueAt ? formatDate(payload.dueAt, locale) : t('common.pdf.onReceipt')
  const dueMoney = formatPdfCurrency(payload.amountDue, payload.currencyCode, locale)

  const detailRows: Array<{
    label: string
    value: string
    valueDir: 'ltr' | 'rtl'
    highlight?: boolean
  }> = [
    {
      label: t('common.pdf.invoiceNumber'),
      value: payload.invoiceNumber,
      valueDir: 'ltr',
    },
    {
      label: t('common.pdf.invoiceType'),
      value: invoiceTypeLabel,
      valueDir: baseDir,
    },
    {
      label: t('common.pdf.issued'),
      value: issuedLabel,
      valueDir: baseDir,
    },
    {
      label: t('common.pdf.due'),
      value: dueLabel,
      valueDir: baseDir,
    },
  ]

  if (payload.paidAt) {
    detailRows.push({
      label: t('common.pdf.paidDate'),
      value: formatDate(payload.paidAt, locale),
      valueDir: baseDir,
    })
  }

  detailRows.push({
    label: t('common.pdf.amountDue'),
    value: dueMoney.text,
    valueDir: dueMoney.baseDirection,
    highlight: true,
  })

  const billedContentHeight =
    26 + billedToRows.reduce((s, r) => s + r.gapAfter, 0) + (payload.taxExempt ? 20 : 6)
  const detailContentHeight = 26 + detailRows.length * 16 + 10
  const metaCardHeight = Math.max(billedContentHeight, detailContentHeight, 108)

  // Draw Primary Card (Billed To)
  page.drawRectangle({
    x: primaryCardX,
    y: y - metaCardHeight,
    width: cardWidth,
    height: metaCardHeight,
    color: PALETTE.surface,
    borderColor: PALETTE.border,
    borderWidth: 0.9,
  })

  const primaryCardAnchorX = isRtl ? primaryCardX + cardWidth - cardPadX : primaryCardX + cardPadX
  drawBidiText(page, t('common.pdf.billedTo'), {
    x: primaryCardAnchorX,
    y: y - 16,
    font: fonts.semibold,
    size: 8,
    color: PALETTE.coral,
    align: primaryAlign,
    baseDirection: baseDir,
  })

  let rowY = y - 32
  for (const r of billedToRows) {
    drawBidiText(page, r.text, {
      x: primaryCardAnchorX,
      y: rowY,
      font: r.font,
      size: r.size,
      color: r.color,
      align: primaryAlign,
      baseDirection: r.dir,
    })
    rowY -= r.gapAfter
  }

  if (payload.taxExempt) {
    const exemptText = t('common.pdf.taxExempt')
    const exemptW = measureBidiTextWidth(exemptText, fonts.semibold, 7.5, baseDir) + 12
    const exemptX = isRtl ? primaryCardAnchorX - exemptW : primaryCardAnchorX
    page.drawRectangle({
      x: exemptX,
      y: rowY - 4,
      width: exemptW,
      height: 15,
      color: PALETTE.violetSoft,
      borderColor: PALETTE.violetBorder,
      borderWidth: 0.7,
    })
    drawBidiText(page, exemptText, {
      x: exemptX + exemptW / 2,
      y: rowY,
      font: fonts.semibold,
      size: 7.5,
      color: PALETTE.violet,
      align: 'center',
      baseDirection: baseDir,
    })
  }

  // Draw Secondary Card (Invoice Details)
  page.drawRectangle({
    x: secondaryCardX,
    y: y - metaCardHeight,
    width: cardWidth,
    height: metaCardHeight,
    color: PALETTE.surface,
    borderColor: PALETTE.border,
    borderWidth: 0.9,
  })

  const detailLabelX = isRtl ? secondaryCardX + cardWidth - cardPadX : secondaryCardX + cardPadX
  const detailValueX = isRtl ? secondaryCardX + cardPadX : secondaryCardX + cardWidth - cardPadX

  drawBidiText(page, t('common.pdf.invoiceDetails'), {
    x: detailLabelX,
    y: y - 16,
    font: fonts.semibold,
    size: 8,
    color: PALETTE.coral,
    align: primaryAlign,
    baseDirection: baseDir,
  })

  let detailY = y - 32
  for (const row of detailRows) {
    if (row.highlight) {
      page.drawLine({
        start: { x: secondaryCardX + cardPadX, y: detailY + 10 },
        end: { x: secondaryCardX + cardWidth - cardPadX, y: detailY + 10 },
        thickness: 0.7,
        color: PALETTE.border,
      })
      detailY -= 3
    }

    drawBidiText(page, row.label, {
      x: detailLabelX,
      y: detailY,
      font: row.highlight ? fonts.semibold : fonts.regular,
      size: row.highlight ? 9 : 8.5,
      color: row.highlight ? PALETTE.ink : PALETTE.muted,
      align: primaryAlign,
      baseDirection: baseDir,
    })

    drawBidiText(page, row.value, {
      x: detailValueX,
      y: detailY,
      font: row.highlight ? fonts.bold : fonts.semibold,
      size: row.highlight ? 9.5 : 8.5,
      color: row.highlight
        ? payload.amountDue <= 0
          ? PALETTE.emerald
          : PALETTE.coral
        : PALETTE.ink,
      align: secondaryAlign,
      baseDirection: row.valueDir,
    })

    detailY -= 16
  }

  y -= metaCardHeight + 14

  // 4. Subscription Summary Card (with wrapped product chips)
  if (payload.subscriptionSummary) {
    const sub = payload.subscriptionSummary
    const intervalLabel = translateInterval(locale, sub.billingIntervalCode)
    const periodText = formatDateRange(sub.periodStart, sub.periodEnd, locale) ?? '—'
    const subPadX = 14
    const subInnerWidth = contentWidth - subPadX * 2 - 4

    const planHeadline = `${sub.planName} (v${sub.planVersionNumber})  ·  ${intervalLabel}`
    const periodLine = `${t('common.pdf.billingPeriod')}: ${periodText}`
    const planLines = wrapBidiText(planHeadline, fonts.bold, 9.5, subInnerWidth, baseDir)
    const periodLines = wrapBidiText(periodLine, fonts.regular, 8.5, subInnerWidth, baseDir)

    // Pre-layout product chips onto wrapped rows
    const chipGapX = 6
    const chipGapY = 5
    const chipHeight = 16
    const chipRows: Array<Array<{ text: string; width: number }>> = []
    if (sub.includedProducts.length > 0) {
      const labelPrefix = `${t('common.pdf.includedProducts')}:`
      const prefixW = measureBidiTextWidth(labelPrefix, fonts.semibold, 8, baseDir) + 8
      let currentRow: Array<{ text: string; width: number }> = []
      let currentRowWidth = prefixW

      for (const prodName of sub.includedProducts) {
        const cleanProd = sanitizePdfText(prodName)
        const chipW = measureBidiTextWidth(cleanProd, fonts.semibold, 7.5, baseDir) + 14
        if (currentRow.length > 0 && currentRowWidth + chipGapX + chipW > subInnerWidth) {
          chipRows.push(currentRow)
          currentRow = [{ text: cleanProd, width: chipW }]
          currentRowWidth = chipW
        } else {
          currentRow.push({ text: cleanProd, width: chipW })
          currentRowWidth += (currentRow.length > 1 ? chipGapX : 0) + chipW
        }
      }
      if (currentRow.length > 0) chipRows.push(currentRow)
    }

    const subBoxHeight =
      22 +
      planLines.length * 13 +
      periodLines.length * 12 +
      (chipRows.length > 0 ? 8 + chipRows.length * (chipHeight + chipGapY) : 4)

    page.drawRectangle({
      x: margin,
      y: y - subBoxHeight,
      width: contentWidth,
      height: subBoxHeight,
      color: PALETTE.violetSoft,
      borderColor: PALETTE.violetBorder,
      borderWidth: 0.9,
    })

    // Start-edge violet accent bar
    page.drawRectangle({
      x: isRtl ? pageWidth - margin - 3.5 : margin,
      y: y - subBoxHeight,
      width: 3.5,
      height: subBoxHeight,
      color: PALETTE.violet,
    })

    const subTextX = isRtl ? pageWidth - margin - subPadX : margin + subPadX
    drawBidiText(page, t('common.pdf.subscriptionTitle'), {
      x: subTextX,
      y: y - 14,
      font: fonts.semibold,
      size: 7.8,
      color: PALETTE.violet,
      align: primaryAlign,
      baseDirection: baseDir,
    })

    let subY = y - 28
    for (const pl of planLines) {
      drawBidiText(page, pl, {
        x: subTextX,
        y: subY,
        font: fonts.bold,
        size: 9.5,
        color: PALETTE.ink,
        align: primaryAlign,
        baseDirection: baseDir,
      })
      subY -= 13
    }
    for (const pd of periodLines) {
      drawBidiText(page, pd, {
        x: subTextX,
        y: subY,
        font: fonts.regular,
        size: 8.5,
        color: PALETTE.muted,
        align: primaryAlign,
        baseDirection: baseDir,
      })
      subY -= 12
    }

    if (chipRows.length > 0) {
      subY -= 3
      const prefixText = `${t('common.pdf.includedProducts')}:`
      const prefixW = measureBidiTextWidth(prefixText, fonts.semibold, 8, baseDir)
      drawBidiText(page, prefixText, {
        x: subTextX,
        y: subY - 3,
        font: fonts.semibold,
        size: 8,
        color: PALETTE.muted,
        align: primaryAlign,
        baseDirection: baseDir,
      })

      chipRows.forEach((rowChips, rowIdx) => {
        let chipCursorX = isRtl
          ? rowIdx === 0
            ? subTextX - prefixW - 8
            : subTextX
          : rowIdx === 0
            ? subTextX + prefixW + 8
            : subTextX

        for (const chip of rowChips) {
          const boxX = isRtl ? chipCursorX - chip.width : chipCursorX
          page.drawRectangle({
            x: boxX,
            y: subY - 7,
            width: chip.width,
            height: chipHeight,
            color: PALETTE.white,
            borderColor: PALETTE.violetBorder,
            borderWidth: 0.7,
          })
          drawBidiText(page, chip.text, {
            x: boxX + chip.width / 2,
            y: subY - 2,
            font: fonts.semibold,
            size: 7.5,
            color: PALETTE.violet,
            align: 'center',
            baseDirection: baseDir,
          })
          chipCursorX = isRtl ? boxX - chipGapX : boxX + chip.width + chipGapX
        }
        subY -= chipHeight + chipGapY
      })
    }

    y -= subBoxHeight + 16
  }

  // 5. Detailed Itemized Line-Items Table
  const hasLineDiscounts = payload.lines.some((l) => (l.discountAmount ?? 0) > 0)
  const idxColW = 24
  const qtyColW = 40
  const unitColW = 82
  const discColW = hasLineDiscounts ? 68 : 0
  const totalColW = 88
  const descColW = contentWidth - idxColW - qtyColW - unitColW - discColW - totalColW

  // Column anchors (mirrored in RTL vs LTR)
  const colPositions = (() => {
    if (isRtl) {
      const totalEdge = margin + 8
      const discEdge = totalEdge + totalColW
      const unitEdge = discEdge + discColW
      const qtyEdge = unitEdge + unitColW
      const idxEdge = pageWidth - margin - 8
      const descEdge = idxEdge - idxColW
      return {
        idxX: idxEdge,
        descX: descEdge,
        qtyX: qtyEdge,
        unitX: unitEdge,
        discX: discEdge,
        totalX: totalEdge,
      }
    }
    const idxEdge = margin + 8
    const descEdge = idxEdge + idxColW
    const qtyEdge = descEdge + descColW + qtyColW - 8
    const unitEdge = qtyEdge + unitColW
    const discEdge = unitEdge + discColW
    const totalEdge = pageWidth - margin - 8
    return {
      idxX: idxEdge,
      descX: descEdge,
      qtyX: qtyEdge,
      unitX: unitEdge,
      discX: discEdge,
      totalX: totalEdge,
    }
  })()

  const drawTableHeader = (targetPage: PDFPage, headerTopY: number) => {
    const headerH = 24
    targetPage.drawRectangle({
      x: margin,
      y: headerTopY - headerH,
      width: contentWidth,
      height: headerH,
      color: PALETTE.obsidian,
    })

    const textY = headerTopY - 15.5
    drawBidiText(targetPage, t('common.pdf.colIndex'), {
      x: colPositions.idxX,
      y: textY,
      font: fonts.semibold,
      size: 8.5,
      color: PALETTE.headerMuted,
      align: primaryAlign,
      baseDirection: 'ltr',
    })
    drawBidiText(targetPage, t('common.pdf.colDescription'), {
      x: colPositions.descX,
      y: textY,
      font: fonts.semibold,
      size: 8.5,
      color: PALETTE.white,
      align: primaryAlign,
      baseDirection: baseDir,
    })
    drawBidiText(targetPage, t('common.pdf.colQty'), {
      x: colPositions.qtyX,
      y: textY,
      font: fonts.semibold,
      size: 8.5,
      color: PALETTE.headerMuted,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
    drawBidiText(targetPage, t('common.pdf.colUnit'), {
      x: colPositions.unitX,
      y: textY,
      font: fonts.semibold,
      size: 8.5,
      color: PALETTE.headerMuted,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
    if (hasLineDiscounts) {
      drawBidiText(targetPage, t('common.pdf.colDiscount'), {
        x: colPositions.discX,
        y: textY,
        font: fonts.semibold,
        size: 8.5,
        color: PALETTE.headerMuted,
        align: secondaryAlign,
        baseDirection: baseDir,
      })
    }
    drawBidiText(targetPage, t('common.pdf.colTotal'), {
      x: colPositions.totalX,
      y: textY,
      font: fonts.semibold,
      size: 8.5,
      color: PALETTE.white,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
  }

  drawTableHeader(page, y)
  y -= 24

  payload.lines.forEach((item, index) => {
    const resolvedDesc = resolveLocalizedLineDescription(item, locale)
    const descLines = wrapBidiText(resolvedDesc, fonts.semibold, 9, descColW - 10, baseDir)

    const typeKey =
      item.lineType && KNOWN_LINE_TYPES.has(item.lineType)
        ? (`common.pdf.lineTypes.${item.lineType}` as Parameters<typeof translate>[1])
        : null
    const typeLabel = typeKey ? t(typeKey) : item.lineType ?? null
    const linePeriod = formatDateRange(item.periodStart ?? null, item.periodEnd ?? null, locale)
    const subtitle = [typeLabel, linePeriod].filter(Boolean).join('  ·  ')
    const subtitleLines = subtitle
      ? wrapBidiText(subtitle, fonts.regular, 7.5, descColW - 10, baseDir)
      : []

    const textBlockHeight = descLines.length * 12.5 + subtitleLines.length * 10.5
    const rowHeight = Math.max(26, textBlockHeight + 12)

    if (y - rowHeight < footerReserve + 18) {
      page = doc.addPage([pageWidth, pageHeight])
      y = pageHeight - 48
      drawTableHeader(page, y)
      y -= 24
    }

    if (index % 2 === 1) {
      page.drawRectangle({
        x: margin,
        y: y - rowHeight,
        width: contentWidth,
        height: rowHeight,
        color: PALETTE.zebra,
      })
    }

    const rowFirstLineY = y - 14.5

    drawBidiText(page, String(index + 1), {
      x: colPositions.idxX,
      y: rowFirstLineY,
      font: fonts.regular,
      size: 8.5,
      color: PALETTE.muted,
      align: primaryAlign,
      baseDirection: 'ltr',
    })

    let lineTextY = rowFirstLineY
    for (const dl of descLines) {
      drawBidiText(page, dl, {
        x: colPositions.descX,
        y: lineTextY,
        font: fonts.semibold,
        size: 9,
        color: PALETTE.ink,
        align: primaryAlign,
        baseDirection: baseDir,
      })
      lineTextY -= 12.5
    }
    for (const sl of subtitleLines) {
      drawBidiText(page, sl, {
        x: colPositions.descX,
        y: lineTextY,
        font: fonts.regular,
        size: 7.5,
        color: PALETTE.muted,
        align: primaryAlign,
        baseDirection: baseDir,
      })
      lineTextY -= 10.5
    }

    drawBidiText(page, formatNumber(item.quantity, locale), {
      x: colPositions.qtyX,
      y: rowFirstLineY,
      font: fonts.regular,
      size: 9,
      color: PALETTE.ink,
      align: secondaryAlign,
      baseDirection: 'ltr',
    })

    const unitMoney = formatPdfCurrency(item.unitAmount, payload.currencyCode, locale)
    drawBidiText(page, unitMoney.text, {
      x: colPositions.unitX,
      y: rowFirstLineY,
      font: fonts.regular,
      size: 9,
      color: PALETTE.ink,
      align: secondaryAlign,
      baseDirection: unitMoney.baseDirection,
    })

    if (hasLineDiscounts) {
      const discVal = item.discountAmount ?? 0
      const discMoney = formatPdfDiscount(discVal, payload.currencyCode, locale)
      drawBidiText(page, discVal > 0 ? discMoney.text : '—', {
        x: colPositions.discX,
        y: rowFirstLineY,
        font: fonts.regular,
        size: 8.5,
        color: discVal > 0 ? PALETTE.muted : PALETTE.subtle,
        align: secondaryAlign,
        baseDirection: discVal > 0 ? discMoney.baseDirection : 'ltr',
      })
    }

    const totalMoney = formatPdfCurrency(item.lineTotal, payload.currencyCode, locale)
    drawBidiText(page, totalMoney.text, {
      x: colPositions.totalX,
      y: rowFirstLineY,
      font: fonts.semibold,
      size: 9,
      color: item.lineTotal < 0 ? PALETTE.emerald : PALETTE.ink,
      align: secondaryAlign,
      baseDirection: totalMoney.baseDirection,
    })

    page.drawLine({
      start: { x: margin, y: y - rowHeight },
      end: { x: pageWidth - margin, y: y - rowHeight },
      thickness: 0.6,
      color: PALETTE.border,
    })

    y -= rowHeight
  })

  y -= 18

  // 6. Bottom Two-Column Summary Section (Payments/Credit Notes/Terms + Financial Totals Card)
  const allocations = payload.allocations ?? []
  const creditNotes = payload.creditNotes ?? []
  const taxItems = payload.taxes ?? []

  const totalsW = 228
  const leftNotesW = contentWidth - totalsW - 16
  const totalsX = isRtl ? margin : pageWidth - margin - totalsW
  const notesX = isRtl ? pageWidth - margin - leftNotesW : margin

  const dueDays = payload.issuer?.defaultDueDays
  const termsRaw =
    typeof dueDays === 'number' && dueDays > 0
      ? t('common.pdf.paymentTermsDueDays', { days: dueDays, email: issuerEmail })
      : t('common.pdf.paymentTermsDefault', { email: issuerEmail })
  const termsLines = wrapBidiText(termsRaw, fonts.regular, 8, leftNotesW - 20, baseDir)

  const allocationsH = allocations.length > 0 ? 24 + allocations.length * 15 + 10 : 0
  const creditNotesH = creditNotes.length > 0 ? 24 + creditNotes.length * 15 + 10 : 0
  const termsH = 26 + termsLines.length * 11 + 14
  const notesBlockTotalH =
    allocationsH +
    (allocationsH > 0 ? 10 : 0) +
    creditNotesH +
    (creditNotesH > 0 ? 10 : 0) +
    termsH

  const taxRowsCount = taxItems.length > 0 ? taxItems.length : 1
  // Subtotal, Discounts, Taxes..., Total, Amount Paid + Bottom Banner
  const totalsCardH = 14 + (3 + taxRowsCount) * 18 + 8 + 30 + 6

  const bottomSectionH = Math.max(notesBlockTotalH, totalsCardH)
  if (y - bottomSectionH < footerReserve + 10) {
    page = doc.addPage([pageWidth, pageHeight])
    y = pageHeight - 48
  }

  // Render Primary Column: Allocations, Credit Notes, Payment Terms
  let notesCursorY = y
  const notesAnchorX = isRtl ? notesX + leftNotesW - 10 : notesX + 10
  const notesValueX = isRtl ? notesX + 10 : notesX + leftNotesW - 10

  if (allocations.length > 0) {
    page.drawRectangle({
      x: notesX,
      y: notesCursorY - allocationsH,
      width: leftNotesW,
      height: allocationsH,
      color: PALETTE.surface,
      borderColor: PALETTE.border,
      borderWidth: 0.8,
    })
    drawBidiText(page, t('common.pdf.paymentsApplied'), {
      x: notesAnchorX,
      y: notesCursorY - 14,
      font: fonts.semibold,
      size: 8,
      color: PALETTE.emeraldDark,
      align: primaryAlign,
      baseDirection: baseDir,
    })
    let ay = notesCursorY - 30
    for (const alloc of allocations) {
      const label = `${alloc.paymentNumber} · ${formatDate(alloc.allocatedAt, locale)}`
      drawBidiText(page, label, {
        x: notesAnchorX,
        y: ay,
        font: fonts.regular,
        size: 8,
        color: PALETTE.muted,
        align: primaryAlign,
        baseDirection: baseDir,
      })
      const money = formatPdfCurrency(alloc.amount, payload.currencyCode, locale)
      drawBidiText(page, money.text, {
        x: notesValueX,
        y: ay,
        font: fonts.semibold,
        size: 8,
        color: PALETTE.emerald,
        align: secondaryAlign,
        baseDirection: money.baseDirection,
      })
      ay -= 15
    }
    notesCursorY -= allocationsH + 10
  }

  if (creditNotes.length > 0) {
    page.drawRectangle({
      x: notesX,
      y: notesCursorY - creditNotesH,
      width: leftNotesW,
      height: creditNotesH,
      color: PALETTE.surface,
      borderColor: PALETTE.border,
      borderWidth: 0.8,
    })
    drawBidiText(page, t('common.pdf.creditNotesApplied'), {
      x: notesAnchorX,
      y: notesCursorY - 14,
      font: fonts.semibold,
      size: 8,
      color: PALETTE.violet,
      align: primaryAlign,
      baseDirection: baseDir,
    })
    let cy = notesCursorY - 30
    for (const cn of creditNotes) {
      const label = cn.creditNoteNumber
      drawBidiText(page, label, {
        x: notesAnchorX,
        y: cy,
        font: fonts.regular,
        size: 8,
        color: PALETTE.muted,
        align: primaryAlign,
        baseDirection: 'ltr',
      })
      const money = formatPdfCurrency(-Math.abs(cn.totalAmount), payload.currencyCode, locale)
      drawBidiText(page, money.text, {
        x: notesValueX,
        y: cy,
        font: fonts.semibold,
        size: 8,
        color: PALETTE.violet,
        align: secondaryAlign,
        baseDirection: money.baseDirection,
      })
      cy -= 15
    }
    notesCursorY -= creditNotesH + 10
  }

  page.drawRectangle({
    x: notesX,
    y: notesCursorY - termsH,
    width: leftNotesW,
    height: termsH,
    color: PALETTE.surface,
    borderColor: PALETTE.border,
    borderWidth: 0.8,
  })
  drawBidiText(page, t('common.pdf.paymentTermsTitle'), {
    x: notesAnchorX,
    y: notesCursorY - 14,
    font: fonts.semibold,
    size: 8,
    color: PALETTE.ink,
    align: primaryAlign,
    baseDirection: baseDir,
  })
  let ty = notesCursorY - 28
  for (const tl of termsLines) {
    drawBidiText(page, tl, {
      x: notesAnchorX,
      y: ty,
      font: fonts.regular,
      size: 8,
      color: PALETTE.muted,
      align: primaryAlign,
      baseDirection: baseDir,
    })
    ty -= 11
  }
  drawBidiText(page, t('common.pdf.computerGenerated'), {
    x: notesAnchorX,
    y: ty - 3,
    font: fonts.regular,
    size: 7.3,
    color: PALETTE.subtle,
    align: primaryAlign,
    baseDirection: baseDir,
  })

  // Render Secondary Column: Financial Totals Card
  page.drawRectangle({
    x: totalsX,
    y: y - totalsCardH,
    width: totalsW,
    height: totalsCardH,
    color: PALETTE.white,
    borderColor: PALETTE.border,
    borderWidth: 1,
  })

  const tLabelX = isRtl ? totalsX + totalsW - 12 : totalsX + 12
  const tValueX = isRtl ? totalsX + 12 : totalsX + totalsW - 12

  const summaryRows: Array<{
    label: string
    value: string
    valueDir: 'ltr' | 'rtl'
    bold?: boolean
    valueColor?: ReturnType<typeof rgb>
    dividerAbove?: boolean
  }> = [
    {
      label: t('common.pdf.subtotal'),
      ...(() => {
        const m = formatPdfCurrency(payload.subtotalAmount, payload.currencyCode, locale)
        return { value: m.text, valueDir: m.baseDirection }
      })(),
    },
    {
      label: t('common.pdf.discounts'),
      ...(() => {
        const m = formatPdfDiscount(payload.discountAmount, payload.currencyCode, locale)
        return {
          value: m.text,
          valueDir: m.baseDirection,
          valueColor: payload.discountAmount > 0 ? PALETTE.emerald : PALETTE.muted,
        }
      })(),
    },
  ]

  if (taxItems.length > 0) {
    for (const tax of taxItems) {
      const m = formatPdfCurrency(tax.taxAmount, payload.currencyCode, locale)
      summaryRows.push({
        label: `${sanitizePdfText(tax.taxName)} (${formatNumber(tax.ratePercent, locale)}%)`,
        value: m.text,
        valueDir: m.baseDirection,
      })
    }
  } else {
    const m = formatPdfCurrency(payload.taxAmount, payload.currencyCode, locale)
    summaryRows.push({
      label: t('common.pdf.taxes'),
      value: m.text,
      valueDir: m.baseDirection,
    })
  }

  summaryRows.push({
    label: t('common.pdf.total'),
    ...(() => {
      const m = formatPdfCurrency(payload.totalAmount, payload.currencyCode, locale)
      return { value: m.text, valueDir: m.baseDirection }
    })(),
    bold: true,
    dividerAbove: true,
  })

  summaryRows.push({
    label: t('common.pdf.paid'),
    ...(() => {
      const m = formatPdfCurrency(payload.amountPaid, payload.currencyCode, locale)
      return {
        value: m.text,
        valueDir: m.baseDirection,
        valueColor: payload.amountPaid > 0 ? PALETTE.emerald : PALETTE.muted,
      }
    })(),
  })

  let totY = y - 16
  for (const sRow of summaryRows) {
    if (sRow.dividerAbove) {
      page.drawLine({
        start: { x: totalsX + 10, y: totY + 10 },
        end: { x: totalsX + totalsW - 10, y: totY + 10 },
        thickness: 0.7,
        color: PALETTE.border,
      })
      totY -= 2
    }

    drawBidiText(page, sRow.label, {
      x: tLabelX,
      y: totY,
      font: sRow.bold ? fonts.bold : fonts.regular,
      size: sRow.bold ? 9.5 : 8.5,
      color: sRow.bold ? PALETTE.ink : PALETTE.muted,
      align: primaryAlign,
      baseDirection: baseDir,
    })

    drawBidiText(page, sRow.value, {
      x: tValueX,
      y: totY,
      font: sRow.bold ? fonts.bold : fonts.semibold,
      size: sRow.bold ? 9.5 : 8.5,
      color: sRow.valueColor ?? PALETTE.ink,
      align: secondaryAlign,
      baseDirection: sRow.valueDir,
    })

    totY -= 18
  }

  // Prominent Balance Due / Paid in Full Banner inside Totals Card
  const dueBannerH = 30
  const dueBannerY = y - totalsCardH
  const isSettled = payload.amountDue <= 0.0001 && normalizedStatus === 'paid'
  page.drawRectangle({
    x: totalsX,
    y: dueBannerY,
    width: totalsW,
    height: dueBannerH,
    color: isSettled ? PALETTE.emerald : PALETTE.obsidian,
  })

  const balanceLabel = isSettled ? t('common.pdf.paidInFull') : t('common.pdf.amountDue')
  const balanceMoney = formatPdfCurrency(payload.amountDue, payload.currencyCode, locale)

  drawBidiText(page, balanceLabel, {
    x: tLabelX,
    y: dueBannerY + 10.5,
    font: fonts.bold,
    size: 9.5,
    color: PALETTE.white,
    align: primaryAlign,
    baseDirection: baseDir,
  })
  drawBidiText(page, balanceMoney.text, {
    x: tValueX,
    y: dueBannerY + 10,
    font: fonts.bold,
    size: 10.5,
    color: isSettled ? PALETTE.white : PALETTE.coral,
    align: secondaryAlign,
    baseDirection: balanceMoney.baseDirection,
  })

  // 7. Stamp Multi-Page Footer Across All Pages
  const pages = doc.getPages()
  const totalPages = pages.length
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: margin, y: 38 },
      end: { x: pageWidth - margin, y: 38 },
      thickness: 0.6,
      color: PALETTE.border,
    })
    drawBidiText(p, `${issuerName}  ·  ${payload.invoiceNumber}`, {
      x: primaryX,
      y: 22,
      font: fonts.regular,
      size: 8,
      color: PALETTE.muted,
      align: primaryAlign,
      baseDirection: baseDir,
    })
    drawBidiText(p, t('common.pdf.pageOf', { page: idx + 1, total: totalPages }), {
      x: secondaryX,
      y: 22,
      font: fonts.regular,
      size: 8,
      color: PALETTE.muted,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
  })

  return doc.save()
}
