import { frameColors } from '../site/design-tokens'

/** The held page must be readable even when the static asset service is down. */
export const maintenanceStyle = `
  * { box-sizing: border-box }
  body { margin: 0; color: ${frameColors.foreground}; background: ${frameColors.background}; font: 17px/1.85 system-ui, sans-serif; overflow-wrap: anywhere; min-height: 100vh; display: flex; flex-direction: column }
  a { color: inherit; display: inline-flex; align-items: center; min-height: 44px }
  :focus-visible { outline: 4px solid ${frameColors.ring}; outline-offset: 3px }
  .site-header, .site-footer { padding: 12px 30px; font-size: 15px }
  .logo { display: block; width: 199px; max-width: 100%; height: auto }
  main { max-width: 600px; margin: 20px 0 auto; padding: 0 30px }
  h1 { margin: 0 0 16px; font-size: clamp(30px, 3.9vw, 54px); font-weight: 800; line-height: 1.2 }
  h2 { margin: 32px 0 8px; font-size: clamp(20px, 1.9vw, 27px); font-weight: 800; line-height: 1.35 }
  p { margin: 0 0 16px }
  ul { list-style: none; margin: 0; padding: 0 }
  .site-footer { margin-top: 48px }
  .site-footer, .site-footer nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0 20px }
  .site-footer p { margin: 0 0 0 auto }
  .site-footer .github-link { min-width: 44px; margin-inline: -12px; justify-content: center }
  @media (max-width: 760px) { .site-header, .site-footer, main { padding-inline: 18px } }
`

export const MAINTENANCE_PAGE_POLICY =
  "default-src 'none'; style-src 'sha256-J/mSROSO5Ipyw2WzgoDGAz4W5gosAB5dK32hRYX2x7c='; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
