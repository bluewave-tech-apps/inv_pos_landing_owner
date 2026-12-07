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
import { formatCurrency, formatDate } from '@/lib/format'
import { shapePdfText } from './arabic-pdf-text'

export interface InvoicePdfPayload {
  invoiceNumber: string
  status: string
  currencyCode: string
  issuedAt: string | null
  dueAt: string | null
  companyName: string
  legalName: string
  billingEmail: string
  taxId: string | null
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
  lines: Array<{
    description: string
    quantity: number
    unitAmount: number
    lineTotal: number
  }>
}

let cachedCairoFontBytes: Uint8Array | null = null

async function loadCairoFontBytes(): Promise<Uint8Array> {
  if (cachedCairoFontBytes) return cachedCairoFontBytes

  const moduleDir = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    path.resolve(moduleDir, 'fonts/Cairo-Regular.ttf'),
    path.resolve(process.cwd(), 'src/server/billing/fonts/Cairo-Regular.ttf'),
  ]

  for (const candidate of candidates) {
    try {
      const bytes = await fs.readFile(candidate)
      cachedCairoFontBytes = new Uint8Array(bytes)
      return cachedCairoFontBytes
    } catch {
      // Try next candidate path
    }
  }

  throw new Error('Cairo-Regular.ttf font asset not found for PDF generation.')
}

function wrapTextByWords(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
  baseDirection: 'ltr' | 'rtl',
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ['']

  const lines: string[] = []
  let current = words[0] ?? ''
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`
    const shapedWidth = font.widthOfTextAtSize(shapePdfText(candidate, baseDirection), fontSize)
    if (shapedWidth <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = words[i] ?? ''
    }
  }
  if (current) lines.push(current)
  return lines
}

function drawAlignedText(
  page: PDFPage,
  text: string,
  options: {
    x: number
    y: number
    font: PDFFont
    size: number
    color?: ReturnType<typeof rgb>
    align: 'left' | 'right'
    baseDirection: 'ltr' | 'rtl'
  },
) {
  const visual = shapePdfText(text, options.baseDirection)
  const textWidth = options.font.widthOfTextAtSize(visual, options.size)
  const drawX = options.align === 'right' ? options.x - textWidth : options.x
  page.drawText(visual, {
    x: drawX,
    y: options.y,
    font: options.font,
    size: options.size,
    color: options.color ?? rgb(0.08, 0.11, 0.17),
  })
}

export async function generateInvoicePdfBytes(payload: InvoicePdfPayload): Promise<Uint8Array> {
  const locale: UiLocale = payload.locale ?? DEFAULT_LOCALE
  const isRtl = locale === 'ar'
  const baseDir: 'ltr' | 'rtl' = isRtl ? 'rtl' : 'ltr'
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) =>
    translate(locale, key, params)

  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fontBytes = await loadCairoFontBytes()
  const font = await doc.embedFont(fontBytes, { subset: true })

  let page = doc.addPage([595.28, 841.89])
  const { width, height } = page.getSize()
  const margin = 44
  const contentWidth = width - margin * 2
  const primaryAlign = isRtl ? 'right' : 'left'
  const primaryX = isRtl ? width - margin : margin
  const secondaryAlign = isRtl ? 'left' : 'right'
  const secondaryX = isRtl ? margin : width - margin

  const ink = rgb(0.06, 0.09, 0.16)
  const muted = rgb(0.39, 0.45, 0.55)
  const accent = rgb(0.145, 0.388, 0.922)
  const border = rgb(0.87, 0.9, 0.94)
  const surface = rgb(0.96, 0.97, 0.99)

  // Top accent strip
  page.drawRectangle({
    x: 0,
    y: height - 8,
    width,
    height: 8,
    color: accent,
  })

  let y = height - 48

  // Title & Invoice header
  drawAlignedText(page, t('common.pdf.title'), {
    x: primaryX,
    y,
    font,
    size: 15,
    color: accent,
    align: primaryAlign,
    baseDirection: baseDir,
  })

  drawAlignedText(page, payload.invoiceNumber, {
    x: secondaryX,
    y,
    font,
    size: 13,
    color: ink,
    align: secondaryAlign,
    baseDirection: 'ltr',
  })

  y -= 24

  const statusText = `${t('common.pdf.status')}: ${translateStatus(locale, payload.status)}`
  const issuedLabel = payload.issuedAt
    ? formatDate(payload.issuedAt, locale)
    : t('common.pdf.draft')
  const dueLabel = payload.dueAt ? formatDate(payload.dueAt, locale) : t('common.pdf.onReceipt')

  drawAlignedText(
    page,
    `${t('common.pdf.invoiceNumber')}: ${payload.invoiceNumber}   |   ${statusText}`,
    {
      x: primaryX,
      y,
      font,
      size: 10,
      color: ink,
      align: primaryAlign,
      baseDirection: baseDir,
    },
  )

  y -= 16

  drawAlignedText(
    page,
    `${t('common.pdf.issued')}: ${issuedLabel}   |   ${t('common.pdf.due')}: ${dueLabel}`,
    {
      x: primaryX,
      y,
      font,
      size: 9.5,
      color: muted,
      align: primaryAlign,
      baseDirection: baseDir,
    },
  )

  y -= 22

  // Billed To box
  page.drawRectangle({
    x: margin,
    y: y - 52,
    width: contentWidth,
    height: 58,
    color: surface,
    borderColor: border,
    borderWidth: 1,
  })

  drawAlignedText(
    page,
    `${t('common.pdf.billedTo')}: ${payload.legalName} (${payload.companyName})`,
    {
      x: isRtl ? width - margin - 12 : margin + 12,
      y: y - 14,
      font,
      size: 10,
      color: ink,
      align: primaryAlign,
      baseDirection: baseDir,
    },
  )

  const billingContactLine = `${t('common.pdf.billingEmail')}: ${payload.billingEmail}${
    payload.taxId ? `   |   ${t('common.pdf.taxId')}: ${payload.taxId}` : ''
  }`
  drawAlignedText(page, billingContactLine, {
    x: isRtl ? width - margin - 12 : margin + 12,
    y: y - 34,
    font,
    size: 9,
    color: muted,
    align: primaryAlign,
    baseDirection: baseDir,
  })

  y -= 76

  if (payload.subscriptionSummary) {
    const sub = payload.subscriptionSummary
    const intervalLabel = translateInterval(locale, sub.billingIntervalCode)
    const periodText =
      sub.periodStart && sub.periodEnd
        ? `${formatDate(sub.periodStart, locale)} - ${formatDate(sub.periodEnd, locale)}`
        : '—'
    const productsText = sub.includedProducts.length > 0 ? sub.includedProducts.join(', ') : null
    const subBoxHeight = productsText ? 56 : 40

    page.drawRectangle({
      x: margin,
      y: y - subBoxHeight + 8,
      width: contentWidth,
      height: subBoxHeight,
      color: surface,
      borderColor: border,
      borderWidth: 1,
    })

    drawAlignedText(
      page,
      `${t('common.pdf.subscriptionPlan')}: ${sub.planName} (v${sub.planVersionNumber}) · ${intervalLabel}   |   ${t('common.pdf.billingPeriod')}: ${periodText}`,
      {
        x: isRtl ? width - margin - 12 : margin + 12,
        y: y - 10,
        font,
        size: 9,
        color: ink,
        align: primaryAlign,
        baseDirection: baseDir,
      },
    )

    if (productsText) {
      drawAlignedText(page, `${t('common.pdf.includedProducts')}: ${productsText}`, {
        x: isRtl ? width - margin - 12 : margin + 12,
        y: y - 28,
        font,
        size: 8.5,
        color: muted,
        align: primaryAlign,
        baseDirection: baseDir,
      })
    }

    y -= subBoxHeight + 14
  }

  // Table column positions
  const colTotalX = isRtl ? margin + 8 : width - margin - 8
  const colUnitX = isRtl ? margin + 115 : width - margin - 115
  const colQtyX = isRtl ? margin + 195 : width - margin - 195
  const colDescX = isRtl ? width - margin - 8 : margin + 8
  const descMaxWidth = contentWidth - 220

  const drawTableHeader = (currentPage: PDFPage, headerY: number) => {
    currentPage.drawRectangle({
      x: margin,
      y: headerY - 8,
      width: contentWidth,
      height: 24,
      color: surface,
      borderColor: border,
      borderWidth: 1,
    })

    drawAlignedText(currentPage, t('common.pdf.colDescription'), {
      x: colDescX,
      y: headerY,
      font,
      size: 9.5,
      color: muted,
      align: primaryAlign,
      baseDirection: baseDir,
    })
    drawAlignedText(currentPage, t('common.pdf.colQty'), {
      x: colQtyX,
      y: headerY,
      font,
      size: 9.5,
      color: muted,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
    drawAlignedText(currentPage, t('common.pdf.colUnit'), {
      x: colUnitX,
      y: headerY,
      font,
      size: 9.5,
      color: muted,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
    drawAlignedText(currentPage, t('common.pdf.colTotal'), {
      x: colTotalX,
      y: headerY,
      font,
      size: 9.5,
      color: muted,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
  }

  drawTableHeader(page, y)
  y -= 26

  for (const item of payload.lines) {
    const descLines = wrapTextByWords(item.description, font, 9.5, descMaxWidth, baseDir)
    const rowHeight = Math.max(22, descLines.length * 14 + 8)

    if (y - rowHeight < 150) {
      page = doc.addPage([595.28, 841.89])
      y = page.getSize().height - 56
      drawTableHeader(page, y)
      y -= 26
    }

    descLines.forEach((lineText, idx) => {
      drawAlignedText(page, lineText, {
        x: colDescX,
        y: y - idx * 14,
        font,
        size: 9.5,
        color: ink,
        align: primaryAlign,
        baseDirection: baseDir,
      })
    })

    drawAlignedText(page, String(item.quantity), {
      x: colQtyX,
      y,
      font,
      size: 9.5,
      color: ink,
      align: secondaryAlign,
      baseDirection: 'ltr',
    })
    drawAlignedText(page, formatCurrency(item.unitAmount, payload.currencyCode, locale), {
      x: colUnitX,
      y,
      font,
      size: 9.5,
      color: ink,
      align: secondaryAlign,
      baseDirection: baseDir,
    })
    drawAlignedText(page, formatCurrency(item.lineTotal, payload.currencyCode, locale), {
      x: colTotalX,
      y,
      font,
      size: 9.5,
      color: ink,
      align: secondaryAlign,
      baseDirection: baseDir,
    })

    page.drawLine({
      start: { x: margin, y: y - rowHeight + 10 },
      end: { x: width - margin, y: y - rowHeight + 10 },
      thickness: 0.6,
      color: border,
    })

    y -= rowHeight
  }

  y -= 14

  if (y < 140) {
    page = doc.addPage([595.28, 841.89])
    y = page.getSize().height - 60
  }

  // Totals block
  const summaryRows: Array<{ label: string; value: string; bold?: boolean }> = [
    {
      label: t('common.pdf.subtotal'),
      value: formatCurrency(payload.subtotalAmount, payload.currencyCode, locale),
    },
    {
      label: t('common.pdf.discounts'),
      value: `-${formatCurrency(payload.discountAmount, payload.currencyCode, locale)}`,
    },
    {
      label: t('common.pdf.taxes'),
      value: formatCurrency(payload.taxAmount, payload.currencyCode, locale),
    },
    {
      label: t('common.pdf.total'),
      value: formatCurrency(payload.totalAmount, payload.currencyCode, locale),
      bold: true,
    },
    {
      label: t('common.pdf.paid'),
      value: formatCurrency(payload.amountPaid, payload.currencyCode, locale),
    },
    {
      label: t('common.pdf.amountDue'),
      value: formatCurrency(payload.amountDue, payload.currencyCode, locale),
      bold: true,
    },
  ]

  const labelAnchorX = isRtl ? width - margin : width - margin - 160
  const valueAnchorX = isRtl ? margin : width - margin
  const labelAlign = isRtl ? 'right' : 'left'
  const valueAlign = isRtl ? 'left' : 'right'

  for (const row of summaryRows) {
    drawAlignedText(page, row.label, {
      x: labelAnchorX,
      y,
      font,
      size: row.bold ? 10.5 : 9.5,
      color: row.bold ? ink : muted,
      align: labelAlign,
      baseDirection: baseDir,
    })
    drawAlignedText(page, row.value, {
      x: valueAnchorX,
      y,
      font,
      size: row.bold ? 10.5 : 9.5,
      color: row.bold ? accent : ink,
      align: valueAlign,
      baseDirection: baseDir,
    })
    y -= row.bold ? 20 : 16
  }

  return doc.save()
}
