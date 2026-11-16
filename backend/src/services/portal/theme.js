// A client portal's look (models/Portal.js themeSchema): the same portal for
// every client — same features, same buttons — in each one's own colours,
// fonts, corners and layout. Anything stored is cleaned here first, and text
// is kept readable: a colour pairing that fails the contrast check is swapped
// for black or white.

// Fonts from Google Fonts, chosen to cover most brands' feel.
const FONTS = ['Inter', 'DM Sans', 'Poppins', 'Montserrat', 'Outfit', 'Space Grotesk', 'Nunito', 'Playfair Display', 'DM Serif Display', 'Fraunces', 'Lora', 'Bebas Neue'];
// Studio: a big cover and what goes out next. Magazine: the work, large.
// Dashboard: the numbers first.
const LAYOUTS = ['studio', 'magazine', 'dashboard'];
const RADII = ['sharp', 'soft', 'round'];
const HEX = /^#[0-9a-f]{6}$/i;

const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function hslToHex(h, s, l) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// Black or white — whichever reads better on `bg`.
const inkOn = (bg) => (contrast(bg, '#111111') >= contrast(bg, '#ffffff') ? '#111111' : '#ffffff');

// A client's starting look, from its own colour (the one the CMS shows it in).
function defaultTheme(client) {
  const h = hue(client?.name || 'client');
  return {
    colors: { brand: hslToHex(h, 58, 44), accent: hslToHex((h + 40) % 360, 70, 52), background: '#f7f5f2', surface: '#ffffff', text: '#1c1917' },
    fonts: { heading: 'Poppins', body: 'Inter' },
    radius: 'soft',
    layout: 'studio',
    heroUrl: '',
    logoUrl: client?.logoUrl || '',
    greeting: `Welcome back, ${client?.name || ''}`.trim(),
  };
}

const httpsUrl = (v) => (typeof v === 'string' && /^https:\/\/\S+$/i.test(v.trim()) ? v.trim().slice(0, 1000) : '');

// Cleans a theme: unknown values fall back to the client's default, and the
// text colour is made readable on the background and the surface.
function clean(input, client) {
  const base = defaultTheme(client);
  const t = input || {};
  const color = (k) => (HEX.test(t.colors?.[k] || '') ? t.colors[k].toLowerCase() : base.colors[k]);
  const colors = { brand: color('brand'), accent: color('accent'), background: color('background'), surface: color('surface'), text: color('text') };
  const warnings = [];
  if (contrast(colors.text, colors.background) < 4.5 || contrast(colors.text, colors.surface) < 4.5) {
    const ink = inkOn(colors.surface);
    warnings.push(`The text colour was hard to read — it is ${ink === '#111111' ? 'black' : 'white'} instead`);
    colors.text = ink;
  }
  const font = (k) => (FONTS.includes(t.fonts?.[k]) ? t.fonts[k] : base.fonts[k]);
  return {
    theme: {
      colors,
      fonts: { heading: font('heading'), body: font('body') },
      radius: RADII.includes(t.radius) ? t.radius : base.radius,
      layout: LAYOUTS.includes(t.layout) ? t.layout : base.layout,
      heroUrl: httpsUrl(t.heroUrl),
      logoUrl: httpsUrl(t.logoUrl) || base.logoUrl,
      greeting: typeof t.greeting === 'string' ? t.greeting.trim().slice(0, 120) : base.greeting,
    },
    warnings,
  };
}

// What the portal paints with: the theme, plus the inks that sit on its colours.
function forClient(theme, client) {
  const { theme: t } = clean(theme, client);
  return { ...t, ink: { brand: inkOn(t.colors.brand), accent: inkOn(t.colors.accent) } };
}

module.exports = { FONTS, LAYOUTS, RADII, defaultTheme, clean, forClient, contrast, inkOn };
