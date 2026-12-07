import bidiFactory from 'bidi-js'
import { type PDFFont, type PDFPage, rgb } from 'pdf-lib'

const createBidi =
  typeof bidiFactory === 'function'
    ? bidiFactory
    : (bidiFactory as unknown as { default: typeof bidiFactory }).default
const bidi = createBidi()

export const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/
const BIDI_CONTROL_CHARS_RE = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF]/g
const NBSP_CHARS_RE = /[\u00A0\u202F]/g

export interface PdfTextRun {
  kind: 'ltr' | 'rtl-ar' | 'rtl-punct'
  text: string
}

export interface DrawBidiTextOptions {
  x: number
  y: number
  font: PDFFont
  size: number
  color?: ReturnType<typeof rgb>
  align?: 'left' | 'right' | 'center'
  baseDirection?: 'ltr' | 'rtl'
}

/**
 * Normalizes whitespace and strips invisible Unicode BiDi marks (such as U+200F from Intl)
 * that lack glyphs in embedded PDF fonts and otherwise render as tofu boxes.
 */
export function sanitizePdfText(text: string): string {
  if (!text) return ''
  return text
    .replace(/\r?\n/g, ' ')
    .replace(BIDI_CONTROL_CHARS_RE, '')
    .replace(NBSP_CHARS_RE, ' ')
}

/**
 * Applies Unicode UAX #9 BiDi reordering and segments mixed Arabic/Latin/numeric
 * text into visual left-to-right runs tailored for `@pdf-lib/fontkit`.
 *
 * `@pdf-lib/fontkit` shapes Arabic natively via OpenType GSUB tables and reverses
 * the entire string whenever any Arabic character is present. Splitting into pure
 * directional runs keeps LTR tokens (brands, codes, emails, Western digits) forward
 * while allowing fontkit to shape Arabic runs cleanly with zero `.notdef` glyphs.
 */
export function splitPdfBidiRuns(
  text: string,
  baseDirection: 'ltr' | 'rtl' = 'ltr',
): PdfTextRun[] {
  const clean = sanitizePdfText(text)
  if (!clean) return []

  const hasArabic = ARABIC_SCRIPT_RE.test(clean)
  if (baseDirection === 'ltr' && !hasArabic) {
    return [{ kind: 'ltr', text: clean }]
  }

  const emb = bidi.getEmbeddingLevels(clean, baseDirection)
  const mirrored = bidi.getMirroredCharactersMap(clean, emb.levels)
  const reorderedIndices = bidi.getReorderedIndices(clean, emb)

  const grouped: Array<{ isRtl: boolean; level: number; chars: string[] }> = []
  for (const idx of reorderedIndices) {
    const level = emb.levels[idx] ?? 0
    const isRtl = (level & 1) === 1
    const ch = mirrored.get(idx) ?? clean[idx] ?? ''
    const prev = grouped[grouped.length - 1]
    if (prev && prev.isRtl === isRtl && prev.level === level) {
      prev.chars.push(ch)
    } else {
      grouped.push({ isRtl, level, chars: [ch] })
    }
  }

  return grouped.map((run): PdfTextRun => {
    if (!run.isRtl) {
      return { kind: 'ltr', text: run.chars.join('') }
    }
    const logical = [...run.chars].reverse().join('')
    if (ARABIC_SCRIPT_RE.test(logical)) {
      return { kind: 'rtl-ar', text: logical }
    }
    return { kind: 'rtl-punct', text: run.chars.join('') }
  })
}

/**
 * Measures the rendered width of a potentially mixed BiDi string across all visual runs.
 */
export function measureBidiTextWidth(
  text: string,
  font: PDFFont,
  size: number,
  baseDirection: 'ltr' | 'rtl' = 'ltr',
): number {
  const runs = splitPdfBidiRuns(text, baseDirection)
  let total = 0
  for (const run of runs) {
    total += font.widthOfTextAtSize(run.text, size)
  }
  return total
}

/**
 * Draws mixed BiDi text on a `pdf-lib` page with left, right, or center alignment
 * by rendering each visual run sequentially left-to-right.
 */
export function drawBidiText(
  page: PDFPage,
  text: string,
  options: DrawBidiTextOptions,
): number {
  const baseDirection = options.baseDirection ?? 'ltr'
  const align = options.align ?? 'left'
  const runs = splitPdfBidiRuns(text, baseDirection)
  if (runs.length === 0) return 0

  const runWidths = runs.map((run) => options.font.widthOfTextAtSize(run.text, options.size))
  const totalWidth = runWidths.reduce((sum, w) => sum + w, 0)

  let cursorX = options.x
  if (align === 'right') {
    cursorX = options.x - totalWidth
  } else if (align === 'center') {
    cursorX = options.x - totalWidth / 2
  }

  const color = options.color ?? rgb(0.043, 0.043, 0.043)
  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i]
    const w = runWidths[i] ?? 0
    if (!run) continue
    page.drawText(run.text, {
      x: cursorX,
      y: options.y,
      font: options.font,
      size: options.size,
      color,
    })
    cursorX += w
  }

  return totalWidth
}

function splitLongToken(
  token: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
  baseDirection: 'ltr' | 'rtl',
): string[] {
  const chunks: string[] = []
  let current = ''
  for (const ch of token) {
    const candidate = current + ch
    if (
      current.length > 0 &&
      measureBidiTextWidth(candidate, font, fontSize, baseDirection) > maxWidth
    ) {
      chunks.push(current)
      current = ch
    } else {
      current = candidate
    }
  }
  if (current) chunks.push(current)
  return chunks.length > 0 ? chunks : [token]
}

/**
 * Wraps text into lines fitting within `maxWidth`, falling back to character splitting
 * for unbroken tokens (long emails, codes, or URLs) so nothing overflows boxes.
 */
export function wrapBidiText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
  baseDirection: 'ltr' | 'rtl' = 'ltr',
): string[] {
  const clean = sanitizePdfText(text).trim()
  if (!clean) return ['']
  if (maxWidth <= 0) return [clean]

  const words = clean.split(/\s+/).filter(Boolean)
  if (words.length === 0) return ['']

  const lines: string[] = []
  let current = ''

  for (const word of words) {
    if (!current) {
      if (measureBidiTextWidth(word, font, fontSize, baseDirection) <= maxWidth) {
        current = word
      } else {
        const parts = splitLongToken(word, font, fontSize, maxWidth, baseDirection)
        for (let i = 0; i < parts.length - 1; i += 1) {
          const part = parts[i]
          if (part) lines.push(part)
        }
        current = parts[parts.length - 1] ?? ''
      }
      continue
    }

    const candidate = `${current} ${word}`
    if (measureBidiTextWidth(candidate, font, fontSize, baseDirection) <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      if (measureBidiTextWidth(word, font, fontSize, baseDirection) <= maxWidth) {
        current = word
      } else {
        const parts = splitLongToken(word, font, fontSize, maxWidth, baseDirection)
        for (let i = 0; i < parts.length - 1; i += 1) {
          const part = parts[i]
          if (part) lines.push(part)
        }
        current = parts[parts.length - 1] ?? ''
      }
    }
  }

  if (current) lines.push(current)
  return lines.length > 0 ? lines : ['']
}

/**
 * Returns BiDi-ordered visual text with sanitized control characters while keeping
 * embedded LTR tokens (invoice numbers, amounts, brand names) intact.
 */
export function shapePdfText(text: string, baseDirection: 'ltr' | 'rtl' = 'ltr'): string {
  const clean = sanitizePdfText(text)
  if (!clean) return ''
  const hasArabic = ARABIC_SCRIPT_RE.test(clean)
  if (!hasArabic && baseDirection === 'ltr') {
    return clean
  }

  const emb = bidi.getEmbeddingLevels(clean, baseDirection)
  const mirrored = bidi.getMirroredCharactersMap(clean, emb.levels)
  const reorderedIndices = bidi.getReorderedIndices(clean, emb)

  let output = ''
  for (const idx of reorderedIndices) {
    output += mirrored.get(idx) ?? clean[idx] ?? ''
  }
  return output
}
