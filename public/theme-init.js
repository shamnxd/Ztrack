/* global window, document */
// Runs before the app so the first paint is already in the chosen mode.
// Panels default to light ('white'); public/auth pages always stay light.
// Keep the storage key and values in step with src/lib/theme/theme.ts.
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

  var preference = 'light'
  if (!forceLight) {
    try {
      var stored = window.localStorage.getItem('ztrack.theme')
      if (stored === 'dark' || stored === 'light') preference = stored
    } catch {
      // Storage unavailable: keep light default.
    }
  }

  var isDark = !forceLight && preference === 'dark'
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  var themeColor = document.querySelector('meta[name="theme-color"]')
  if (themeColor) themeColor.setAttribute('content', isDark ? '#000000' : '#f2f2f7')
})()
