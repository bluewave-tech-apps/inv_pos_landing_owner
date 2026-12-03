import type { Messages } from '@/i18n/types'
import type { UiLocale } from '@/stores/ui-store'
import { arMessages } from './ar'
import { enMessages } from './en'

export const MESSAGES_BY_LOCALE: Record<UiLocale, Messages> = {
  en: enMessages,
  ar: arMessages,
}

export { enMessages, arMessages }
