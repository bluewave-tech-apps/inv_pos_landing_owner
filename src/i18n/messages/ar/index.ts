import type { Messages } from '@/i18n/types'
import { arAdmin } from './admin'
import { arAuth } from './auth'
import { arCatalogLookups } from './catalog-lookups'
import { arCommon } from './common'
import { arPublic } from './public'

export const arMessages: Messages = {
  common: arCommon,
  public: arPublic,
  auth: arAuth,
  admin: arAdmin,
  catalog: arCatalogLookups,
}
