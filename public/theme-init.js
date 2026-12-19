/* global window, document */
// Runs before the app so the first paint is already in the chosen mode & theme.
// Panels default to Ztrack light; public/auth pages always stay Ztrack light.
// Keep the storage keys and values in step with src/lib/theme/theme.ts.
;(function () {
  var alwaysLightRoutes = [
    '/pricing',
    '/sign-in',
    '/sign-up',
    '/forgot-password',
    '/confirm-email',
    '/accept-invite',
    '/welcome',
    '/admin-login',
    '/auth/',
  ]
  var path = window.location.pathname || '/'
  var forceLight = alwaysLightRoutes.some(function (prefix) {
    return path === prefix || path.indexOf(prefix) === 0
  })

  var themeColors = {
    default: { light: '#f2f2f7', dark: '#000000' },
    vivid: { light: '#f4f6fb', dark: '#0b0f17' },
    volt: { light: '#f3f4ef', dark: '#0b0c0e' },
    mono: { light: '#f7f7f8', dark: '#0c0c0e' },
  }

  var preference = 'light'
  var style = 'default'
  var ui = 'classic'
  if (!forceLight) {
    try {
      var stored = window.localStorage.getItem('ztrack.theme')
      if (stored === 'dark' || stored === 'light') preference = stored
      var storedStyle = window.localStorage.getItem('ztrack.theme-style')
      if (storedStyle && themeColors[storedStyle]) style = storedStyle
      var storedUi = window.localStorage.getItem('ztrack.ui')
      if (storedUi === 'v2') ui = 'v2'
    } catch {
      // Storage unavailable: keep defaults.
    }
  }

  var effectiveMode = !forceLight && preference === 'dark' ? 'dark' : 'light'
  var effectiveStyle = forceLight ? 'default' : style
  document.documentElement.dataset.theme = effectiveMode
  document.documentElement.dataset.themeStyle = effectiveStyle
  if (!forceLight && ui === 'v2') {
    document.documentElement.dataset.ui = 'v2'
  } else {
    delete document.documentElement.dataset.ui
  }
  var themeColor = document.querySelector('meta[name="theme-color"]')
  if (themeColor) themeColor.setAttribute('content', themeColors[effectiveStyle][effectiveMode])

  var supportedLocales = ['en', 'ar', 'fr', 'es', 'pt', 'de', 'hi']
  var rtlLocales = ['ar', 'he', 'fa', 'ur']
  var rtlTimeZones = {
    'Asia/Dubai': 'ar',
    'Asia/Muscat': 'ar',
    'Asia/Riyadh': 'ar',
    'Asia/Qatar': 'ar',
    'Asia/Kuwait': 'ar',
    'Asia/Bahrain': 'ar',
    'Asia/Baghdad': 'ar',
    'Asia/Aden': 'ar',
    'Asia/Damascus': 'ar',
    'Asia/Amman': 'ar',
    'Asia/Beirut': 'ar',
    'Africa/Cairo': 'ar',
    'Africa/Casablanca': 'ar',
    'Africa/Tunis': 'ar',
    'Africa/Algiers': 'ar',
    'Africa/Tripoli': 'ar',
    'Africa/Khartoum': 'ar',
  }
  var regionTzLocales = {
    'Europe/Paris': 'fr',
    'Europe/Brussels': 'fr',
    'Europe/Madrid': 'es',
    'America/Mexico_City': 'es',
    'America/Argentina/Buenos_Aires': 'es',
    'America/Bogota': 'es',
    'America/Santiago': 'es',
    'America/Lima': 'es',
    'Europe/Lisbon': 'pt',
    'America/Sao_Paulo': 'pt',
    'Europe/Berlin': 'de',
    'Europe/Vienna': 'de',
    'Europe/Zurich': 'de',
  }

  var activeLocale = null
  try {
    var search = window.location.search || ''
    var langMatch = /[?&]lang=([a-z]{2,3})/i.exec(search)
    if (langMatch && supportedLocales.indexOf(langMatch[1].toLowerCase()) !== -1) {
      activeLocale = langMatch[1].toLowerCase()
    }
    if (!activeLocale) {
      var storedLocale = window.localStorage.getItem('ztrack.locale')
      if (
        storedLocale &&
        storedLocale !== 'auto' &&
        supportedLocales.indexOf(storedLocale.toLowerCase()) !== -1
      ) {
        activeLocale = storedLocale.toLowerCase()
      }
    }
  } catch {
    // Storage unavailable: fall back to regional detection.
  }

  if (!activeLocale) {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (tz && rtlTimeZones[tz]) activeLocale = rtlTimeZones[tz]
      else if (tz && regionTzLocales[tz]) activeLocale = regionTzLocales[tz]
    } catch {
      // Ignore Intl lookup errors.
    }
  }

  if (!activeLocale && typeof navigator !== 'undefined' && navigator.language) {
    var navLang = navigator.language.toLowerCase().split(/[-_]/)[0]
    if (supportedLocales.indexOf(navLang) !== -1) activeLocale = navLang
  }

  activeLocale = activeLocale || 'en'
  document.documentElement.lang = activeLocale
  document.documentElement.dir = rtlLocales.indexOf(activeLocale) !== -1 ? 'rtl' : 'ltr'
})()
