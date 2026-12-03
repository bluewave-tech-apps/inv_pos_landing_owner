import type { enMessages } from './messages/en'

type DeepStringRecord<T> = T extends string
  ? string
  : { readonly [K in keyof T]: DeepStringRecord<T[K]> }

export type Messages = DeepStringRecord<typeof enMessages>

type DotPaths<T, Prefix extends string = ''> = T extends string
  ? Prefix
  : {
      [K in keyof T & string]: DotPaths<T[K], Prefix extends '' ? K : `${Prefix}.${K}`>
    }[keyof T & string]

export type TranslationKey = DotPaths<Messages>

export type TranslateParams = Record<string, string | number | boolean | null | undefined>
