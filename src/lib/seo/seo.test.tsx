import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import * as supabaseClientModule from '@/lib/supabase/client'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { MarketingHomePage } from '@/pages/marketing/MarketingHomePage'
import { PricingPage } from '@/pages/marketing/PricingPage'
import { HOMEPAGE_FAQS, PRICING_FAQS } from '@/pages/marketing/faq-data'

import {
  buildLlmsTxt,
  buildNoscriptFallbackHtml,
  buildStructuredDataGraph,
  getPublicSeoConfig,
} from './metadata'

function unauthenticatedContext(): AuthContextValue {
  return {
    status: 'unauthenticated',
    session: null,
    user: null,
    isRecoverySession: false,
    signOut: () => Promise.resolve(),
  }
}

describe('SEO metadata & structured data', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.head.innerHTML = ''
    document.title = ''
  })

  it('builds complete JSON-LD graphs matching homepage and pricing FAQs', () => {
    const homeGraph = buildStructuredDataGraph('home', {
      appName: 'Ztrack',
      siteUrl: 'https://ztrack.zkqy.in',
    })['@graph'] as Array<Record<string, unknown>>

    const homeTypes = homeGraph.map((node) => node['@type'])
    expect(homeTypes).toEqual(
      expect.arrayContaining([
        'Organization',
        'WebSite',
        'SoftwareApplication',
        'WebPage',
        'FAQPage',
      ]),
    )
    const homeFaq = homeGraph.find((node) => node['@type'] === 'FAQPage') as {
      mainEntity: unknown[]
    }
    expect(homeFaq.mainEntity).toHaveLength(HOMEPAGE_FAQS.length)

    const pricingGraph = buildStructuredDataGraph('pricing', {
      appName: 'Ztrack',
      siteUrl: 'https://ztrack.zkqy.in',
    })['@graph'] as Array<Record<string, unknown>>
    expect(pricingGraph.map((node) => node['@type'])).toEqual(
      expect.arrayContaining(['BreadcrumbList', 'WebPage', 'FAQPage']),
    )
    const pricingFaq = pricingGraph.find((node) => node['@type'] === 'FAQPage') as {
      mainEntity: unknown[]
    }
    expect(pricingFaq.mainEntity).toHaveLength(PRICING_FAQS.length)

    const cfg = getPublicSeoConfig('pricing')
    expect(cfg.path).toBe('/pricing')
    expect(cfg.robots).toBe('index, follow')
    expect(buildNoscriptFallbackHtml('home')).toContain('Run your entire rental business')
    expect(buildNoscriptFallbackHtml('pricing')).toContain(
      'Simple plans built for every fleet size',
    )

    const orgNode = homeGraph.find((node) => node['@type'] === 'Organization') as {
      name: string
      alternateName?: string[]
    }
    expect(orgNode.name).toBe('ZKQY Technologies')
    expect(orgNode.alternateName).toContain('ZKQY')

    const websiteNode = homeGraph.find((node) => node['@type'] === 'WebSite') as {
      name: string
      alternateName?: string[]
    }
    expect(websiteNode.name).toBe('Ztrack')
    expect(websiteNode.alternateName).toEqual(
      expect.arrayContaining(['Ztrack by ZKQY', 'ZKQY Ztrack', 'ZKQY']),
    )

    const llms = buildLlmsTxt({ appName: 'Ztrack', siteUrl: 'https://ztrack.zkqy.in' })
    expect(llms).toMatch(/^# Ztrack by ZKQY Technologies/m)
    expect(llms).toContain('https://ztrack.zkqy.in/')
    expect(llms).toContain('https://ztrack.zkqy.in/pricing')
    expect(llms).toContain('https://zkqy.in')
    expect(llms).not.toContain('/admin')
    expect(llms).not.toContain('/rentals')
  })

  it('updates head tags and JSON-LD for public routes and enforces noindex on 404/private views', () => {
    vi.spyOn(supabaseClientModule, 'getSupabaseClient').mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
    } as unknown as ReturnType<typeof supabaseClientModule.getSupabaseClient>)

    const { rerender } = render(
      <AuthContext.Provider value={unauthenticatedContext()}>
        <MemoryRouter initialEntries={['/']}>
          <MarketingHomePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(document.title).toContain('Vehicle Rental & Fleet Management Software')
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'index, follow',
    )
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(
      /\/$/,
    )
    expect(
      document.head.querySelector('meta[property="og:image"]')?.getAttribute('content'),
    ).toMatch(/\/og-image\.jpg$/)
    const homeJsonLd = document.head.querySelector('script[data-ztrack-seo="jsonld"]')
    expect(homeJsonLd?.textContent).toContain('"SoftwareApplication"')

    rerender(
      <AuthContext.Provider value={unauthenticatedContext()}>
        <MemoryRouter initialEntries={['/pricing']}>
          <PricingPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(document.title).toContain('Pricing & Plans')
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(
      /\/pricing$/,
    )
    const pricingJsonLd = document.head.querySelector('script[data-ztrack-seo="jsonld"]')
    expect(pricingJsonLd?.textContent).toContain('"BreadcrumbList"')

    rerender(
      <MemoryRouter initialEntries={['/missing-page']}>
        <NotFoundPage />
      </MemoryRouter>,
    )

    expect(document.title).toContain('Page not found')
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
      'noindex, nofollow',
    )
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
    expect(document.head.querySelector('script[data-ztrack-seo="jsonld"]')).toBeNull()
  })
})
