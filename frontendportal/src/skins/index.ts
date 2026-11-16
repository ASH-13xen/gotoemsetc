import type { ComponentType } from 'react'
import type { Home, Me } from '@/lib/api'

// Bespoke pieces, for a client who wants something truly their own on top of
// their look (colours, fonts, corners, layout — set in the CMS's theme
// studio). A skin replaces a piece of the page with one designed for them;
// the data, the screens and the buttons stay the same for every client.
//
// To add one: make the component (e.g. src/skins/countryrolls/Hero.tsx) and
// add it here under the client's portal address:
//   countryrolls: { Hero: CountryRollsHero },
export interface Skin {
  // The top of Home, in place of the cover or headline.
  Hero?: ComponentType<{ me: Me; home: Home }>
}

export const SKINS: Record<string, Skin> = {}
