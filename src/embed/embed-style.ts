import { designTokensCss } from '../site/design-tokens'
import { EMBED_LINE_HEIGHT } from './code'

export const embedCss = `
  ${designTokensCss} html,
  body {
    height: 100%;
    margin: 0;
  }
  body {
    display: flex;
    flex-direction: column;
    background: var(--background);
    color: var(--foreground);
    font: 14px/1.4 var(--font-sans);
  }
  /* The slides take all the height the line under them leaves. */
  iframe {
    flex: 1 1 auto;
    width: 100%;
    min-height: 0;
    border: 0;
    background: var(--background);
  }
  /* As tall as the embed code makes room for, so the slides keep 16:9. */
  .embed-line {
    box-sizing: border-box;
    display: flex;
    flex: none;
    align-items: center;
    gap: 12px;
    height: ${EMBED_LINE_HEIGHT}px;
    margin: 0;
    padding: 0 12px;
    border-top: 1px solid var(--border);
    white-space: nowrap;
  }
  .embed-title,
  .embed-author {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .embed-title {
    flex: 0 1 auto;
    min-width: 0;
    font-weight: 700;
  }
  .embed-author {
    flex: 0 2 auto;
    min-width: 0;
    color: var(--muted-foreground);
  }
  .embed-line a {
    display: inline-flex;
    flex: none;
    align-items: center;
    min-height: 44px;
    margin-left: auto;
    color: inherit;
    font-weight: 600;
  }
`
