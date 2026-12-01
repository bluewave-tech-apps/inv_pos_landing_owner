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
  lines: Array<{
    description: string
    quantity: number
    unitAmount: number
    lineTotal: number
  }>
}

function escapePdfText(input: string): string {
  return input
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)')
    .replace(/[^\x20-\x7E]/g, ' ')
}

function fmtMoney(amount: number, currency: string): string {
  return `${currency} ${amount.toFixed(2)}`
}

export function generateInvoicePdfBytes(payload: InvoicePdfPayload): Uint8Array {
  const lines: string[] = [
    'BlueWave Tech SaaS Platform - Commercial Invoice',
    `Invoice Number: ${payload.invoiceNumber}   Status: ${payload.status.toUpperCase()}`,
    `Issued: ${payload.issuedAt ?? 'Draft'}   Due: ${payload.dueAt ?? 'On Receipt'}`,
    `Billed To: ${payload.legalName} (${payload.companyName})`,
    `Billing Email: ${payload.billingEmail}${payload.taxId ? `   Tax ID: ${payload.taxId}` : ''}`,
    '------------------------------------------------------------------------',
    'Description                                  Qty    Unit        Total',
    '------------------------------------------------------------------------',
  ]

  for (const item of payload.lines) {
    const desc = item.description.slice(0, 42).padEnd(43, ' ')
    const qty = String(item.quantity).padStart(5, ' ')
    const unit = fmtMoney(item.unitAmount, payload.currencyCode).padStart(11, ' ')
    const total = fmtMoney(item.lineTotal, payload.currencyCode).padStart(11, ' ')
    lines.push(`${desc}${qty}${unit}${total}`)
  }

  lines.push('------------------------------------------------------------------------')
  lines.push(`Subtotal:  ${fmtMoney(payload.subtotalAmount, payload.currencyCode)}`)
  lines.push(`Discounts: -${fmtMoney(payload.discountAmount, payload.currencyCode)}`)
  lines.push(`Taxes:     ${fmtMoney(payload.taxAmount, payload.currencyCode)}`)
  lines.push(`Total:     ${fmtMoney(payload.totalAmount, payload.currencyCode)}`)
  lines.push(`Paid:      ${fmtMoney(payload.amountPaid, payload.currencyCode)}`)
  lines.push(`Amount Due:${fmtMoney(payload.amountDue, payload.currencyCode)}`)

  const contentOps: string[] = ['BT', '/F1 10 Tf', '48 760 Td', '14 TL']
  for (let i = 0; i < lines.length; i += 1) {
    const text = escapePdfText(lines[i] ?? '')
    if (i === 0) {
      contentOps.push(`(${text}) Tj`)
    } else {
      contentOps.push(`T* (${text}) Tj`)
    }
  }
  contentOps.push('ET')

  const streamBody = contentOps.join('\n')
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
  ]

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'))
    pdf += obj
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8')
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return new TextEncoder().encode(pdf)
}
