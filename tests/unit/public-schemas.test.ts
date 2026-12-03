import { describe, expect, it } from 'vitest'
import {
  EMPLOYEE_COUNT_RANGES,
  INQUIRY_TYPES,
  publicInquirySchema,
  workspaceRegistrationSchema,
} from '@/features/public/schemas'

describe('public registration & inquiry Zod schemas (T040)', () => {
  it('validates workspace registration with firstName/lastName, desiredPlanId, normalizes email, and accepts empty optional strings', () => {
    const parsed = workspaceRegistrationSchema.parse({
      companyName: '  BlueWave Logistics  ',
      firstName: '  Sarah  ',
      lastName: '  Connor  ',
      email: '  OPS@BlueWaveTest.COM ',
      phone: ' +1 555 234 5678 ',
      countryId: '550e8400-e29b-41d4-a716-446655440000',
      activityIds: ['550e8400-e29b-41d4-a716-446655440001'],
      productIds: ['550e8400-e29b-41d4-a716-446655440002'],
      desiredPlanId: '',
      employeeCountRange: EMPLOYEE_COUNT_RANGES[1],
      additionalNotes: '  Multi-branch rollout  ',
      honeypot: '',
      formStartedAt: 1_700_000_000_000,
    })

    expect(parsed.companyName).toBe('BlueWave Logistics')
    expect(parsed.firstName).toBe('Sarah')
    expect(parsed.lastName).toBe('Connor')
    expect(parsed.email).toBe('ops@bluwavetest.com'.replace('bluwavetest', 'bluewavetest'))
    expect(parsed.desiredPlanId).toBe('')
    expect(parsed.employeeCountRange).toBe('11-50')
  })

  it('rejects invalid registration fields including missing first/last name, long phone, non-UUID plan, and invalid employee count range', () => {
    const res = workspaceRegistrationSchema.safeParse({
      companyName: 'A',
      firstName: 'S',
      lastName: '',
      email: 'invalid-email',
      phone: '1234567890123456789012345678901',
      countryId: 'not-a-uuid',
      activityIds: [],
      productIds: [],
      desiredPlanId: 'not-a-uuid',
      employeeCountRange: '10000+',
    })

    expect(res.success).toBe(false)
    if (!res.success) {
      const fields = res.error.flatten().fieldErrors
      expect(fields.companyName).toBeDefined()
      expect(fields.firstName).toBeDefined()
      expect(fields.lastName).toBeDefined()
      expect(fields.email).toBeDefined()
      expect(fields.phone).toBeDefined()
      expect(fields.countryId).toBeDefined()
      expect(fields.activityIds).toBeDefined()
      expect(fields.productIds).toBeDefined()
      expect(fields.desiredPlanId).toBeDefined()
      expect(fields.employeeCountRange).toBeDefined()
    }
  })

  it('accepts all 8 canonical INQUIRY_TYPES including sales and normalizes email', () => {
    expect(INQUIRY_TYPES).toEqual([
      'general',
      'sales',
      'product',
      'pricing',
      'demo',
      'partnership',
      'technical',
      'custom_development',
    ])

    for (const type of INQUIRY_TYPES) {
      const parsed = publicInquirySchema.parse({
        inquiryType: type,
        fullName: 'Alex Rivera',
        email: 'ALEX@Company.COM',
        subject: 'Product inquiry',
        message: 'We need multi-branch POS and built-in shipping.',
        honeypot: '',
        formStartedAt: 1_700_000_000_000,
      })
      expect(parsed.inquiryType).toBe(type)
      expect(parsed.email).toBe('alex@company.com')
    }
  })
})
