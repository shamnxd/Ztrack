import { useEffect } from 'react'

import { getAppName } from '@/lib/config/env'

import {
  buildStructuredDataGraph,
  getPublicSeoConfig,
  normalizeSiteUrl,
  type PublicSeoRouteId,
} from './metadata'

export type DocumentSeoOptions =
  | {
      readonly publicRoute: PublicSeoRouteId
    }
  | {
      readonly title: string
      readonly description?: string
      readonly noIndex?: boolean
      readonly canonicalPath?: string | null
    }

function resolveRuntimeSiteUrl(): string {
  const configured = (import.meta.env.VITE_SITE_URL as string | undefined)?.trim()
  if (configured) return normalizeSiteUrl(configured)
  if (typeof window !== 'undefined' && window.location?.origin) {
    return normalizeSiteUrl(window.location.origin)
  }
  return normalizeSiteUrl()
}

function upsertMeta(selector: string, attrs: Record<string, string>, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(selector)
  if (!element) {
    element = document.createElement('meta')
    for (const [key, value] of Object.entries(attrs)) {
      element.setAttribute(key, value)
    }
    document.head.appendChild(element)
  }
  element.setAttribute('content', content)
}

function removeMeta(selector: string): void {
  document.head.querySelector(selector)?.remove()
}

function upsertCanonical(href: string | null): void {
  const existing = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!href) {
    existing?.remove()
    return
  }
  if (existing) {
    existing.setAttribute('href', href)
    return
  }
  const link = document.createElement('link')
  link.setAttribute('rel', 'canonical')
  link.setAttribute('href', href)
  document.head.appendChild(link)
}

function setStructuredData(graph: Record<string, unknown> | null): void {
  const selector = 'script[data-ztrack-seo="jsonld"]'
  const existing = document.head.querySelector<HTMLScriptElement>(selector)
  if (!graph) {
    existing?.remove()
    return
  }
  const script = existing ?? document.createElement('script')
  script.type = 'application/ld+json'
  script.setAttribute('data-ztrack-seo', 'jsonld')
  script.textContent = JSON.stringify(graph)
  if (!existing) {
    document.head.appendChild(script)
  }
}

/**
 * Synchronizes document title, meta tags, canonical link, robots directive,
 * Open Graph / Twitter metadata, and JSON-LD structured data on SPA navigation.
 */
export function useDocumentSeo(options: DocumentSeoOptions): void {
  const publicRoute = 'publicRoute' in options ? options.publicRoute : null
  const customTitle = 'title' in options ? options.title : ''
  const customDescription = 'description' in options ? options.description : undefined
  const noIndex = 'noIndex' in options ? (options.noIndex ?? true) : false
  const canonicalPath = 'canonicalPath' in options ? (options.canonicalPath ?? null) : null

  useEffect(() => {
    if (typeof document === 'undefined') return

    const appName = getAppName()
    const siteUrl = resolveRuntimeSiteUrl()
    const ogImageUrl = `${siteUrl}/og-image.jpg`

    if (publicRoute) {
      const config = getPublicSeoConfig(publicRoute, { appName, siteUrl })
      const canonical = config.path === '/' ? `${siteUrl}/` : `${siteUrl}${config.path}`

      document.title = config.title
      upsertMeta('meta[name="description"]', { name: 'description' }, config.description)
      upsertMeta('meta[name="keywords"]', { name: 'keywords' }, config.keywords.join(', '))
      upsertMeta('meta[name="robots"]', { name: 'robots' }, config.robots)
      upsertCanonical(canonical)

      upsertMeta('meta[property="og:type"]', { property: 'og:type' }, config.ogType)
      upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name' }, appName)
      upsertMeta('meta[property="og:title"]', { property: 'og:title' }, config.title)
      upsertMeta(
        'meta[property="og:description"]',
        { property: 'og:description' },
        config.description,
      )
      upsertMeta('meta[property="og:url"]', { property: 'og:url' }, canonical)
      upsertMeta('meta[property="og:image"]', { property: 'og:image' }, ogImageUrl)
      upsertMeta(
        'meta[property="og:image:alt"]',
        { property: 'og:image:alt' },
        `${appName} — Vehicle Rental Management Software`,
      )

      upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card' }, 'summary_large_image')
      upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, config.title)
      upsertMeta(
        'meta[name="twitter:description"]',
        { name: 'twitter:description' },
        config.description,
      )
      upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image' }, ogImageUrl)

      setStructuredData(buildStructuredDataGraph(publicRoute, { appName, siteUrl }))
      return
    }

    document.title = customTitle.includes(appName) ? customTitle : `${customTitle} · ${appName}`
    if (customDescription) {
      upsertMeta('meta[name="description"]', { name: 'description' }, customDescription)
    }
    upsertMeta(
      'meta[name="robots"]',
      { name: 'robots' },
      noIndex ? 'noindex, nofollow' : 'index, follow',
    )
    removeMeta('meta[name="keywords"]')
    upsertCanonical(
      canonicalPath
        ? `${siteUrl}${canonicalPath.startsWith('/') ? canonicalPath : `/${canonicalPath}`}`
        : null,
    )
    setStructuredData(null)
  }, [publicRoute, customTitle, customDescription, noIndex, canonicalPath])
}
