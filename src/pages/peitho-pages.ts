/**
 * The part of the page script that reads the pages of a peitho deck other than
 * the one on screen (F50-AC70, F50-AC71). It runs in the slides' frame, so the
 * `fetch` in it is the browser's, for the deck's own files on the same origin.
 * It uses names of the page script around it (`peithoCanvas`, `tell`,
 * `textNodesIn`, `matchesPeithoPage`), so it is only spliced into it.
 */
export const PEITHO_READ_AHEAD = `
  // Peitho renders one page at a time, so the others are read from the files its viewer
  // loads: the manifest names each page's file. The count is told to the viewer apart
  // from the total, which stays unreported for a page kept in the query.
  let readableCount = null
  let peithoManifest = null
  const peithoSlides = () => peithoManifest ??= fetch('manifest.json')
    .then((response) => response.ok ? response.json() : null)
    .then((manifest) => Array.isArray(manifest?.slides) ? manifest.slides : null)
    .catch(() => null)
    .then((slides) => {
      // A failure is not kept: the next ask tries again.
      if (slides === null) peithoManifest = null
      return slides
    })
  const watchPeitho = () => {
    if (!peithoCanvas() || peithoManifest) return
    peithoSlides().then((slides) => {
      readableCount = slides ? slides.length : null
      tell()
    })
  }
  // What a page file shows as hidden, as far as it can be told without a layout.
  const hiddenInFile = (element, root) => {
    for (let at = element; at && at !== root.parentElement; at = at.parentElement) {
      if (at.hidden || /display\\s*:\\s*none/i.test(at.getAttribute('style') ?? '')) return true
    }
    return false
  }
  // The sentences of a page peitho is not showing, as they are when it is shown.
  const peithoTextsOf = async (page) => {
    try {
      const slides = await peithoSlides()
      const slide = slides?.[page - 1]
      if (typeof slide?.src !== 'string') return []
      const url = new URL(slide.src, location.href)
      if (url.origin !== location.origin) return []
      const response = await fetch(url)
      if (!response.ok) return []
      const html = await response.text()
      const section = new DOMParser().parseFromString(html, 'text/html').querySelector('section.peitho-slide')
      if (!section || !matchesPeithoPage(page, slide.index, slide.key, section.dataset.slideKey)) return []
      return textNodesIn(section, true, true)
        .filter((node) => !hiddenInFile(node.parentElement, section))
        .map((node) => node.data)
    } catch {
      return []
    }
  }
`
