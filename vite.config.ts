/// <reference types="vitest/config" />
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'

import packageJson from './package.json' with { type: 'json' }

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

import { PRODUCT_BRAND } from './src/lib/config/brand.ts'
import {
  buildNoscriptFallbackHtml,
  buildStructuredDataGraph,
  getPublicSeoConfig,
  normalizeSiteUrl,
  type PublicSeoRouteId,
} from './src/lib/seo/metadata.ts'

function escapeHtmlAttr(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
}

function renderJsonLdScript(routeId: PublicSeoRouteId, appName: string, siteUrl: string): string {
  const payload = JSON.stringify(
    buildStructuredDataGraph(routeId, { appName, siteUrl }),
  ).replaceAll('</script>', '<\\/script>')
  return `<script type="application/ld+json" data-ztrack-seo="jsonld">${payload}</script>`
}

function buildSitemapXml(appName: string, siteUrl: string): string {
  const today = new Date().toISOString().slice(0, 10)
  const pages = (['home', 'pricing'] as const).map((id) =>
    getPublicSeoConfig(id, { appName, siteUrl }),
  )
  const urls = pages
    .map((page) => {
      const loc = page.path === '/' ? `${siteUrl}/` : `${siteUrl}${page.path}`
      return [
        '  <url>',
        `    <loc>${escapeHtmlAttr(loc)}</loc>`,
        `    <lastmod>${today}</lastmod>`,
        `    <changefreq>${page.changefreq}</changefreq>`,
        `    <priority>${page.priority}</priority>`,
        '  </url>',
      ].join('\n')
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

function rewriteHtmlForRoute(
  homeHtml: string,
  routeId: PublicSeoRouteId,
  appName: string,
  siteUrl: string,
): string {
  if (routeId === 'home') return homeHtml

  const home = getPublicSeoConfig('home', { appName, siteUrl })
  const target = getPublicSeoConfig(routeId, { appName, siteUrl })
  const targetCanonical = target.path === '/' ? `${siteUrl}/` : `${siteUrl}${target.path}`
  const homeCanonical = `${siteUrl}/`

  return homeHtml
    .replace(`<title>${home.title}</title>`, `<title>${target.title}</title>`)
    .replaceAll(
      `content="${escapeHtmlAttr(home.title)}"`,
      `content="${escapeHtmlAttr(target.title)}"`,
    )
    .replaceAll(
      `content="${escapeHtmlAttr(home.description)}"`,
      `content="${escapeHtmlAttr(target.description)}"`,
    )
    .replace(
      `content="${escapeHtmlAttr(home.keywords.join(', '))}"`,
      `content="${escapeHtmlAttr(target.keywords.join(', '))}"`,
    )
    .replace(`href="${escapeHtmlAttr(homeCanonical)}"`, `href="${escapeHtmlAttr(targetCanonical)}"`)
    .replace(
      `<meta property="og:url" content="${escapeHtmlAttr(homeCanonical)}"`,
      `<meta property="og:url" content="${escapeHtmlAttr(targetCanonical)}"`,
    )
    .replace(
      renderJsonLdScript('home', appName, siteUrl),
      renderJsonLdScript(routeId, appName, siteUrl),
    )
    .replace(
      buildNoscriptFallbackHtml('home', { appName }),
      buildNoscriptFallbackHtml(routeId, { appName }),
    )
}

/**
 * Fills build-time brand/SEO metadata in `index.html`, generates static
 * route-specific HTML (`pricing.html`) for crawlers & link-preview bots, and
 * emits `sitemap.xml` (and updates `robots.txt` if `VITE_SITE_URL` is custom).
 */
function ztrackSeoPlugin(appName: string, siteUrl: string): Plugin {
  return {
    name: 'ztrack-seo-html',
    enforce: 'pre',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html
          .replaceAll('%VITE_APP_NAME%', appName)
          .replaceAll('%VITE_SITE_URL%', siteUrl)
          .replaceAll('%ZTRACK_SEO_JSONLD%', renderJsonLdScript('home', appName, siteUrl))
          .replaceAll('%ZTRACK_SEO_NOSCRIPT%', buildNoscriptFallbackHtml('home', { appName }))
      },
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: buildSitemapXml(appName, siteUrl),
      })
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir ?? path.resolve(process.cwd(), 'dist')
      const indexPath = path.join(outDir, 'index.html')
      if (fs.existsSync(indexPath)) {
        const homeHtml = fs.readFileSync(indexPath, 'utf8')
        const pricingHtml = rewriteHtmlForRoute(homeHtml, 'pricing', appName, siteUrl)
        fs.writeFileSync(path.join(outDir, 'pricing.html'), pricingHtml, 'utf8')
      }

      const robotsPath = path.join(outDir, 'robots.txt')
      if (fs.existsSync(robotsPath)) {
        const robots = fs
          .readFileSync(robotsPath, 'utf8')
          .replace(
            /Sitemap:\s*https:\/\/ztrack\.zkqy\.in\/sitemap\.xml/i,
            `Sitemap: ${siteUrl}/sitemap.xml`,
          )
        fs.writeFileSync(robotsPath, robots, 'utf8')
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const appName = env.VITE_APP_NAME || PRODUCT_BRAND.name
  const siteUrl = normalizeSiteUrl(env.VITE_SITE_URL)

  return {
    plugins: [react(), tailwindcss(), ztrackSeoPlugin(appName, siteUrl)],
    /*
     * The version the About panel shows, taken from package.json at build time.
     *
     * Inlined as a constant rather than imported: importing the manifest would put
     * the whole dependency list in the browser bundle to display one string, and
     * declaring the version a second time in source would let the two drift until
     * the product told somebody the wrong one.
     */
    define: {
      __APP_VERSION__: JSON.stringify(packageJson.version),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      strictPort: false,
    },
    build: {
      // Production serves the built `dist/` directory as static assets.
      outDir: 'dist',
      /*
       * No source maps in the production bundle.
       *
       * Nothing consumes them: there is no error-monitoring service on this
       * deployment, so the only reader would be somebody with the site open in
       * developer tools. What they would get is the entire annotated source —
       * including the comments that explain where each authorization boundary is
       * and why. That is a reconnaissance aid, not a debugging aid, and it also
       * roughly triples what has to be uploaded.
       *
       * `vite dev` is unaffected: the dev server always serves maps, whatever
       * this says. Set it back to true (or 'hidden', which emits the files
       * without advertising them) only alongside something that actually reads
       * them.
       */
      sourcemap: false,
      target: 'es2022',
      // Routes are lazy-loaded, so the entry chunk is the unavoidable runtime:
      // React, the router, TanStack Query and the Supabase client. It sits just
      // above the 500 kB default (~147 kB gzipped); raising the threshold keeps
      // the warning meaningful instead of firing on every build.
      //
      // One chunk exceeds it on purpose: @react-pdf's renderer, at roughly 1.3 MB.
      // It is imported dynamically and only when somebody actually produces a
      // contract PDF, so nobody downloads a PDF engine to look at a list. The
      // warning is expected for that chunk and for no other.
      chunkSizeWarningLimit: 600,
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      css: false,
      include: ['src/**/*.{test,spec}.{ts,tsx}', 'supabase/tests/**/*.test.ts'],
      // Schema tests boot a real PostgreSQL (WASM) instance and apply every migration.
      testTimeout: 30_000,
      hookTimeout: 180_000,
      restoreMocks: true,
    },
  }
})
