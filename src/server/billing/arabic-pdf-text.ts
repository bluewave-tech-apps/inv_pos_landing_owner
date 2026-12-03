import arabicReshaperPkg from 'arabic-persian-reshaper'
import bidiFactory from 'bidi-js'

const reshaperModule =
  'default' in arabicReshaperPkg && arabicReshaperPkg.default
    ? (arabicReshaperPkg.default as typeof arabicReshaperPkg)
    : arabicReshaperPkg
const { ArabicShaper } = reshaperModule

const createBidi =
  typeof bidiFactory === 'function'
    ? bidiFactory
    : (bidiFactory as unknown as { default: typeof bidiFactory }).default
const bidi = createBidi()

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

/**
 * Shapes contextual Arabic glyphs and applies Unicode BiDi visual reordering
 * so mixed RTL Arabic + LTR numbers/codes render accurately in `pdf-lib`.
 */
export function shapePdfText(text: string, baseDirection: 'ltr' | 'rtl' = 'ltr'): string {
  if (!text) return ''

  const normalized = text.replace(/\r?\n/g, ' ')
  const hasArabic = ARABIC_SCRIPT_RE.test(normalized)
  if (!hasArabic && baseDirection === 'ltr') {
    return normalized
  }

  const shaped = hasArabic ? ArabicShaper.convertArabic(normalized) : normalized
  const embeddingLevels = bidi.getEmbeddingLevels(shaped, baseDirection)
  const mirrored = bidi.getMirroredCharactersMap(shaped, embeddingLevels)
  const reorderedIndices = bidi.getReorderedIndices(shaped, embeddingLevels)

  let output = ''
  for (const idx of reorderedIndices) {
    output += mirrored.get(idx) ?? shaped[idx] ?? ''
  }
  return output
}
