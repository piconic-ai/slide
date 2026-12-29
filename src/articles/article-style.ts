import { html } from 'hono/html'
import {
  READING_FRAME_HEIGHT,
  READING_FRAME_WIDTH,
  readingScale,
} from '../share/reading-geometry'

/** As wide as the words (DESIGN.md: 文章の列は 720px まで). */
const embedMaxWidth = 720

/**
 * How an article reads: in the viewer under the slides, and in the editing
 * page's preview. It is long text, so reading comes first: 17px, a line 1.8
 * tall, 40em wide. Code and tables scroll inside their own box, never the
 * whole page.
 */
export const articleStyle = html`<style>
  .article-text {
    max-width: 40em;
    font-size: var(--text-body);
    line-height: 1.8;
  }
  .article-text > * {
    margin: 0 0 1em;
  }
  .article-text h3,
  .article-text h4,
  .article-text h5,
  .article-text h6 {
    margin: 1.6em 0 0.6em;
  }
  .article-text h3 {
    font: 800 var(--text-small) / 1.35 var(--font-head);
  }
  .article-text h4,
  .article-text h5,
  .article-text h6 {
    font: 700 var(--text-label) / 1.5 var(--font-head);
  }
  .article-text ul,
  .article-text ol,
  .article-text blockquote,
  .article-text pre,
  .article-text table {
    margin: 1em 0;
  }
  /* The reset takes the marks of every list away. Three digits fit; a longer
     number hangs out to the left. */
  .article-text :is(ul, ol) {
    padding-inline-start: 2.25em;
  }
  .article-text ul {
    list-style: disc;
  }
  .article-text ol {
    list-style: decimal;
  }
  .article-text blockquote {
    padding: 0 0 0 16px;
    border-left: 3px solid var(--border);
    color: var(--muted-foreground);
  }
  .article-text blockquote > :last-child {
    margin-bottom: 0;
  }
  .article-text code {
    padding: 1px 5px;
    border-radius: var(--radius-xs);
    background: var(--secondary);
    font-family: var(--font-mono);
    font-size: 0.9em;
  }
  .article-text pre {
    padding: 12px 16px;
    border-radius: var(--radius);
    background: var(--secondary);
    overflow-x: auto;
  }
  .article-text pre code {
    padding: 0;
    background: none;
    white-space: pre;
  }
  .article-text table {
    display: block;
    max-width: 100%;
    overflow-x: auto;
    border-collapse: collapse;
  }
  .article-text th,
  .article-text td {
    padding: 6px 12px;
    border: 1px solid var(--border);
    text-align: left;
  }
  .article-text th {
    background: var(--secondary);
  }
  /* A page of slides shown in the article: 16:9, as wide as the words. */
  .article-embed {
    max-width: ${embedMaxWidth}px;
    margin: 1em 0;
  }
  .article-embed-link {
    display: block;
    text-decoration: none;
  }
  .article-embed-link .deck-cover {
    margin-bottom: 0;
  }
  [data-article-frame] {
    position: relative;
    overflow: hidden;
    aspect-ratio: 16 / 9;
    background: var(--background);
  }
  [data-article-frame] > iframe {
    position: absolute;
    top: 0;
    left: 0;
    width: ${READING_FRAME_WIDTH}px;
    height: ${READING_FRAME_HEIGHT}px;
    transform-origin: 0 0;
    /* Until measured, fit the widest box. */
    transform: scale(
      var(--article-frame-scale, ${readingScale(embedMaxWidth)})
    );
    border: 0;
    pointer-events: none;
  }
  /* The link sits above the frame so its focus outline stays visible at the box edge. */
  [data-article-frame] > .article-embed-link {
    position: absolute;
    inset: 0;
    z-index: 1;
    box-shadow: inset 0 0 0 1.5px var(--border);
  }
  .article-embed-caption {
    margin: 6px 0 0;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    line-height: 1.6;
  }

  .viewer-article {
    margin: 32px 0 0;
  }
  .viewer-article-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin: 0 0 16px;
  }
  .viewer-article-head .status-chip {
    margin: 0;
  }
</style>`
