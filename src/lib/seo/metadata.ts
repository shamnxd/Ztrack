import { PRODUCT_BRAND } from '../config/brand'
import { HOMEPAGE_FAQS, type MarketingFaqItem, PRICING_FAQS } from '../../pages/marketing/faq-data'

export const DEFAULT_SITE_URL = 'https://ztrack.zkqy.in'

export type PublicSeoRouteId = 'home' | 'pricing'

export interface PublicSeoPageConfig {
  readonly id: PublicSeoRouteId
  readonly path: string
  readonly title: string
  readonly description: string
  readonly keywords: readonly string[]
  readonly ogType: 'website'
  readonly robots: 'index, follow'
  readonly changefreq: 'weekly' | 'monthly'
  readonly priority: string
  readonly faqs: readonly MarketingFaqItem[]
}

export function normalizeSiteUrl(rawUrl?: string | null): string {
  const trimmed = rawUrl?.trim()
  if (!trimmed) return DEFAULT_SITE_URL
  try {
    const parsed = new URL(trimmed)
    return parsed.origin
  } catch {
    return DEFAULT_SITE_URL
  }
}

export function getPublicSeoConfig(
  routeId: PublicSeoRouteId,
  options?: { appName?: string | null; siteUrl?: string | null },
): PublicSeoPageConfig {
  const appName = options?.appName?.trim() || PRODUCT_BRAND.name

  if (routeId === 'pricing') {
    return {
      id: 'pricing',
      path: '/pricing',
      title: `Pricing & Plans — ${appName} by ${PRODUCT_BRAND.creator} (ZKQY)`,
      description: `Compare monthly and annual SaaS pricing plans for ${appName} by ${PRODUCT_BRAND.creator} (ZKQY). Start free and scale fleet size, conflict-lock calendar, GST/VAT invoicing, financing, and GPS tracking.`,
      keywords: [
        `${appName} pricing`,
        `${appName} by ${PRODUCT_BRAND.creator}`,
        `ZKQY ${appName}`,
        'ZKQY',
        'ZKQY Technologies',
        'vehicle rental software pricing',
        'car rental management saas pricing',
        'fleet rental software plans',
        'car hire software free trial',
      ],
      ogType: 'website',
      robots: 'index, follow',
      changefreq: 'weekly',
      priority: '0.9',
      faqs: PRICING_FAQS,
    }
  }

  return {
    id: 'home',
    path: '/',
    title: `${appName} by ${PRODUCT_BRAND.creator} (ZKQY) — Vehicle Rental & Fleet Management Software`,
    description: `${appName} by ${PRODUCT_BRAND.creator} (ZKQY) helps car and vehicle rental agencies manage bookings without double-booking, signed rental contracts, deposits, GST/VAT invoices, expenses, financing, and live GPS tracking.`,
    keywords: [
      appName,
      `${appName} software`,
      `${appName} car rental`,
      `${appName} fleet management`,
      `${appName} by ${PRODUCT_BRAND.creator}`,
      'ZKQY',
      'ZKQY Technologies',
      `ZKQY ${appName}`,
      'vehicle rental management software',
      'car rental management system',
      'fleet rental software',
      'car hire software',
      'rental contract and billing software',
      'fleet compliance and gps tracking',
    ],
    ogType: 'website',
    robots: 'index, follow',
    changefreq: 'weekly',
    priority: '1.0',
    faqs: HOMEPAGE_FAQS,
  }
}

export function buildStructuredDataGraph(
  routeId: PublicSeoRouteId,
  options?: { appName?: string | null; siteUrl?: string | null },
): Record<string, unknown> {
  const appName = options?.appName?.trim() || PRODUCT_BRAND.name
  const siteUrl = normalizeSiteUrl(options?.siteUrl)
  const page = getPublicSeoConfig(routeId, { appName, siteUrl })
  const canonicalUrl = page.path === '/' ? `${siteUrl}/` : `${siteUrl}${page.path}`
  const ogImageUrl = `${siteUrl}/og-image.jpg`

  const organizationNode = {
    '@type': 'Organization',
    '@id': `${siteUrl}/#organization`,
    name: PRODUCT_BRAND.creator,
    alternateName: ['ZKQY', 'zkqy.in', `${PRODUCT_BRAND.creator} (${appName})`],
    url: PRODUCT_BRAND.creatorUrl,
    sameAs: [PRODUCT_BRAND.creatorUrl, `${siteUrl}/`],
    logo: {
      '@type': 'ImageObject',
      url: `${siteUrl}/ztrack-logo.webp`,
    },
  }

  const websiteNode = {
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    name: appName,
    alternateName: [
      `${appName} by ${PRODUCT_BRAND.creator}`,
      `${appName} by ZKQY`,
      `ZKQY ${appName}`,
      'ZKQY',
    ],
    url: `${siteUrl}/`,
    publisher: { '@id': `${siteUrl}/#organization` },
    creator: { '@id': `${siteUrl}/#organization` },
    inLanguage: 'en',
  }

  const softwareNode = {
    '@type': 'SoftwareApplication',
    '@id': `${siteUrl}/#software`,
    name: appName,
    alternateName: [`${appName} by ZKQY`, `ZKQY ${appName}`],
    applicationCategory: 'BusinessApplication',
    applicationSubCategory: 'Vehicle Rental Management SaaS',
    operatingSystem: 'Web',
    url: `${siteUrl}/`,
    image: ogImageUrl,
    description: page.description,
    brand: {
      '@type': 'Brand',
      name: appName,
    },
    creator: { '@id': `${siteUrl}/#organization` },
    publisher: { '@id': `${siteUrl}/#organization` },
    featureList: [
      'Conflict-free booking calendar & availability checks',
      'Digital rental contracts & PDF generation',
      'Customer & licensed driver KYC management',
      'Security deposit escrow & payment ledger separation',
      'GST / VAT tax invoicing & accounts payable',
      'Vehicle financing instalments & operating expense tracking',
      'Fleet maintenance & compliance expiry tracking',
      'Live GPS tracking integration & role-based workspace access',
    ],
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'INR',
      availability: 'https://schema.org/InStock',
      url: `${siteUrl}/pricing`,
    },
  }

  const faqNode = {
    '@type': 'FAQPage',
    '@id': `${canonicalUrl}#faq`,
    mainEntity: page.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  }

  if (routeId === 'pricing') {
    return {
      '@context': 'https://schema.org',
      '@graph': [
        organizationNode,
        websiteNode,
        {
          '@type': 'WebPage',
          '@id': canonicalUrl,
          url: canonicalUrl,
          name: page.title,
          description: page.description,
          isPartOf: { '@id': `${siteUrl}/#website` },
          about: { '@id': `${siteUrl}/#software` },
          inLanguage: 'en',
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: appName,
              item: `${siteUrl}/`,
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: 'Pricing',
              item: canonicalUrl,
            },
          ],
        },
        faqNode,
      ],
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationNode,
      websiteNode,
      softwareNode,
      {
        '@type': 'WebPage',
        '@id': canonicalUrl,
        url: canonicalUrl,
        name: page.title,
        description: page.description,
        isPartOf: { '@id': `${siteUrl}/#website` },
        about: { '@id': `${siteUrl}/#software` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: ogImageUrl,
        },
        inLanguage: 'en',
      },
      faqNode,
    ],
  }
}

export function buildNoscriptFallbackHtml(
  routeId: PublicSeoRouteId,
  options?: { appName?: string | null },
): string {
  const appName = options?.appName?.trim() || PRODUCT_BRAND.name
  const config = getPublicSeoConfig(routeId, { appName })
  const faqItems = config.faqs
    .map((faq) => `<dt>${escapeHtml(faq.question)}</dt><dd>${escapeHtml(faq.answer)}</dd>`)
    .join('')

  if (routeId === 'pricing') {
    return `<noscript><main><h1>Simple plans built for every fleet size.</h1><p>${escapeHtml(config.description)}</p><dl>${faqItems}</dl><p><a href="/">Overview</a> · <a href="/sign-up">Create agency account</a> · <a href="/sign-in">Sign in</a></p></main></noscript>`
  }

  return `<noscript><main><h1>Run your entire rental business from one place.</h1><p>${escapeHtml(config.description)}</p><ul><li>Rentals &amp; contracts — bookings, PDF agreements, inspections, and returns.</li><li>Calendar timeline — conflict-free fleet scheduling.</li><li>Vehicles &amp; compliance — availability, service logs, insurance &amp; RC expiry alerts.</li><li>Customers &amp; drivers — renter profiles, licences, and co-drivers.</li><li>Payments &amp; deposits — separate escrow tracking from rental revenue.</li><li>Expenses &amp; financing — running costs vs lender instalments.</li><li>Operating reports &amp; GST summary.</li><li>GPS &amp; role-based team access.</li></ul><dl>${faqItems}</dl><p><a href="/pricing">Pricing</a> · <a href="/sign-up">Create agency account</a> · <a href="/sign-in">Sign in</a></p></main></noscript>`
}

export function buildLlmsTxt(options?: {
  appName?: string | null
  siteUrl?: string | null
}): string {
  const appName = options?.appName?.trim() || PRODUCT_BRAND.name
  const siteUrl = normalizeSiteUrl(options?.siteUrl)
  const home = getPublicSeoConfig('home', { appName, siteUrl })

  return [
    `# ${appName} by ${PRODUCT_BRAND.creator}`,
    '',
    `> ${home.description}`,
    '',
    `${appName} is built by [${PRODUCT_BRAND.creator} (ZKQY)](${PRODUCT_BRAND.creatorUrl}) to run vehicle rental operations—preventing double-bookings, issuing bilingual rental agreements and invoices, separating customer deposits from revenue, tracking vehicle financing and operating expenses, and monitoring live GPS fleets.`,
    '',
    '## Public Pages',
    '',
    `- [${appName} — Vehicle Rental & Fleet Management Software](${siteUrl}/): Product overview, capabilities, workflow summary, and FAQ.`,
    `- [${appName} Pricing & Plans](${siteUrl}/pricing): Monthly and annual SaaS plans for rental agencies of every fleet size.`,
    `- [${PRODUCT_BRAND.creator} (ZKQY)](${PRODUCT_BRAND.creatorUrl}): Publisher and creator of ${appName}.`,
    '',
    '## Key Capabilities',
    '',
    '- Conflict-locked booking calendar that prevents double-booking a vehicle.',
    '- Digital & printable PDF rental agreements (including bilingual Arabic & English templates) and payment receipts.',
    '- Vehicle fleet availability, maintenance records, non-revenue movements, compliance reminders, and GPS tracking.',
    '- Customer KYC profiles, licensed drivers, accounts payable, tax invoices/credit notes, tolls/fines, expenses, and vehicle financing.',
    '- Multi-tenant agency workspace with role-based team permissions and multilingual support.',
    '',
    '## Access Notes',
    '',
    `- Only [${appName} Home](${siteUrl}/) and [${appName} Pricing](${siteUrl}/pricing) are public.`,
    '- Signed-in agency workspaces, customer records, agreements, and admin routes require authentication and are disallowed in robots.txt.',
    '',
  ].join('\n')
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
