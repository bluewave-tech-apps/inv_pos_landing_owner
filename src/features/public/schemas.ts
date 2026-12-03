import { z } from 'zod'
import { translate } from '@/i18n/translate'
import type { UiLocale } from '@/stores/ui-store'

export const EMPLOYEE_COUNT_RANGES = ['1-10', '11-50', '51-200', '201-500', '500+'] as const

export const INQUIRY_TYPES = [
  'general',
  'sales',
  'product',
  'pricing',
  'demo',
  'partnership',
  'technical',
  'custom_development',
] as const

export const PUBLIC_INQUIRY_TYPES = INQUIRY_TYPES

export type InquiryType = (typeof INQUIRY_TYPES)[number]

export const INQUIRY_TYPE_LABELS: Record<InquiryType, string> = {
  general: 'General Question',
  sales: 'Sales & Enterprise Licensing',
  product: 'Product Capabilities',
  pricing: 'Plans & Enterprise Pricing',
  demo: 'Live Product Demo',
  partnership: 'Channel & Carrier Partnership',
  technical: 'Technical & API Integration',
  custom_development: 'Custom Development & Rollout',
}

export const PUBLIC_INQUIRY_TYPE_LABELS = INQUIRY_TYPE_LABELS

export function createWorkspaceRegistrationSchema(locale: UiLocale = 'en') {
  return z.object({
    companyName: z
      .string()
      .trim()
      .min(2, translate(locale, 'public.validation.companyMin'))
      .max(160, translate(locale, 'public.validation.companyMax')),
    firstName: z
      .string()
      .trim()
      .min(2, translate(locale, 'public.validation.firstNameMin'))
      .max(100, translate(locale, 'public.validation.firstNameMax')),
    lastName: z
      .string()
      .trim()
      .min(2, translate(locale, 'public.validation.lastNameMin'))
      .max(100, translate(locale, 'public.validation.lastNameMax')),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email(translate(locale, 'public.validation.businessEmailInvalid'))
      .max(254, translate(locale, 'public.validation.emailTooLong')),
    phone: z
      .string()
      .trim()
      .min(6, translate(locale, 'public.validation.phoneMin'))
      .max(30, translate(locale, 'public.validation.phoneMax')),
    countryId: z.string().uuid(translate(locale, 'public.validation.countryInvalid')),
    activityIds: z
      .array(z.string().uuid(translate(locale, 'public.validation.activityInvalid')))
      .min(1, translate(locale, 'public.validation.activityMin'))
      .max(20, translate(locale, 'public.validation.activityMax')),
    productIds: z
      .array(z.string().uuid(translate(locale, 'public.validation.productInvalid')))
      .min(1, translate(locale, 'public.validation.productMin'))
      .max(20, translate(locale, 'public.validation.productMax')),
    desiredPlanId: z
      .union([z.string().uuid(translate(locale, 'public.validation.planInvalid')), z.literal('')])
      .optional()
      .nullable(),
    employeeCountRange: z
      .union([
        z.enum(EMPLOYEE_COUNT_RANGES, {
          error: translate(locale, 'public.validation.employeeRangeInvalid'),
        }),
        z.literal(''),
      ])
      .optional()
      .nullable(),
    additionalNotes: z
      .string()
      .trim()
      .max(2000, translate(locale, 'public.validation.notesMax'))
      .optional()
      .nullable(),
    honeypot: z.string().max(200).optional(),
    formStartedAt: z.number().int().positive().optional(),
    formRenderedAt: z.number().finite().optional(),
  })
}

export const workspaceRegistrationSchema = createWorkspaceRegistrationSchema('en')

export type WorkspaceRegistrationInput = z.infer<typeof workspaceRegistrationSchema>

export function createPublicInquirySchema(locale: UiLocale = 'en') {
  return z.object({
    inquiryType: z.enum(INQUIRY_TYPES, {
      error: translate(locale, 'public.validation.inquiryTypeInvalid'),
    }),
    fullName: z
      .string()
      .trim()
      .min(2, translate(locale, 'public.validation.fullNameMin'))
      .max(120, translate(locale, 'public.validation.fullNameMax')),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email(translate(locale, 'public.validation.emailInvalid'))
      .max(254, translate(locale, 'public.validation.emailTooLong')),
    phone: z
      .string()
      .trim()
      .max(40, translate(locale, 'public.validation.phoneMax'))
      .optional()
      .nullable(),
    companyName: z
      .string()
      .trim()
      .max(160, translate(locale, 'public.validation.inquiryCompanyMax'))
      .optional()
      .nullable(),
    subject: z
      .string()
      .trim()
      .min(3, translate(locale, 'public.validation.subjectMin'))
      .max(200, translate(locale, 'public.validation.subjectMax')),
    message: z
      .string()
      .trim()
      .min(10, translate(locale, 'public.validation.messageMin'))
      .max(4000, translate(locale, 'public.validation.messageMax')),
    honeypot: z.string().max(200).optional(),
    formStartedAt: z.number().int().positive().optional(),
    formRenderedAt: z.number().finite().optional(),
  })
}

export const publicInquirySchema = createPublicInquirySchema('en')

export type PublicInquiryInput = z.infer<typeof publicInquirySchema>
