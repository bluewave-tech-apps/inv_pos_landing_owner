declare module 'arabic-persian-reshaper' {
  interface ShaperImpl {
    convertArabic: (input: string) => string
  }

  interface ArabicPersianReshaperModule {
    ArabicShaper: ShaperImpl
    PersianShaper: ShaperImpl
  }

  export const ArabicShaper: ShaperImpl
  export const PersianShaper: ShaperImpl

  const arabicReshaper: ArabicPersianReshaperModule
  export default arabicReshaper
}

declare module 'bidi-js' {
  interface BidiInstance {
    getEmbeddingLevels: (
      text: string,
      direction?: 'ltr' | 'rtl' | 'auto',
    ) => {
      paragraphs: Array<{ level: number; start: number; end: number }>
      levels: Uint8Array
    }
    getReorderedIndices: (text: string, embeddingLevels: { levels: Uint8Array }) => number[]
    getMirroredCharactersMap: (
      text: string,
      embeddingLevels: Uint8Array,
      start?: number,
      end?: number,
    ) => Map<number, string>
  }

  export default function bidiFactory(): BidiInstance
}
