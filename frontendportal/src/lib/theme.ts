// The client's look, painted onto the page: colours, corners and fonts as CSS
// variables (src/index.css reads them), the fonts from Google Fonts, and the
// phone's browser bar in the client's colour.

export interface Theme {
  colors: { brand: string; accent: string; background: string; surface: string; text: string }
  fonts: { heading: string; body: string }
  radius: 'sharp' | 'soft' | 'round'
  layout: 'studio' | 'magazine' | 'dashboard'
  heroUrl: string
  logoUrl: string
  greeting: string
  ink: { brand: string; accent: string }
}

const RADIUS = { sharp: '6px', soft: '14px', round: '24px' }

export function applyTheme(t: Theme) {
  const root = document.documentElement.style
  root.setProperty('--brand', t.colors.brand)
  root.setProperty('--brand-ink', t.ink.brand)
  root.setProperty('--accent', t.colors.accent)
  root.setProperty('--accent-ink', t.ink.accent)
  root.setProperty('--bg', t.colors.background)
  root.setProperty('--surface', t.colors.surface)
  root.setProperty('--text', t.colors.text)
  root.setProperty('--radius', RADIUS[t.radius] || RADIUS.soft)
  root.setProperty('--font-heading', `'${t.fonts.heading}', system-ui, sans-serif`)
  root.setProperty('--font-body', `'${t.fonts.body}', system-ui, sans-serif`)
  const families = [...new Set([t.fonts.heading, t.fonts.body])].map((f) => `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;500;600;700;800`).join('&')
  let link = document.getElementById('portal-fonts') as HTMLLinkElement | null
  if (!link) {
    link = document.createElement('link')
    link.id = 'portal-fonts'
    link.rel = 'stylesheet'
    document.head.appendChild(link)
  }
  const href = `https://fonts.googleapis.com/css2?${families}&display=swap`
  if (link.href !== href) link.href = href
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.colors.brand)
}
