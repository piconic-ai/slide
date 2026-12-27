import { frameColors } from '../site/design-tokens'

/** The held page must be readable even when the static asset service is down. */
export const maintenanceStyle = `
  * { box-sizing: border-box }
  body { margin: 0; color: ${frameColors.foreground}; background: ${frameColors.background}; font: 17px/1.85 system-ui, sans-serif; overflow-wrap: anywhere; min-height: 100vh; display: flex; flex-direction: column }
  a { color: inherit; display: inline-flex; align-items: center; min-height: 44px }
  :focus-visible { outline: 4px solid ${frameColors.ring}; outline-offset: 3px }
  .site-header, .site-footer { padding: 12px 30px; font-size: 15px }
  .site-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between }
  .logo { display: block; width: 199px; max-width: 100%; height: auto }
  .menu { position: relative }
  .menu summary { display: flex; align-items: center; gap: 6px; min-height: 44px; font-weight: 700; list-style: none; cursor: pointer }
  .menu summary::-webkit-details-marker { display: none }
  .menu svg { width: 28px; height: 28px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round }
  .menu-items { position: absolute; right: 0; min-width: 160px; padding: 6px; border: 2.5px solid; border-radius: 18px; background: ${frameColors.background} }
  .menu-items :is(a, span) { display: flex; align-items: center; min-height: 44px; padding: 0 12px; font-weight: 700; text-decoration: none }
  .menu-items span { border-radius: 12px; background: ${frameColors.secondary} }
  main { max-width: 600px; margin: 20px 0 auto; padding: 0 30px }
  h1 { margin: 0 0 16px; font-size: clamp(30px, 3.9vw, 54px); font-weight: 800; line-height: 1.2 }
  h2 { margin: 32px 0 8px; font-size: clamp(20px, 1.9vw, 27px); font-weight: 800; line-height: 1.35 }
  p { margin: 0 0 16px }
  ul { list-style: none; margin: 0; padding: 0 }
  .site-footer { margin-top: 48px }
  .site-footer, .site-footer nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0 20px }
  .site-footer .github-link { min-width: 44px; margin-inline: -12px; justify-content: center }
  @media (max-width: 760px) {
    .site-header, .site-footer, main { padding-inline: 18px }
    .menu summary { justify-content: center; width: 44px }
    .menu summary span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap }
  }
`

export const MAINTENANCE_PAGE_POLICY =
  "default-src 'none'; style-src 'sha256-fDwrAIObnnNXnIiJ7Pvl6dT4YELIFS6JDZq57nuDXZQ='; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
