import { enAdmin } from './admin'
import { enAuth } from './auth'
import { enCatalogLookups } from './catalog-lookups'
import { enCommon } from './common'
import { enPublic } from './public'

export const enMessages = {
  common: enCommon,
  public: enPublic,
  auth: enAuth,
  admin: enAdmin,
  catalog: enCatalogLookups,
} as const
