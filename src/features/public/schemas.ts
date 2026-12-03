import { z } from 'zod'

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

export const workspaceRegistrationSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(2, 'Company name must be at least 2 characters.')
    .max(160, 'Company name cannot exceed 160 characters.'),
  firstName: z
    .string()
    .trim()
    .min(2, 'First name must be at least 2 characters.')
    .max(100, 'First name cannot exceed 100 characters.'),
  lastName: z
    .string()
    .trim()
    .min(2, 'Last name must be at least 2 characters.')
    .max(100, 'Last name cannot exceed 100 characters.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid business email address.')
    .max(254, 'Email address is too long.'),
  phone: z
    .string()
    .trim()
    .min(6, 'Please enter a valid contact phone number.')
    .max(30, 'Phone number cannot exceed 30 characters.'),
  countryId: z.string().uuid('Please select a valid country.'),
  activityIds: z
    .array(z.string().uuid('Invalid business activity selection.'))
    .min(1, 'Select at least one business activity.')
    .max(20, 'Select at most 20 business activities.'),
  productIds: z
    .array(z.string().uuid('Invalid product selection.'))
    .min(1, 'Select at least one BlueWave product.')
    .max(20, 'Select at most 20 products.'),
  desiredPlanId: z
    .union([z.string().uuid('Please select a valid plan.'), z.literal('')])
    .optional()
    .nullable(),
  employeeCountRange: z
    .union([
      z.enum(EMPLOYEE_COUNT_RANGES, { error: 'Please select a valid organization size.' }),
      z.literal(''),
    ])
    .optional()
    .nullable(),
  additionalNotes: z
    .string()
    .trim()
    .max(2000, 'Additional notes cannot exceed 2,000 characters.')
    .optional()
    .nullable(),
  honeypot: z.string().max(200).optional(),
  formStartedAt: z.number().int().positive().optional(),
  formRenderedAt: z.number().finite().optional(),
})

export type WorkspaceRegistrationInput = z.infer<typeof workspaceRegistrationSchema>

export const publicInquirySchema = z.object({
  inquiryType: z.enum(INQUIRY_TYPES, {
    error: 'Please select a valid inquiry category.',
  }),
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(120, 'Full name cannot exceed 120 characters.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(254, 'Email address is too long.'),
  phone: z
    .string()
    .trim()
    .max(40, 'Phone number cannot exceed 40 characters.')
    .optional()
    .nullable(),
  companyName: z
    .string()
    .trim()
    .max(160, 'Company name cannot exceed 160 characters.')
    .optional()
    .nullable(),
  subject: z
    .string()
    .trim()
    .min(3, 'Subject must be at least 3 characters.')
    .max(200, 'Subject cannot exceed 200 characters.'),
  message: z
    .string()
    .trim()
    .min(10, 'Message must be at least 10 characters.')
    .max(4000, 'Message cannot exceed 4,000 characters.'),
  honeypot: z.string().max(200).optional(),
  formStartedAt: z.number().int().positive().optional(),
  formRenderedAt: z.number().finite().optional(),
})

export type PublicInquiryInput = z.infer<typeof publicInquirySchema>
