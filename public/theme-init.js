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
  if (!forceLight) {
    try {
      var stored = window.localStorage.getItem('ztrack.theme')
      if (stored === 'dark' || stored === 'light') preference = stored
      var storedStyle = window.localStorage.getItem('ztrack.theme-style')
      if (storedStyle && themeColors[storedStyle]) style = storedStyle
    } catch {
      // Storage unavailable: keep defaults.
    }
  }

  var effectiveMode = !forceLight && preference === 'dark' ? 'dark' : 'light'
  var effectiveStyle = forceLight ? 'default' : style
  document.documentElement.dataset.theme = effectiveMode
  document.documentElement.dataset.themeStyle = effectiveStyle
  var themeColor = document.querySelector('meta[name="theme-color"]')
  if (themeColor) themeColor.setAttribute('content', themeColors[effectiveStyle][effectiveMode])
})()
