import crypto from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { getServerEnv } from '@/server/env'
import {
  handleSubmitPublicInquiry,
  handleSubmitWorkspaceRegistration,
  loadWorkspaceFormCatalog,
} from '@/server/functions/public-forms.server'
import { RateLimitError, ValidationError } from '@/server/middleware/error'
import { resetRateLimitsForTest } from '@/server/middleware/rate-limit.server'
import { createSupabaseAdminClient } from '@/server/supabase'

const env = getServerEnv()
const sql = postgres(env.DIRECT_URL ?? env.DATABASE_URL, { max: 2 })

const PREFIX = '__t037_'

const NEW_TABLES = [
  'tenant_registration_requests',
  'tenant_registration_request_activities',
  'tenant_registration_request_products',
  'tenant_registration_request_history',
  'tenant_registration_attachments',
  'public_inquiries',
  'inquiry_history',
] as const

const fixtureIds = {
  countryId: '',
  activityIds: [] as string[],
  publicProductIds: [] as string[],
  draftProductId: '',
  publicPlanId: '',
  draftPlanId: '',
}

function makeContext(ipAddress: string | null = '203.0.113.10') {
  return {
    correlationId: crypto.randomUUID(),
    ipAddress,
    userAgent: 'Vitest-T037/1.0',
    supabase: createSupabaseAdminClient(),
  }
}

async function fetchPostgrestAnon(path: string): Promise<Response> {
  return fetch(`${env.VITE_SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: env.supabaseAnonKey,
      Authorization: `Bearer ${env.supabaseAnonKey}`,
      'Accept-Profile': 'bluewave_core',
      'Content-Profile': 'bluewave_core',
    },
  })
}

async function cleanupFixtures(): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = 'replica'`

    const regCheck = await tx<{ reg: string | null }[]>`
      SELECT to_regclass('bluewave_core.tenant_registration_requests')::text AS reg
    `
    if (regCheck[0]?.reg) {
      const reqRows = await tx<{ id: string }[]>`
        SELECT id FROM bluewave_core.tenant_registration_requests
        WHERE email LIKE ${`${PREFIX}%`} OR company_name LIKE ${`${PREFIX}%`}
      `
      const reqIds = reqRows.map((r) => r.id)
      if (reqIds.length > 0) {
        const evtRows = await tx<{ id: string }[]>`
          SELECT id FROM bluewave_core.notification_events
          WHERE entity_id IN ${tx(reqIds)}
        `
        const evtIds = evtRows.map((e) => e.id)
        if (evtIds.length > 0) {
          const notifRows = await tx<{ id: string }[]>`
            SELECT id FROM bluewave_core.notifications
            WHERE event_id IN ${tx(evtIds)}
          `
          const notifIds = notifRows.map((n) => n.id)
          if (notifIds.length > 0) {
            await tx`DELETE FROM bluewave_core.notification_delivery_logs WHERE notification_id IN ${tx(notifIds)}`
            await tx`DELETE FROM bluewave_core.notification_recipients WHERE notification_id IN ${tx(notifIds)}`
            await tx`DELETE FROM bluewave_core.notifications WHERE id IN ${tx(notifIds)}`
          }
          await tx`DELETE FROM bluewave_core.notification_events WHERE id IN ${tx(evtIds)}`
        }
        await tx`
          DELETE FROM bluewave_core.platform_audit_logs
          WHERE entity_id IN ${tx(reqIds)}
        `
        await tx`
          DELETE FROM bluewave_core.tenant_registration_request_history
          WHERE request_id IN ${tx(reqIds)}
        `
        await tx`
          DELETE FROM bluewave_core.tenant_registration_request_activities
          WHERE request_id IN ${tx(reqIds)}
        `
        await tx`
          DELETE FROM bluewave_core.tenant_registration_request_products
          WHERE request_id IN ${tx(reqIds)}
        `
        await tx`
          DELETE FROM bluewave_core.tenant_registration_attachments
          WHERE request_id IN ${tx(reqIds)}
        `
        await tx`
          DELETE FROM bluewave_core.tenant_registration_requests
          WHERE id IN ${tx(reqIds)}
        `
      }
    }

    const inqCheck = await tx<{ reg: string | null }[]>`
      SELECT to_regclass('bluewave_core.public_inquiries')::text AS reg
    `
    if (inqCheck[0]?.reg) {
      const inqRows = await tx<{ id: string }[]>`
        SELECT id FROM bluewave_core.public_inquiries
        WHERE email LIKE ${`${PREFIX}%`} OR subject LIKE ${`${PREFIX}%`}
      `
      const inqIds = inqRows.map((r) => r.id)
      if (inqIds.length > 0) {
        const evtRows = await tx<{ id: string }[]>`
          SELECT id FROM bluewave_core.notification_events
          WHERE entity_id IN ${tx(inqIds)}
        `
        const evtIds = evtRows.map((e) => e.id)
        if (evtIds.length > 0) {
          const notifRows = await tx<{ id: string }[]>`
            SELECT id FROM bluewave_core.notifications
            WHERE event_id IN ${tx(evtIds)}
          `
          const notifIds = notifRows.map((n) => n.id)
          if (notifIds.length > 0) {
            await tx`DELETE FROM bluewave_core.notification_delivery_logs WHERE notification_id IN ${tx(notifIds)}`
            await tx`DELETE FROM bluewave_core.notification_recipients WHERE notification_id IN ${tx(notifIds)}`
            await tx`DELETE FROM bluewave_core.notifications WHERE id IN ${tx(notifIds)}`
          }
          await tx`DELETE FROM bluewave_core.notification_events WHERE id IN ${tx(evtIds)}`
        }
        await tx`
          DELETE FROM bluewave_core.platform_audit_logs
          WHERE entity_id IN ${tx(inqIds)}
        `
        await tx`
          DELETE FROM bluewave_core.inquiry_history
          WHERE inquiry_id IN ${tx(inqIds)}
        `
        await tx`
          DELETE FROM bluewave_core.public_inquiries
          WHERE id IN ${tx(inqIds)}
        `
      }
    }

    await tx`
      DELETE FROM bluewave_core.platform_audit_logs
      WHERE after_data::text LIKE ${`%${PREFIX}%`}
    `

    await tx`
      DELETE FROM bluewave_core.products
      WHERE code LIKE ${`${PREFIX}%`}
    `

    await tx`
      DELETE FROM bluewave_core.plans
      WHERE code LIKE ${`${PREFIX}%`}
    `
  })
}

beforeAll(async () => {
  await cleanupFixtures()

  const countries = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.countries WHERE is_active = true ORDER BY name ASC LIMIT 1
  `
  if (!countries[0]) {
    throw new Error('Expected at least one active seeded country in bluewave_core.countries')
  }
  fixtureIds.countryId = countries[0].id

  const activities = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.business_activities WHERE is_active = true ORDER BY display_order ASC LIMIT 2
  `
  if (activities.length === 0) {
    throw new Error('Expected seeded active business_activities')
  }
  fixtureIds.activityIds = activities.map((a) => a.id)

  const products = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.products
    WHERE is_public_visible = true AND deleted_at IS NULL AND status IN ('published', 'coming_soon')
    ORDER BY display_order ASC
    LIMIT 2
  `
  if (products.length === 0) {
    throw new Error('Expected seeded public products')
  }
  fixtureIds.publicProductIds = products.map((p) => p.id)

  const [draftProduct] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.products (
      code, name, slug, short_description, product_type, status, is_public_visible, is_featured, display_order
    )
    VALUES (
      ${`${PREFIX}draft_product`}, 'T037 Draft Product', ${`${PREFIX}draft-product`}, 'Hidden draft', 'core_app', 'draft', false, false, 999
    )
    RETURNING id
  `
  fixtureIds.draftProductId = draftProduct!.id

  const plans = await sql<{ id: string }[]>`
    SELECT id FROM bluewave_core.plans
    WHERE status = 'published' AND is_public = true AND deleted_at IS NULL
    ORDER BY display_order ASC
    LIMIT 1
  `
  if (plans[0]) {
    fixtureIds.publicPlanId = plans[0].id
  }

  const [draftPlan] = await sql<{ id: string }[]>`
    INSERT INTO bluewave_core.plans (
      code, name, slug, description, pricing_model, is_public, is_featured, trial_days, status, display_order
    )
    VALUES (
      ${`${PREFIX}draft_plan`}, 'T037 Draft Plan', ${`${PREFIX}draft-plan`}, 'Hidden draft plan', 'fixed', false, false, 14, 'draft', 999
    )
    RETURNING id
  `
  fixtureIds.draftPlanId = draftPlan!.id
})

beforeEach(() => {
  resetRateLimitsForTest()
})

afterAll(async () => {
  try {
    await cleanupFixtures()
  } finally {
    await sql.end({ timeout: 5 })
  }
})

describe('US2 public workspace registration & inquiry forms (T037)', () => {
  it('TC1: enforces FORCE ROW LEVEL SECURITY and blocks anon access on all 7 registration/inquiry tables', async () => {
    const rlsRows = await sql<
      { relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }[]
    >`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'bluewave_core'
        AND c.relkind = 'r'
        AND c.relname IN ${sql([...NEW_TABLES])}
      ORDER BY c.relname
    `
    expect(rlsRows).toHaveLength(NEW_TABLES.length)
    for (const row of rlsRows) {
      expect(row.relrowsecurity, `${row.relname} must enable RLS`).toBe(true)
      expect(row.relforcerowsecurity, `${row.relname} must force RLS`).toBe(true)
    }

    for (const table of NEW_TABLES) {
      const restRes = await fetchPostgrestAnon(`${table}?select=*&limit=1`)
      expect([401, 403], `Expected 401/403 on PostgREST for ${table}`).toContain(restRes.status)

      await expect(
        sql.begin(async (tx) => {
          await tx`SET LOCAL ROLE anon`
          await tx.unsafe(`SELECT 1 FROM bluewave_core.${table} LIMIT 1`)
        }),
      ).rejects.toMatchObject({ code: '42501' })
    }
  })

  it('TC2: enforces rejection_reason CHECK constraint and append-only history immutability (42501)', async () => {
    await expect(
      sql`
        INSERT INTO bluewave_core.tenant_registration_requests (
          request_code, company_name, contact_name, email, phone, status, rejection_reason
        )
        VALUES (
          ${`${PREFIX}BAD-REJ-1`}, ${`${PREFIX}Bad Reject Co`}, 'Test User', ${`${PREFIX}badrej@example.com`}, '+15550100', 'rejected', '   '
        )
      `,
    ).rejects.toMatchObject({ code: '23514' })

    // Create a valid registration & inquiry directly to test append-only triggers on history tables
    const [reqRow] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.tenant_registration_requests (
        request_code, company_name, contact_name, email, phone, status
      )
      VALUES (
        ${`${PREFIX}IMMUT-REQ`}, ${`${PREFIX}Immut Co`}, 'Immut User', ${`${PREFIX}immut@example.com`}, '+15550101', 'pending'
      )
      RETURNING id
    `
    const [reqHist] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.tenant_registration_request_history (
        request_id, from_status, to_status, note
      )
      VALUES (${reqRow!.id}, NULL, 'pending', 'Initial')
      RETURNING id
    `

    await expect(
      sql`UPDATE bluewave_core.tenant_registration_request_history SET note = 'Tampered' WHERE id = ${reqHist!.id}`,
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      sql`DELETE FROM bluewave_core.tenant_registration_request_history WHERE id = ${reqHist!.id}`,
    ).rejects.toMatchObject({ code: '42501' })

    const [inqRow] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.public_inquiries (
        inquiry_code, inquiry_type, full_name, email, subject, message, status
      )
      VALUES (
        ${`${PREFIX}IMMUT-INQ`}, 'general', 'Immut Contact', ${`${PREFIX}immut_inq@example.com`}, ${`${PREFIX}Subject`}, 'Testing inquiry immutability constraint.', 'new'
      )
      RETURNING id
    `
    const [inqHist] = await sql<{ id: string }[]>`
      INSERT INTO bluewave_core.inquiry_history (
        inquiry_id, from_status, to_status, note
      )
      VALUES (${inqRow!.id}, NULL, 'new', 'Initial')
      RETURNING id
    `

    await expect(
      sql`UPDATE bluewave_core.inquiry_history SET note = 'Tampered' WHERE id = ${inqHist!.id}`,
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      sql`DELETE FROM bluewave_core.inquiry_history WHERE id = ${inqHist!.id}`,
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('TC3: loads form catalog and persists valid workspace registration with desiredPlanId, activities, products, history, and audit log', async () => {
    const catalog = await loadWorkspaceFormCatalog()
    expect(catalog.countries.length).toBeGreaterThan(0)
    expect(catalog.businessActivities.length).toBeGreaterThan(0)
    expect(catalog.products.length).toBeGreaterThan(0)
    expect(catalog.products.some((p) => p.id === fixtureIds.draftProductId)).toBe(false)
    expect(catalog.plans.some((p) => p.id === fixtureIds.draftPlanId)).toBe(false)

    const email = `${PREFIX}valid_reg@Example.COM`
    const result = await handleSubmitWorkspaceRegistration(
      {
        companyName: `${PREFIX}Apex Logistics LLC`,
        firstName: 'Sarah',
        lastName: 'Connor',
        email,
        phone: '+1 555 234 5678',
        countryId: fixtureIds.countryId,
        activityIds: fixtureIds.activityIds,
        productIds: fixtureIds.publicProductIds,
        desiredPlanId: fixtureIds.publicPlanId || null,
        employeeCountRange: '11-50',
        additionalNotes: 'Need multi-branch POS & built-in shipping.',
        honeypot: '',
        formStartedAt: Date.now() - 5000,
      },
      makeContext('203.0.113.10'),
    )

    expect(result.status).toBe('pending')
    expect(result.requestCode).toMatch(/^BW-REQ-\d{8}-[A-Z0-9]{6}$/)
    expect(result.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )

    const [reqRow] = await sql<
      {
        id: string
        request_code: string
        first_name: string | null
        last_name: string | null
        contact_name: string
        email: string
        status: string
        desired_plan_id: string | null
        source_ip: string | null
      }[]
    >`
      SELECT id, request_code, first_name, last_name, contact_name, email, status, desired_plan_id, host(source_ip) AS source_ip
      FROM bluewave_core.tenant_registration_requests
      WHERE id = ${result.requestId}
    `
    expect(reqRow).toBeDefined()
    expect(reqRow?.request_code).toBe(result.requestCode)
    expect(reqRow?.first_name).toBe('Sarah')
    expect(reqRow?.last_name).toBe('Connor')
    expect(reqRow?.contact_name).toBe('Sarah Connor')
    expect(reqRow?.email).toBe(email.toLowerCase())
    expect(reqRow?.status).toBe('pending')
    expect(reqRow?.desired_plan_id).toBe(fixtureIds.publicPlanId || null)
    expect(reqRow?.source_ip).toBe('203.0.113.10')

    // Duplicate email (including mixed-case) with active/pending request must return ConflictError (409)
    await expect(
      handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Apex Duplicate LLC`,
          firstName: 'Sarah',
          lastName: 'Connor',
          email: email.toUpperCase(),
          phone: '+1 555 234 5678',
          countryId: fixtureIds.countryId,
          activityIds: fixtureIds.activityIds,
          productIds: fixtureIds.publicProductIds,
          honeypot: '',
          formStartedAt: Date.now() - 5000,
        },
        makeContext('203.0.113.11'),
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' })

    const notifEventRows = await sql<{ id: string; event_type: string; status: string }[]>`
      SELECT id, event_type, status
      FROM bluewave_core.notification_events
      WHERE entity_id = ${result.requestId}
    `
    expect(notifEventRows).toHaveLength(1)
    expect(notifEventRows[0]?.event_type).toBe('registration.submitted')
    expect(notifEventRows[0]?.status).toBe('dispatched')

    const notifRows = await sql<{ action_url: string | null; title: string }[]>`
      SELECT action_url, title
      FROM bluewave_core.notifications
      WHERE event_id = ${notifEventRows[0]!.id}
    `
    expect(notifRows).toHaveLength(1)
    expect(notifRows[0]?.action_url).toBe(`/admin/registrations/${result.requestId}`)

    const actRows = await sql<{ business_activity_id: string }[]>`
      SELECT business_activity_id FROM bluewave_core.tenant_registration_request_activities
      WHERE request_id = ${result.requestId}
    `
    expect(actRows.map((a) => a.business_activity_id).sort()).toEqual(
      [...fixtureIds.activityIds].sort(),
    )

    const prodRows = await sql<{ product_id: string }[]>`
      SELECT product_id FROM bluewave_core.tenant_registration_request_products
      WHERE request_id = ${result.requestId}
    `
    expect(prodRows.map((p) => p.product_id).sort()).toEqual(
      [...fixtureIds.publicProductIds].sort(),
    )

    const histRows = await sql<{ from_status: string | null; to_status: string }[]>`
      SELECT from_status, to_status FROM bluewave_core.tenant_registration_request_history
      WHERE request_id = ${result.requestId}
    `
    expect(histRows).toEqual([{ from_status: null, to_status: 'pending' }])

    const auditRows = await sql<
      { action: string; module_code: string; actor_role_code: string | null }[]
    >`
      SELECT action, module_code, actor_role_code FROM bluewave_core.platform_audit_logs
      WHERE entity_id = ${result.requestId} AND action = 'registration.submitted'
    `
    expect(auditRows).toHaveLength(1)
    expect(auditRows[0]?.module_code).toBe('registrations')
  })

  it('TC4: rejects invalid registration payloads with ValidationError (400) and leaves zero orphan rows', async () => {
    const baseValid = {
      companyName: `${PREFIX}Invalid Test Co`,
      firstName: 'Jane',
      lastName: 'Doe',
      email: `${PREFIX}invalid_case@example.com`,
      phone: '+1 555 999 0000',
      countryId: fixtureIds.countryId,
      activityIds: [fixtureIds.activityIds[0]!],
      productIds: [fixtureIds.publicProductIds[0]!],
      honeypot: '',
      formStartedAt: Date.now() - 5000,
    }

    const invalidCases = [
      { ...baseValid, companyName: ' ' },
      { ...baseValid, email: 'not-an-email' },
      { ...baseValid, activityIds: [] },
      { ...baseValid, productIds: [] },
      { ...baseValid, countryId: '00000000-0000-4000-8000-000000000000' },
      { ...baseValid, productIds: [fixtureIds.draftProductId] },
      { ...baseValid, desiredPlanId: fixtureIds.draftPlanId },
    ]

    for (let i = 0; i < invalidCases.length; i += 1) {
      let caught: unknown
      try {
        await handleSubmitWorkspaceRegistration(invalidCases[i], makeContext(`203.0.113.${20 + i}`))
      } catch (err) {
        caught = err
      }
      expect(caught).toBeInstanceOf(ValidationError)
      expect((caught as ValidationError).statusCode).toBe(400)
    }

    const [countRow] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count
      FROM bluewave_core.tenant_registration_requests
      WHERE email = ${`${PREFIX}invalid_case@example.com`}
    `
    expect(Number(countRow?.count)).toBe(0)
  })

  it('TC5: persists categorized public inquiries across all 8 categories and rejects invalid inquiries with 0 DB rows', async () => {
    const categories = [
      'general',
      'sales',
      'product',
      'pricing',
      'demo',
      'partnership',
      'technical',
      'custom_development',
    ] as const

    for (let i = 0; i < categories.length; i += 1) {
      const category = categories[i]!
      const email = `${PREFIX}inq_${category}@Example.COM`
      const result = await handleSubmitPublicInquiry(
        {
          inquiryType: category,
          fullName: 'Alex Rivera',
          email,
          phone: '+1 555 777 8899',
          companyName: `${PREFIX}Rivera Retail`,
          subject: `${PREFIX} Inquiry for ${category}`,
          message: `We would like detailed guidance regarding ${category} capabilities.`,
          honeypot: '',
          formStartedAt: Date.now() - 4000,
        },
        makeContext(`203.0.113.${40 + i}`),
      )

      expect(result.status).toBe('new')
      expect(result.inquiryCode).toMatch(/^BW-INQ-\d{8}-[A-Z0-9]{6}$/)

      const [inqRow] = await sql<{ inquiry_type: string; email: string; status: string }[]>`
        SELECT inquiry_type, email, status FROM bluewave_core.public_inquiries
        WHERE id = ${result.inquiryId}
      `
      expect(inqRow).toEqual({
        inquiry_type: category,
        email: email.toLowerCase(),
        status: 'new',
      })

      const histRows = await sql<{ from_status: string | null; to_status: string }[]>`
        SELECT from_status, to_status FROM bluewave_core.inquiry_history
        WHERE inquiry_id = ${result.inquiryId}
      `
      expect(histRows).toEqual([{ from_status: null, to_status: 'new' }])

      const auditRows = await sql<{ action: string; module_code: string }[]>`
        SELECT action, module_code FROM bluewave_core.platform_audit_logs
        WHERE entity_id = ${result.inquiryId} AND action = 'inquiry.submitted'
      `
      expect(auditRows).toHaveLength(1)
      expect(auditRows[0]?.module_code).toBe('inquiries')
    }

    const invalidInqEmail = `${PREFIX}invalid_inq@example.com`
    const invalidInquiries = [
      {
        inquiryType: 'unsupported_category',
        fullName: 'Alex Rivera',
        email: invalidInqEmail,
        subject: `${PREFIX} Invalid Category`,
        message: 'Testing unsupported category validation rejection.',
      },
      {
        inquiryType: 'sales',
        fullName: 'Alex Rivera',
        email: 'bad-email',
        subject: `${PREFIX} Invalid Email`,
        message: 'Testing invalid email validation rejection.',
      },
      {
        inquiryType: 'demo',
        fullName: 'Alex Rivera',
        email: invalidInqEmail,
        subject: ' ',
        message: 'short',
      },
    ]

    for (let i = 0; i < invalidInquiries.length; i += 1) {
      let caught: unknown
      try {
        await handleSubmitPublicInquiry(invalidInquiries[i], makeContext(`203.0.113.${50 + i}`))
      } catch (err) {
        caught = err
      }
      expect(caught).toBeInstanceOf(ValidationError)
      expect((caught as ValidationError).statusCode).toBe(400)
    }

    const [invalidInqCount] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.public_inquiries
      WHERE email = ${invalidInqEmail} OR subject = ${`${PREFIX} Invalid Category`}
    `
    expect(Number(invalidInqCount?.count)).toBe(0)
  })

  it('TC6: rejects honeypot-filled, <1500ms, and future-skewed submissions on both forms without persisting rows', async () => {
    const spamRegEmail = `${PREFIX}spam_reg@example.com`
    await expect(
      handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Spam Corp`,
          firstName: 'Bot',
          lastName: 'User',
          email: spamRegEmail,
          phone: '+15551112222',
          countryId: fixtureIds.countryId,
          activityIds: [fixtureIds.activityIds[0]!],
          productIds: [fixtureIds.publicProductIds[0]!],
          honeypot: 'http://spam.example',
          formStartedAt: Date.now() - 5000,
        },
        makeContext('203.0.113.60'),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    // < 1500ms timing check (1000ms ago must be rejected)
    await expect(
      handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Fast Corp`,
          firstName: 'Bot',
          lastName: 'Fast',
          email: spamRegEmail,
          phone: '+15551112222',
          countryId: fixtureIds.countryId,
          activityIds: [fixtureIds.activityIds[0]!],
          productIds: [fixtureIds.publicProductIds[0]!],
          honeypot: '',
          formStartedAt: Date.now() - 1000,
        },
        makeContext('203.0.113.61'),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    // Future clock skew check
    await expect(
      handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Future Corp`,
          firstName: 'Bot',
          lastName: 'Future',
          email: spamRegEmail,
          phone: '+15551112222',
          countryId: fixtureIds.countryId,
          activityIds: [fixtureIds.activityIds[0]!],
          productIds: [fixtureIds.publicProductIds[0]!],
          honeypot: '',
          formStartedAt: Date.now() + 120_000,
        },
        makeContext('203.0.113.62'),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    const spamInqEmail = `${PREFIX}spam_inq@example.com`
    await expect(
      handleSubmitPublicInquiry(
        {
          inquiryType: 'general',
          fullName: 'Spam Bot',
          email: spamInqEmail,
          subject: `${PREFIX}Spam Inquiry`,
          message: 'Automated spam message content.',
          honeypot: 'filled-by-bot',
          formStartedAt: Date.now() - 5000,
        },
        makeContext('203.0.113.63'),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    // < 1500ms timing check on inquiry (1000ms ago must be rejected)
    await expect(
      handleSubmitPublicInquiry(
        {
          inquiryType: 'sales',
          fullName: 'Fast Bot',
          email: spamInqEmail,
          subject: `${PREFIX}Fast Inquiry`,
          message: 'Automated fast submission content.',
          honeypot: '',
          formStartedAt: Date.now() - 1000,
        },
        makeContext('203.0.113.64'),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    // Future clock skew check on inquiry
    await expect(
      handleSubmitPublicInquiry(
        {
          inquiryType: 'sales',
          fullName: 'Future Bot',
          email: spamInqEmail,
          subject: `${PREFIX}Future Inquiry`,
          message: 'Automated future timestamp submission content.',
          honeypot: '',
          formStartedAt: Date.now() + 120_000,
        },
        makeContext('203.0.113.65'),
      ),
    ).rejects.toMatchObject({ statusCode: 400 })

    const [regCount] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.tenant_registration_requests WHERE email = ${spamRegEmail}
    `
    const [inqCount] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.public_inquiries WHERE email = ${spamInqEmail}
    `
    expect(Number(regCount?.count)).toBe(0)
    expect(Number(inqCount?.count)).toBe(0)
  })

  it('TC7: enforces sliding-window IP, IP+email isolation, and per-email rate limits (5 reg / 10 inq) without persisting blocked calls', async () => {
    // 1. Registration IP rate limit (5 allowed, 6th blocked)
    const regIp = '203.0.113.70'
    for (let i = 1; i <= 5; i += 1) {
      await handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Rate IP Co ${i}`,
          firstName: 'Rate',
          lastName: 'Tester',
          email: `${PREFIX}rate_ip_${i}@example.com`,
          phone: '+15552223333',
          countryId: fixtureIds.countryId,
          activityIds: [fixtureIds.activityIds[0]!],
          productIds: [fixtureIds.publicProductIds[0]!],
          honeypot: '',
          formStartedAt: Date.now() - 5000,
        },
        makeContext(regIp),
      )
    }

    let caughtIpReg: unknown
    try {
      await handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Rate IP Blocked`,
          firstName: 'Rate',
          lastName: 'Tester',
          email: `${PREFIX}rate_ip_6@example.com`,
          phone: '+15552223333',
          countryId: fixtureIds.countryId,
          activityIds: [fixtureIds.activityIds[0]!],
          productIds: [fixtureIds.publicProductIds[0]!],
          honeypot: '',
          formStartedAt: Date.now() - 5000,
        },
        makeContext(regIp),
      )
    } catch (err) {
      caughtIpReg = err
    }
    expect(caughtIpReg).toBeInstanceOf(RateLimitError)
    expect((caughtIpReg as RateLimitError).statusCode).toBe(429)
    expect((caughtIpReg as RateLimitError).code).toBe('RATE_LIMITED')
    expect((caughtIpReg as RateLimitError).retryAfterSeconds).toBeGreaterThanOrEqual(1)

    // Distinct IP + distinct email stays isolated and succeeds
    const isolatedReg = await handleSubmitWorkspaceRegistration(
      {
        companyName: `${PREFIX}Rate IP Isolated Co`,
        firstName: 'Isolated',
        lastName: 'Tester',
        email: `${PREFIX}rate_ip_isolated@example.com`,
        phone: '+15552223334',
        countryId: fixtureIds.countryId,
        activityIds: [fixtureIds.activityIds[0]!],
        productIds: [fixtureIds.publicProductIds[0]!],
        honeypot: '',
        formStartedAt: Date.now() - 5000,
      },
      makeContext('203.0.113.71'),
    )
    expect(isolatedReg.status).toBe('pending')

    const [blockedIpRegRow] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.tenant_registration_requests
      WHERE email = ${`${PREFIX}rate_ip_6@example.com`}
    `
    expect(Number(blockedIpRegRow?.count)).toBe(0)

    // 2. Registration per-email rate limit with rotating IPs (5 allowed, 6th blocked)
    // Mark prior attempt rejected so duplicate-active-request check allows retry submissions
    const sharedRegEmail = `${PREFIX}rate_email@example.com`
    for (let i = 1; i <= 5; i += 1) {
      const created = await handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Rate Email Co ${i}`,
          firstName: 'Rate Email',
          lastName: 'Tester',
          email: sharedRegEmail,
          phone: '+15552224444',
          countryId: fixtureIds.countryId,
          activityIds: [fixtureIds.activityIds[0]!],
          productIds: [fixtureIds.publicProductIds[0]!],
          honeypot: '',
          formStartedAt: Date.now() - 5000,
        },
        makeContext(`203.0.113.${80 + i}`),
      )
      await sql`
        UPDATE bluewave_core.tenant_registration_requests
        SET status = 'rejected', rejection_reason = 'Rate limit test reset'
        WHERE id = ${created.requestId}
      `
    }

    await expect(
      handleSubmitWorkspaceRegistration(
        {
          companyName: `${PREFIX}Rate Email Blocked`,
          firstName: 'Rate Email',
          lastName: 'Tester',
          email: sharedRegEmail,
          phone: '+15552224444',
          countryId: fixtureIds.countryId,
          activityIds: [fixtureIds.activityIds[0]!],
          productIds: [fixtureIds.publicProductIds[0]!],
          honeypot: '',
          formStartedAt: Date.now() - 5000,
        },
        makeContext('203.0.113.89'),
      ),
    ).rejects.toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' })

    const [emailRegRows] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.tenant_registration_requests
      WHERE email = ${sharedRegEmail}
    `
    expect(Number(emailRegRows?.count)).toBe(5)

    // 3. Inquiry IP rate limit (10 allowed, 11th blocked)
    const inqIp = '203.0.113.90'
    for (let i = 1; i <= 10; i += 1) {
      await handleSubmitPublicInquiry(
        {
          inquiryType: 'pricing',
          fullName: 'Rate Inquiry Tester',
          email: `${PREFIX}rate_inq_ip_${i}@example.com`,
          subject: `${PREFIX} Rate Inq ${i}`,
          message: 'Testing inquiry sliding window rate limit.',
          honeypot: '',
          formStartedAt: Date.now() - 5000,
        },
        makeContext(inqIp),
      )
    }

    await expect(
      handleSubmitPublicInquiry(
        {
          inquiryType: 'pricing',
          fullName: 'Rate Inquiry Tester',
          email: `${PREFIX}rate_inq_ip_11@example.com`,
          subject: `${PREFIX} Rate Inq 11`,
          message: 'Should be rate limited on 11th attempt.',
          honeypot: '',
          formStartedAt: Date.now() - 5000,
        },
        makeContext(inqIp),
      ),
    ).rejects.toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' })

    // Distinct IP + email for inquiry remains unblocked
    const isolatedInq = await handleSubmitPublicInquiry(
      {
        inquiryType: 'sales',
        fullName: 'Isolated Inquiry Tester',
        email: `${PREFIX}rate_inq_isolated@example.com`,
        subject: `${PREFIX} Isolated Inq`,
        message: 'Testing IP + email isolation on inquiry rate limiting.',
        honeypot: '',
        formStartedAt: Date.now() - 5000,
      },
      makeContext('203.0.113.91'),
    )
    expect(isolatedInq.status).toBe('new')

    const [blockedInqRow] = await sql<{ count: string }[]>`
      SELECT count(*)::text AS count FROM bluewave_core.public_inquiries
      WHERE email = ${`${PREFIX}rate_inq_ip_11@example.com`}
    `
    expect(Number(blockedInqRow?.count)).toBe(0)
  })
})
