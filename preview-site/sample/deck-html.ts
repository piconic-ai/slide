/** How a slide looks: its ground, its ink, and rules of its own. */
export type Look = Readonly<{ ground: string; ink: string; css?: string }>

export type Source = Readonly<{ href: string; title: string }>

const sourceLine = (sources: readonly Source[]) =>
  sources.length === 0
    ? ''
    : `<p class="from">${sources.map(({ href, title }) => `<a href="${href}">「${title}」</a>`).join('<br>')}</p>`

/**
 * One slide in HTML: a section for each page, and the page in the fragment of the address.
 * The last page links to what the slide quotes. A page is 16:9 in the middle of a window of
 * any shape, as what the tools for slides make is: a phone's full screen is upright. All that
 * is on it is measured by the page, and what runs over its edge goes on to that of the window.
 */
export const deckHtml = (
  deck: Readonly<{
    lang: string
    title: string
    line: string
    look: Look
    pages: readonly string[]
    sources: readonly Source[]
  }>,
) => `<!doctype html>
<html lang="${deck.lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${deck.title}</title><meta name="description" content="${deck.line}">
<style>*{box-sizing:border-box}body{display:grid;place-content:center;height:100vh;margin:0;overflow:hidden;background:${deck.look.ground};color:${deck.look.ink};font-family:"Hiragino Sans","Noto Sans JP",system-ui,sans-serif}main{width:min(100vw,100vh*16/9);aspect-ratio:16/9;container-type:size}section{position:relative;display:grid;align-content:center;gap:4cqh;height:100cqh;padding:0 8cqw}section[hidden]{display:none}h1,h2,p,ol,ul{margin:0}h1{font-size:8.6cqw;font-weight:900;line-height:1.25;letter-spacing:-.01em}h2{font-size:6cqw;font-weight:800;line-height:1.35}p,li{font-size:3.4cqw;font-weight:600;line-height:1.6}ol,ul{padding-left:4.8cqw}code{font-family:ui-monospace,Menlo,monospace}svg{position:absolute;right:6cqw;bottom:8cqh;height:56cqh}.from{position:absolute;left:8cqw;bottom:8cqh;font-size:2.4cqw}a{color:inherit;text-underline-offset:.3em}${deck.look.css ?? ''}</style>
<main>${deck.pages.map((page, index) => `<section${index ? ' hidden' : ''}>${page}${index === deck.pages.length - 1 ? sourceLine(deck.sources) : ''}</section>`).join('')}</main>
<script>const s=[...document.querySelectorAll('section')];let n=1;const show=()=>s.forEach((e,i)=>{e.hidden=i!==n-1});const read=()=>{n=Math.max(1,Math.min(s.length,Number(location.hash.slice(1))||1));show()};addEventListener('keydown',(e)=>{const to=e.key==='ArrowRight'?n+1:e.key==='ArrowLeft'?n-1:0;if(to<1||to>s.length)return;n=to;history.replaceState(null,'','#'+n);show()});addEventListener('hashchange',read);read()</script></html>
`
