import { frameColors } from '../site/design-tokens'

/** The held page must be readable even when the static asset service is down. */
export const maintenanceStyle = `
  * { box-sizing: border-box }
  body { margin: 0; color: ${frameColors.foreground}; background: ${frameColors.background}; font: 16px/1.8 system-ui, sans-serif; overflow-wrap: anywhere; min-height: 100vh; display: flex; flex-direction: column }
  a { color: inherit; display: inline-flex; align-items: center; min-height: 44px }
  :focus-visible { outline: 2px solid currentColor; outline-offset: 2px }
  .site-header, .site-footer { padding: 12px clamp(16px, 4vw, 32px); font-size: 14px }
  .site-header { border-bottom: 1px solid ${frameColors.border} }
  .wordmark { display: block; width: 203px; max-width: 100%; height: auto }
  main { width: min(640px, calc(100% - 32px)); margin: 40px auto auto; padding: clamp(16px, 4vw, 32px); background: ${frameColors.ecru} }
  h1 { margin: 0 0 16px; font-size: 32px; line-height: 1.35 }
  h2 { margin: 32px 0 8px; font-size: 24px; line-height: 1.4 }
  p { margin: 0 0 16px }
  ul { list-style: none; margin: 0; padding: 0 }
  .site-footer { margin-top: 48px; border-top: 1px solid ${frameColors.border} }
  .site-footer, .site-footer nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0 20px }
  .site-footer p { margin: 0 0 0 auto }
  .site-footer .github-link { min-width: 44px; justify-content: center }
`

export const MAINTENANCE_PAGE_POLICY =
  "default-src 'none'; style-src 'sha256-UOjMio6SkRmrZtzj0ZkymtzmfVAHKSxnakaGAYS5XE4='; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
