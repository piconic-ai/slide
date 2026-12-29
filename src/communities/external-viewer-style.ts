import { designTokensCss } from '../site/design-tokens'

export const externalViewerCss = `
  ${designTokensCss} * {
    box-sizing: border-box;
  }
  html,
  body {
    height: 100%;
    margin: 0;
  }
  body {
    display: flex;
    flex-direction: column;
    font: 14px/1.4 var(--font-sans);
    color: var(--foreground);
    background: var(--background);
  }
  .unavailable {
    display: grid;
    place-items: center;
    flex: 1;
    margin: 0;
    padding: 12px;
    text-align: center;
  }
  iframe {
    display: block;
    width: 100%;
    flex: 1 1 0;
    min-height: 0;
    border: 0;
    background: var(--background);
  }
  footer,
  nav {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  footer {
    flex: none;
    flex-wrap: wrap;
    justify-content: space-between;
    padding: 2px 8px;
    border-top: 1px solid var(--border);
  }
  button,
  a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0 8px;
    font: inherit;
    color: inherit;
  }
  button {
    border: 0;
    background: transparent;
    border-radius: 6px;
    cursor: pointer;
  }
  button:enabled:hover {
    background: var(--muted);
  }
  button:disabled {
    color: var(--muted-foreground);
    opacity: 0.5;
    cursor: default;
  }
  :focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -3px;
  }
  footer a {
    margin-inline-start: auto;
  }
  output {
    font-variant-numeric: tabular-nums;
  }
  [hidden] {
    display: none;
  }
`
