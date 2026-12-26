import { html } from 'hono/html'

/**
 * The page of a gathering (F45-AC52 to F45-AC58): its name, set by
 * poster-style.ts, a line over it, and its slides (slide-list-style.ts).
 */
export const linkPageStyle = html`<style>
  .gathering {
    --under-name: clamp(46px, 3.8vw, 56px);
    padding-top: 12px;
  }
  /* Whose gathering it is, and at the other end the ways on. What does not fit
     beside it goes under it, from the left. */
  .gathering-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 20px;
    margin-bottom: 8px;
  }
  .gathering-line > p {
    min-width: 0;
    margin: 0;
  }
  .gathering-line > p > a {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    color: inherit;
    font: 700 var(--text-label) / 1.3 var(--font-head);
    text-decoration: none;
  }
  .gathering-line > p > a > span:last-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .gathering-line > .no-community {
    color: var(--muted-foreground);
    font: 400 var(--text-note) / 1.5 var(--font-sans);
  }
  /* At the right end also when nothing stands at the left. */
  .gathering-line > .gathering-ways:first-child {
    margin-left: auto;
  }
  .gathering-ways {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    min-width: 0;
  }
  .gathering > .poster-name {
    margin-bottom: var(--under-name);
  }
  /* The line that says the titles are translated, 44px high, stands in that
     space, so the slides begin where they do without it. */
  .gathering > .poster-name:has(+ [data-viewer-translation]) {
    margin-bottom: 0;
  }
  .gathering > [data-viewer-translation] {
    margin-bottom: calc(var(--under-name) - 44px);
  }
</style>`
