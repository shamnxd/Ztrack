/// <reference types="vitest/config" />
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'

import packageJson from './package.json' with { type: 'json' }

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

import { PRODUCT_BRAND } from './src/lib/config/brand.ts'
import {
  buildLlmsTxt,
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

function buildPreconnectTags(supabaseUrl?: string): string {
  const trimmed = supabaseUrl?.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    const origin = escapeHtmlAttr(parsed.origin)
    return `<link rel="preconnect" href="${origin}" crossorigin />\n    <link rel="dns-prefetch" href="${origin}" />`
  } catch {
    return ''
  }
}

function loadInlineThemeInit(rootDir: string): { code: string; cspHash: string } | null {
  const themeInitPath = path.resolve(rootDir, 'public/theme-init.js')
  if (!fs.existsSync(themeInitPath)) return null
  const code = fs.readFileSync(themeInitPath, 'utf8').trim().replaceAll('</script>', '<\\/script>')
  if (!code) return null
  const digest = createHash('sha256').update(code, 'utf8').digest('base64')
  return { code, cspHash: `'sha256-${digest}'` }
}

/**
 * Fills build-time brand/SEO metadata in `index.html`, generates static
 * route-specific HTML (`pricing.html`) for crawlers & link-preview bots, and
 * emits `sitemap.xml` and `llms.txt` (and updates `robots.txt` if `VITE_SITE_URL` is custom).
 */
function ztrackSeoPlugin(appName: string, siteUrl: string, supabaseUrl?: string): Plugin {
  const preconnectTags = buildPreconnectTags(supabaseUrl)
  const llmsTxtContent = buildLlmsTxt({ appName, siteUrl })
  let resolvedRoot = process.cwd()
  return {
    name: 'ztrack-seo-html',
    enforce: 'pre',
    configResolved(config) {
      resolvedRoot = config.root
    },
    configureServer(server) {
      server.middlewares.use('/llms.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
        res.end(llmsTxtContent)
      })
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const inlineTheme = loadInlineThemeInit(resolvedRoot)
        const withTheme = inlineTheme
          ? html.replace(
              '<script src="/theme-init.js"></script>',
              `<script>${inlineTheme.code}</script>`,
            )
          : html
        return withTheme
          .replaceAll('%VITE_APP_NAME%', appName)
          .replaceAll('%VITE_SITE_URL%', siteUrl)
          .replaceAll('%ZTRACK_PRECONNECT%', preconnectTags)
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
      this.emitFile({
        type: 'asset',
        fileName: 'llms.txt',
        source: llmsTxtContent,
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

      const inlineTheme = loadInlineThemeInit(resolvedRoot)
      const htaccessPath = path.join(outDir, '.htaccess')
      if (inlineTheme && fs.existsSync(htaccessPath)) {
        const htaccess = fs.readFileSync(htaccessPath, 'utf8')
        if (!htaccess.includes(inlineTheme.cspHash)) {
          const updated = htaccess.replace(
            "script-src 'self' ",
            `script-src 'self' ${inlineTheme.cspHash} `,
          )
          fs.writeFileSync(htaccessPath, updated, 'utf8')
        }
      }
    },
  }
}

/**
 * Replaces `%VITE_APP_NAME%` in `index.html` and `manifest.webmanifest`, and injects
 * the built app-shell precache list + deterministic version into `dist/sw.js` so
 * the PWA installs cleanly and invalidates stale caches across deploys.
 */
function pwaAssetsPlugin(appName: string, version: string): Plugin {
  const entryAssets = new Set<string>([
    '/',
    '/index.html',
    '/manifest.webmanifest',
    '/favicon.svg',
    '/apple-touch-icon.png',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
  ])
  let resolvedOutDir = 'dist'
  let resolvedRoot = process.cwd()
  let builtOrderedAssets: string[] = []
  let builtCacheVersion = `ztrack-pwa-v${version}`

  return {
    name: 'ztrack-pwa-assets',
    configResolved(config) {
      resolvedRoot = config.root
      resolvedOutDir = path.resolve(config.root, config.build.outDir)
    },
    transformIndexHtml(html) {
      return html.replaceAll('%VITE_APP_NAME%', appName)
    },
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_req, res, next) => {
        try {
          const raw = fs.readFileSync(
            path.resolve(resolvedRoot, 'public/manifest.webmanifest'),
            'utf8',
          )
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
          res.end(raw.replaceAll('%VITE_APP_NAME%', appName))
        } catch {
          next()
        }
      })
    },
    generateBundle(_options, bundle) {
      const precache = new Set(entryAssets)
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'chunk' && (chunk.isEntry || fileName.endsWith('.css'))) {
          precache.add(`/${fileName}`)
        } else if (
          chunk.type === 'asset' &&
          fileName.startsWith('assets/') &&
          (fileName.endsWith('.css') || fileName.endsWith('.webp'))
        ) {
          precache.add(`/${fileName}`)
        }
      }

      builtOrderedAssets = Array.from(precache).sort()
      const digest = createHash('sha256')
        .update(`${version}:${builtOrderedAssets.join(',')}`)
        .digest('hex')
        .slice(0, 10)
      builtCacheVersion = `ztrack-pwa-v${version}-${digest}`
    },
    closeBundle() {
      if (builtOrderedAssets.length === 0) return

      const manifestRaw = fs.readFileSync(
        path.resolve(resolvedRoot, 'public/manifest.webmanifest'),
        'utf8',
      )
      fs.writeFileSync(
        path.resolve(resolvedOutDir, 'manifest.webmanifest'),
        manifestRaw.replaceAll('%VITE_APP_NAME%', appName),
        'utf8',
      )

      const swRaw = fs.readFileSync(path.resolve(resolvedRoot, 'public/sw.js'), 'utf8')
      const swBuilt = swRaw
        .replace("'__ZTRACK_SW_VERSION__'", JSON.stringify(builtCacheVersion))
        .replace("['__ZTRACK_PRECACHE_URLS__']", JSON.stringify(builtOrderedAssets))
      fs.writeFileSync(path.resolve(resolvedOutDir, 'sw.js'), swBuilt, 'utf8')
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const appName = env.VITE_APP_NAME || PRODUCT_BRAND.name
  const siteUrl = normalizeSiteUrl(env.VITE_SITE_URL)

  return {
    plugins: [
      react(),
      tailwindcss(),
      ztrackSeoPlugin(appName, siteUrl, env.VITE_SUPABASE_URL),
      pwaAssetsPlugin(appName, packageJson.version),
    ],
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
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-supabase',
                test: /[\\/]node_modules[\\/]@supabase[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-query',
                test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-i18n',
                test: /[\\/]node_modules[\\/](i18next|react-i18next)[\\/]/,
                priority: 15,
              },
              {
                name: 'vendor-ui',
                test: /[\\/]node_modules[\\/](@radix-ui|lucide-react|clsx|tailwind-merge)[\\/]/,
                priority: 15,
              },
            ],
          },
        },
      },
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
