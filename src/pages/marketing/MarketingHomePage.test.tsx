import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { paths } from '@/app/routes/paths'
import { AuthContext, type AuthContextValue, type AuthStatus } from '@/features/auth/auth-context'
import * as supabaseClientModule from '@/lib/supabase/client'

import { MarketingHomePage } from './MarketingHomePage'
import { PricingPage } from './PricingPage'

function authValue(status: AuthStatus): AuthContextValue {
  return {
    status,
    session: null,
    user: status === 'authenticated' ? ({ id: 'user-1' } as AuthContextValue['user']) : null,
    isRecoverySession: false,
    signOut: () => Promise.resolve(),
  }
}

function renderMarketingHome(status: AuthStatus = 'unauthenticated') {
  return render(
    <AuthContext.Provider value={authValue(status)}>
      <MemoryRouter initialEntries={['/']}>
        <MarketingHomePage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('MarketingHomePage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders exactly one H1 with the hero headline', () => {
    renderMarketingHome()

    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent('Run your entire rental business from one place.')
  })

  it('links "Start your agency" to the real sign-up route for a signed-out visitor', () => {
    renderMarketingHome('unauthenticated')

    const ctas = screen.getAllByRole('link', { name: 'Start your agency' })
    expect(ctas.length).toBeGreaterThan(0)
    for (const cta of ctas) {
      expect(cta).toHaveAttribute('href', paths.signUp)
    }
  })

  it('links "Sign in" to the sign-in route', () => {
    renderMarketingHome()

    const signInLinks = screen.getAllByRole('link', { name: 'Sign in' })
    expect(signInLinks.length).toBeGreaterThan(0)
    for (const link of signInLinks) {
      expect(link).toHaveAttribute('href', paths.signIn)
    }
  })

  it('offers "Open dashboard" instead of running sign-up again if reached while authenticated', () => {
    // Routing does not allow this today (RequireAuth only renders this page
    // for a signed-out visitor), but the CTA stays safe if that ever changes:
    // it must never re-run sign-up and risk provisioning a second agency.
    renderMarketingHome('authenticated')

    expect(screen.queryByRole('link', { name: 'Start your agency' })).not.toBeInTheDocument()
    const dashboardLinks = screen.getAllByRole('link', { name: 'Open dashboard' })
    expect(dashboardLinks.length).toBeGreaterThan(0)
    for (const link of dashboardLinks) {
      expect(link).toHaveAttribute('href', paths.overview)
    }
  })

  it('keeps creator attribution confined to the footer', () => {
    renderMarketingHome()

    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByText(/by ZKQY Technologies/i)).toBeInTheDocument()

    const main = screen.getByRole('main')
    expect(within(main).queryByText(/ZKQY Technologies/i)).not.toBeInTheDocument()
  })

  it('gives the footer a real "Create agency account" link alongside sign in', () => {
    renderMarketingHome()

    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByRole('link', { name: 'Create agency account' })).toHaveAttribute(
      'href',
      paths.signUp,
    )
  })

  it('links Pricing in the header to /pricing', () => {
    renderMarketingHome()

    const header = screen.getByRole('banner')
    expect(within(header).getByRole('link', { name: 'Pricing' })).toHaveAttribute(
      'href',
      paths.pricing,
    )
  })

  it('toggles frequently asked questions on the homepage', async () => {
    const user = userEvent.setup()
    renderMarketingHome()

    const firstQuestion = screen.getByRole('button', {
      name: /How does Ztrack prevent double bookings/i,
    })
    expect(firstQuestion).toHaveAttribute('aria-expanded', 'true')

    const secondQuestion = screen.getByRole('button', {
      name: /Are security deposits counted as rental revenue/i,
    })
    expect(secondQuestion).toHaveAttribute('aria-expanded', 'false')

    await user.click(secondQuestion)
    expect(secondQuestion).toHaveAttribute('aria-expanded', 'true')
    expect(firstQuestion).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows the 8 core platform modules in the feature grid', () => {
    renderMarketingHome()

    const featuresSection = document.getElementById('features')
    expect(featuresSection).not.toBeNull()
    expect(within(featuresSection!).getAllByRole('listitem')).toHaveLength(8)
  })

  it('opens the demo booking modal from the hero and submits client details', async () => {
    const user = userEvent.setup()
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null })
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>)

    renderMarketingHome()

    expect(screen.queryByText('Vehicle rental workspace')).not.toBeInTheDocument()
    expect(screen.queryByText('Conflict-free bookings')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Book a demo/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/Full name/i), 'Rohan Mehta')
    await user.type(screen.getByLabelText(/Work email/i), 'rohan@mehtarentals.in')
    await user.type(screen.getByLabelText(/Phone \/ WhatsApp/i), '+91 98200 11223')
    await user.type(screen.getByLabelText(/Agency \/ company name/i), 'Mehta Fleet Rentals')
    await user.selectOptions(screen.getByLabelText(/Fleet size/i), '11-30')

    await user.click(screen.getByRole('button', { name: 'Request demo' }))

    expect(rpc).toHaveBeenCalledWith('submit_demo_request', {
      p_full_name: 'Rohan Mehta',
      p_email: 'rohan@mehtarentals.in',
      p_phone: '+91 98200 11223',
      p_company_name: 'Mehta Fleet Rentals',
      p_fleet_size: '11-30',
      p_notes: null,
    })
    expect(await screen.findByText('Demo request received')).toBeInTheDocument()
  })
})

describe('PricingPage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lists INR plans, switches billing interval, and toggles plan FAQs', async () => {
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
    } as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>)

    const user = userEvent.setup()
    render(
      <AuthContext.Provider value={authValue('unauthenticated')}>
        <MemoryRouter initialEntries={[paths.pricing]}>
          <PricingPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Simple plans built for every fleet size.',
    )
    expect(screen.getByText('Starter')).toBeInTheDocument()
    expect(screen.getByText('Growth')).toBeInTheDocument()
    expect(screen.getByText('Scale')).toBeInTheDocument()
    expect(screen.getByText('₹1,999')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Monthly' }))
    expect(screen.getByText('₹2,499')).toBeInTheDocument()

    const firstBillingFaq = screen.getByRole('button', {
      name: /Can we start on the Free plan without a card/i,
    })
    const secondBillingFaq = screen.getByRole('button', {
      name: /Are there per-contract or per-driver fees/i,
    })
    expect(firstBillingFaq).toHaveAttribute('aria-expanded', 'true')
    expect(secondBillingFaq).toHaveAttribute('aria-expanded', 'false')

    await user.click(secondBillingFaq)
    expect(secondBillingFaq).toHaveAttribute('aria-expanded', 'true')
    expect(firstBillingFaq).toHaveAttribute('aria-expanded', 'false')

    expect(
      within(screen.getByRole('contentinfo')).getByText(/by ZKQY Technologies/i),
    ).toBeInTheDocument()
  })

  it('renders live admin-configured plans, trial badges, and features from public_pricing_plans', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'p-free',
          name: 'Desk Free',
          description: 'Entry desk',
          amount_minor: 0,
          currency: 'INR',
          billing_interval: 'month',
          interval_count: 1,
          trial_days: 0,
          badge_text: null,
          is_highlighted: false,
          is_default: true,
          sort_order: 0,
          features: ['Up to 3 vehicles'],
          limits: { max_vehicles: 3, max_team_members: 2 },
        },
        {
          id: 'p-pro',
          name: 'Enterprise Yearly',
          description: 'Full suite',
          amount_minor: 3600000,
          currency: 'INR',
          billing_interval: 'year',
          interval_count: 1,
          trial_days: 14,
          badge_text: 'Best value',
          is_highlighted: true,
          is_default: false,
          sort_order: 1,
          features: ['Live GPS adapters', 'Unlimited branches'],
          limits: {},
        },
      ],
      error: null,
    })
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>)

    render(
      <AuthContext.Provider value={authValue('unauthenticated')}>
        <MemoryRouter initialEntries={[paths.pricing]}>
          <PricingPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(await screen.findByText('Enterprise Yearly')).toBeInTheDocument()
    expect(screen.getByText('14-day free trial')).toBeInTheDocument()
    expect(screen.getByText('Best value')).toBeInTheDocument()
    expect(screen.getByText('Live GPS adapters')).toBeInTheDocument()
  })
})
