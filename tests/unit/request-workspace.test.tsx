// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkspaceFormCatalog } from '@/server/functions/public-forms.server'

const mocks = vi.hoisted(() => ({
  submitWorkspaceRegistration: vi.fn(),
  getPublicRegistrationFormData: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => () => ({
    useLoaderData: () => ({}),
    useSearch: () => ({}),
  }),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

vi.mock('@/server/functions/public-forms', () => ({
  getPublicRegistrationFormData: mocks.getPublicRegistrationFormData,
  submitWorkspaceRegistration: mocks.submitWorkspaceRegistration,
}))

vi.mock('sonner', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}))

import { RequestWorkspaceForm } from '@/routes/_public/request-workspace'

const TEST_CATALOG: WorkspaceFormCatalog = {
  countries: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      iso2: 'BH',
      name: 'Bahrain',
      phoneCode: '+973',
    },
  ],
  businessActivities: [
    {
      id: '22222222-2222-4222-8222-222222222201',
      code: 'retail',
      name: 'Retail & Wholesale',
      description: 'Multi-branch retail stores and supermarkets.',
    },
    {
      id: '22222222-2222-4222-8222-222222222202',
      code: 'restaurants',
      name: 'Restaurants & Cafes',
      description: 'Quick-service dining and cafes.',
    },
  ],
  products: [
    {
      id: '33333333-3333-4333-8333-333333333301',
      code: 'inventory',
      name: 'Inventory Management',
      slug: 'inventory-management',
      shortDescription: 'Real-time multi-warehouse stock control.',
      productType: 'core_app',
      status: 'published',
    },
    {
      id: '33333333-3333-4333-8333-333333333302',
      code: 'pos',
      name: 'Point of Sale (POS)',
      slug: 'point-of-sale',
      shortDescription: 'High-speed omnichannel checkout.',
      productType: 'core_app',
      status: 'published',
    },
  ],
  plans: [
    {
      id: '44444444-4444-4444-8444-444444444401',
      code: 'growth',
      name: 'Growth Plan',
      slug: 'growth',
      trialDays: 14,
    },
  ],
}

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
  if (typeof Element !== 'undefined' && !Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn()
  }
})

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  mocks.submitWorkspaceRegistration.mockReset()
  mocks.toastSuccess.mockReset()
  mocks.toastError.mockReset()
})

describe('RequestWorkspaceForm selection, counters, and submission', () => {
  it('updates selection states and live counters when toggling activities, products, and Clear', async () => {
    render(<RequestWorkspaceForm catalog={TEST_CATALOG} />)

    const activityCount = screen.getByTestId('activities-selected-count')
    const productCount = screen.getByTestId('products-selected-count')
    expect(activityCount).toHaveTextContent('0 selected')
    expect(productCount).toHaveTextContent('0 selected')

    const retailCheckbox = screen.getByRole('checkbox', { name: /Retail & Wholesale/i })
    const restaurantsCheckbox = screen.getByRole('checkbox', { name: /Restaurants & Cafes/i })
    const posCheckbox = screen.getByRole('checkbox', { name: /Point of Sale \(POS\)/i })
    const inventoryCheckbox = screen.getByRole('checkbox', { name: /Inventory Management/i })

    fireEvent.click(retailCheckbox)
    await waitFor(() => expect(activityCount).toHaveTextContent('1 selected'))
    expect(retailCheckbox).toHaveAttribute('data-state', 'checked')

    fireEvent.click(restaurantsCheckbox)
    await waitFor(() => expect(activityCount).toHaveTextContent('2 selected'))

    fireEvent.click(posCheckbox)
    fireEvent.click(inventoryCheckbox)
    await waitFor(() => expect(productCount).toHaveTextContent('2 selected'))

    fireEvent.click(posCheckbox)
    await waitFor(() => expect(productCount).toHaveTextContent('1 selected'))
    expect(posCheckbox).toHaveAttribute('data-state', 'unchecked')

    const clearButtons = screen.getAllByRole('button', { name: /Clear selected/i })
    expect(clearButtons).toHaveLength(2)

    fireEvent.click(clearButtons[0]!)
    await waitFor(() => expect(activityCount).toHaveTextContent('0 selected'))
    expect(retailCheckbox).toHaveAttribute('data-state', 'unchecked')
    expect(restaurantsCheckbox).toHaveAttribute('data-state', 'unchecked')
  })

  it('blocks submission and shows validation messages when activities or products are missing', async () => {
    render(<RequestWorkspaceForm catalog={TEST_CATALOG} />)

    fireEvent.change(screen.getByLabelText(/Company \/ Organization Name/i), {
      target: { value: 'Apex Logistics LLC' },
    })
    fireEvent.change(screen.getByLabelText(/First Name/i), { target: { value: 'Sarah' } })
    fireEvent.change(screen.getByLabelText(/Last Name/i), { target: { value: 'Connor' } })
    fireEvent.change(screen.getByLabelText(/Business Email/i), {
      target: { value: 'ops@apex.example' },
    })
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '+97312345678' } })

    fireEvent.click(screen.getByRole('button', { name: /Submit Workspace Request/i }))

    await waitFor(() => {
      expect(screen.getByText('Select at least one business activity.')).toBeInTheDocument()
      expect(screen.getByText('Select at least one BlueWave product.')).toBeInTheDocument()
    })
    expect(mocks.submitWorkspaceRegistration).not.toHaveBeenCalled()
  })

  it('submits deduplicated selected activities & products and renders confirmation state', async () => {
    mocks.submitWorkspaceRegistration.mockResolvedValue({
      requestId: '55555555-5555-4555-8555-555555555555',
      requestCode: 'BW-REQ-20261203-ABCDEF',
      status: 'pending',
    })

    render(<RequestWorkspaceForm catalog={TEST_CATALOG} search={{ product: 'point-of-sale' }} />)

    expect(screen.getByTestId('products-selected-count')).toHaveTextContent('1 selected')

    fireEvent.change(screen.getByLabelText(/Company \/ Organization Name/i), {
      target: { value: 'Apex Logistics LLC' },
    })
    fireEvent.change(screen.getByLabelText(/First Name/i), { target: { value: 'Sarah' } })
    fireEvent.change(screen.getByLabelText(/Last Name/i), { target: { value: 'Connor' } })
    fireEvent.change(screen.getByLabelText(/Business Email/i), {
      target: { value: 'OPS@Apex.Example' },
    })
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '+97312345678' } })

    fireEvent.click(screen.getByRole('checkbox', { name: /Retail & Wholesale/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Inventory Management/i }))

    await waitFor(() => {
      expect(screen.getByTestId('activities-selected-count')).toHaveTextContent('1 selected')
      expect(screen.getByTestId('products-selected-count')).toHaveTextContent('2 selected')
    })

    fireEvent.click(screen.getByRole('button', { name: /Submit Workspace Request/i }))

    await waitFor(() => {
      expect(screen.getByText('Workspace Request Submitted')).toBeInTheDocument()
    })

    expect(mocks.submitWorkspaceRegistration).toHaveBeenCalledTimes(1)
    const callArg = mocks.submitWorkspaceRegistration.mock.calls[0]![0] as {
      data: {
        activityIds: string[]
        productIds: string[]
        email: string
        employeeCountRange: string | null
      }
    }
    expect(callArg.data.activityIds).toEqual(['22222222-2222-4222-8222-222222222201'])
    expect(callArg.data.productIds).toEqual([
      '33333333-3333-4333-8333-333333333302',
      '33333333-3333-4333-8333-333333333301',
    ])
    expect(callArg.data.email).toBe('ops@apex.example')
    expect(callArg.data.employeeCountRange).toBe('11-50')
    expect(screen.getByText('BW-REQ-20261203-ABCDEF')).toBeInTheDocument()
  })
})
