import { GESTURE_SOURCE } from './gesture'
import {
  FRAME_SCRIPT_PATH,
  OFFLINE_MESSAGE,
  STORED_AT_PLACEHOLDER,
} from '../offline/limits'
import { stageColors } from '../site/design-tokens'
import { NOTE_KEY_MESSAGE, NOTE_KEY_SOURCE } from './note-key'
import { PEITHO_READ_AHEAD } from './peitho-pages'
import { READING_SOURCE } from './reading'
import {
  LABEL_MESSAGE,
  ORIGINAL_MESSAGE,
  RELEASE_MESSAGE,
  TEXT_MESSAGE,
  TEXT_REQUEST,
  TRANSLATED_MESSAGE,
  TRANSLATION_MESSAGE,
  TRANSLATION_REJECTED,
  TRANSLATION_SOURCE,
} from './translation'

/** Where a slide loads the script that tells the viewer its page. */
export const PAGE_SCRIPT_PATH = '/_preview/pages.js'

/** The message a slide posts to the viewer when its page changes. */
export const PAGE_MESSAGE = 'slide:page'
/** The viewer's request that the slides move to a page, with its `page`. */
export const OPEN_MESSAGE = 'slide:open'
/** The viewer's request that the slides turn one page, with `turn` of 'previous' or 'next'. */
export const TURN_MESSAGE = 'slide:turn'
/** The viewer's reading mode: off, vertical, or fullscreen. */
export const READING_MESSAGE = 'slide:reading'
/** The slides' answer to OPEN_MESSAGE: they took the request, with its `id`. */
export const OPENED_MESSAGE = 'slide:opened'
/** The viewer's question, for a viewer that started listening late. */
export const PAGE_REQUEST = 'slide:page-request'
/**
 * The slides have drawn something, and need no cover any more (F53-AC4). They say
 * their page long before that: this script runs ahead of all of theirs.
 */
export const SHOWN_MESSAGE = 'slide:shown'
/**
 * The first key that a reader pressed in the slides. These have the keyboard, and the
 * viewer hears nothing of it (F03-AC288).
 */
export const KEY_MESSAGE = 'slide:key'
/** The viewer asks for the signature of the visible page. */
export const SIGN_REQUEST = 'slide:sign-request'
/** The slides return the signature with the request id. */
export const SIGN_MESSAGE = 'slide:sign'

/** Marks a document whose page script already runs, so a second one stands down. */
const RUNNING = 'slide.page-script'

/**
 * The script that lets the viewer know which page of a slide is on screen.
 * The service puts it inline in the version's index.html as it serves the
 * file (see inject.ts); `/_preview/pages.js` serves the same text for the
 * slides that load it themselves. Whichever runs first marks the document,
 * and the other does nothing, so a page is never told twice.
 *
 * A page is the number in the fragment, as Marp spells it (`#6`); no
 * fragment is the first page. peitho's viewer keeps it in the query instead
 * (`?slide=6`), and leaves the fragment it was opened with, so the query is
 * read first when it is there. A fragment that is not a page number, such
 * as a heading's or another tool's spelling, tells nothing: guessing the
 * first page would move the reader's address off their page. Tools change
 * the fragment through the History API as well, which fires no event, so
 * those calls are wrapped. Only `viewerOrigin` is told, and only by the
 * slide's own top document. The viewer may start listening after the slide
 * has told its page, so it asks once it does, and the page is told again.
 * The text holds nothing but `viewerOrigin`, which comes from the
 * service's settings, so its hash is the same for every slide.
 *
 * For offline reading (F37) the script does two more things, both only for
 * the viewer. When the viewer asks, it loads the service's own script that
 * keeps the version on the reader's disk. And when the page is a stored copy,
 * which the version's worker says by putting a time in `storedAt` as it
 * serves the copy, it tells the viewer, so the viewer can say so. A page
 * that cannot tell is never served from the disk.
 *
 * For automatic translation (F50) it answers the viewer's request for the
 * sentences of the page on screen, writes the translation the viewer hands
 * back into those text nodes (as characters, never as HTML), and puts the
 * original back when asked. It sends nothing on its own. The one thing it
 * fetches is, in a peitho deck, the deck's own manifest and page files from the
 * same origin, to read the sentences of the pages ahead (F50-AC70).
 * The viewer can also show, update, or clear a translation label on the slide.
 *
 * For notes (F48) it passes on one key, which brings out the sheet of the viewer,
 * where the slides have no use for it themselves.
 */
export const pageScript = (viewerOrigin: string) => `(() => {
  const running = Symbol.for(${JSON.stringify(RUNNING)})
  if (window[running]) return
  Object.defineProperty(window, running, { value: true })
  // Only slides the viewer shows directly tell their page. A capture of the
  // page image (the slides are the top document) and an embed on another site
  // (their parent is not the top) are opened at a page too, so the tool's own
  // reading below still runs; they tell nobody.
  const framed = parent !== window
  const viewed = framed && parent === top
  ${STORED_AT_PLACEHOLDER}
  ${READING_SOURCE}
  ${GESTURE_SOURCE}
  ${NOTE_KEY_SOURCE}
  ${TRANSLATION_SOURCE}
  // What a slide tool shows, once the script has recognised the tool by its
  // own API (see the readers below). Until then, and for slides of no known
  // tool, the page is what the address says.
  let tool = null
  const pageOf = () => tool ? tool.pageOf() : pageIn(location.search, location.hash)
  // The page the reader was sent to, as the address said when this ran.
  const requested = requestedIn(location.hash)
  // Once a tool is recognised: the page the reader was sent to is opened,
  // and the viewer is told the page.
  const startTool = () => {
    if (requested !== null) tool.open(requested)
    tell()
  }
  // The hash this script set itself, which is not a request.
  let ours = null
  const sections = () => Array.from(document.querySelectorAll('section')).filter((el) => !el.parentElement?.closest('section'))
  const visibleSection = (el) => !el.hidden && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0
  const totalOf = (page) => {
    if (tool) return tool.totalOf(page)
    // Wait for all Marp SVGs to be parsed. Query-based decks number pages independently.
    if (document.readyState === 'loading') return null
    return totalForAddress(location.search, () => {
      const marp = document.querySelectorAll('svg[data-marpit-svg]').length
      return marp || sectionTotal(page, sections().map(visibleSection))
    })
  }
  let told = 0
  let toldTotal = null
  let toldReadable = null
  // For legacy requests, a page turn hides the translated deck's text in the
  // same frame, so the original of the new page is never seen; the translation,
  // or the viewer saying none will come, shows it again.
  let translating = false
  let originalFirst = false
  let maskStyle = null
  let maskTimer = 0
  const mask = (on) => {
    clearTimeout(maskTimer)
    if (!on) {
      maskStyle?.remove()
      maskStyle = null
      return
    }
    if (!maskStyle) {
      maskStyle = document.createElement('style')
      maskStyle.setAttribute('data-slide-translation-mask', '')
      maskStyle.textContent = '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}svg text,svg tspan{fill:transparent!important;stroke:transparent!important}'
      document.documentElement.append(maskStyle)
    }
    maskTimer = setTimeout(() => mask(false), 4500)
  }
  // What the script wrote into a text node: its original, and the text it put there.
  // The original counts only while the node still holds what was written, so a
  // tool that rewrites the node in place (a reactive counter) is not overwritten.
  const originals = new Map()
  const currentOriginal = (node) => {
    const entry = originals.get(node)
    return entry && node.data === entry.written ? entry.original : node.data
  }
  const peithoCanvas = () => !tool && Array.isArray(window.__peithoShadowRoots)
    ? document.getElementById('peitho-canvas') : null
  const peithoRootOf = (canvas, page) => {
    if (page !== numberOf(new URLSearchParams(location.search).get('slide'))) return null
    for (const entry of window.__peithoShadowRoots) {
      const root = entry?.root
      if (root instanceof HTMLElement && canvas.contains(root) && root.matches('section.peitho-slide') &&
          matchesPeithoPage(page, entry.index, entry.key, root.dataset.slideKey)) return root
    }
    return null
  }
  ${PEITHO_READ_AHEAD}
  // The root of a page of the slides: the one on screen by default, or another page
  // (F50-AC60). A tool that cannot show another page's root answers null.
  const pageRoot = (page, canvas) => {
    if (canvas) return peithoRootOf(canvas, page)
    if (tool) return tool.rootOf(page)
    const marp = document.querySelectorAll('svg[data-marpit-svg]')
    if (marp.length) return marp[page - 1] ?? null
    const roots = sections()
    return (page !== pageOf() || page === told) && roots.length === toldTotal ? roots[page - 1] ?? null : null
  }
  // A page the tool hides has display:none on its root, so its text is judged by the
  // elements between the text and that root, as checkVisibility judges a page on screen.
  const shownWithin = (element, root) => {
    for (let at = element; at && at !== root; at = at.parentElement) {
      if (getComputedStyle(at).display === 'none') return false
    }
    return true
  }
  const textNodesIn = (root, hidden, canvas) => {
    const skipped = canvas ? SKIPPED + ',figure.code,.footnotes,.peitho-footnotes,.peitho-footnote-ref,svg' : SKIPPED
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const nodes = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement
      if (parent?.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue
      // A marking on an ancestor outside the root (translate="no" on the body) counts too.
      if (parent.closest(skipped)) continue
      // Hidden text (display:none) is left out. Text kept by visibility or opacity is not, and
      // neither is text under display:contents, which has no box; browsers without the method keep all.
      if (hidden ? !shownWithin(parent, root) : parent.checkVisibility && !parent.checkVisibility()) continue
      // A translated node is judged by its original, so a translation without letters cannot drop it.
      if (translatable(currentOriginal(node))) nodes.push(node)
    }
    return nodes
  }
  const tell = (rebuilt = false) => {
    if (!viewed) return
    const page = pageOf()
    if (deferredAsk?.marked && deferredAsk.at !== page) deferredAsk = null
    if (page === null) return
    const total = reportableTotal(page, totalOf(page))
    const readable = peithoCanvas() ? reportableTotal(page, readableCount) : null
    if (rebuilt !== true && page === told && total === toldTotal && readable === toldReadable) return
    if (translating && !originalFirst && told !== 0 && page !== told) mask(true)
    if (askedText?.marked && askedText.page !== page) askedText = null
    toldTotal = total
    toldReadable = readable
    told = page
    const message = { type: ${JSON.stringify(PAGE_MESSAGE)}, page }
    if (total !== null) message.total = total
    if (readable !== null) message.readable = readable
    parent.postMessage(message, ${JSON.stringify(viewerOrigin)})
  }
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name]
    history[name] = function (...args) {
      const result = original.apply(this, args)
      tell()
      return result
    }
  }
  const announce = () => {
    if (!viewed) return
    if (storedAt > 0) parent.postMessage({ type: ${JSON.stringify(OFFLINE_MESSAGE.stored)}, at: storedAt }, ${JSON.stringify(viewerOrigin)})
  }
  let shown = false
  const drawn = () => {
    if (shown || !viewed) return
    shown = true
    parent.postMessage({ type: ${JSON.stringify(SHOWN_MESSAGE)} }, ${JSON.stringify(viewerOrigin)})
  }
  if (window.PerformanceObserver?.supportedEntryTypes?.includes('paint')) {
    new PerformanceObserver((list) => {
      if (list.getEntriesByName('first-contentful-paint').length) drawn()
    }).observe({ type: 'paint', buffered: true })
  } else {
    // An older WebKit does not tell. What is there in one frame is drawn by the next.
    const look = () => requestAnimationFrame(document.body?.firstElementChild || document.readyState === 'complete' ? drawn : look)
    look()
  }
  let readingMode = 'off'
  // Hash the full value so changes in the middle of long data URLs affect
  // the signature while the media array holds only short tokens.
  const mediaToken = (value) => textHash(value) + '.' + value.length
  const collectMedia = (element, media) => {
    let source
    if (element instanceof HTMLImageElement) {
      // Avoid currentSrc because it changes when the image finishes loading,
      // making the same page appear to have changed.
      if (element.src) media.push(mediaToken(element.src))
      source = element.getAttribute('srcset')
    }
    if (element instanceof SVGImageElement) source = element.href.baseVal || element.getAttribute('xlink:href')
    if (source) media.push(mediaToken(source))
    const background = getComputedStyle(element).backgroundImage
    if (background !== 'none') media.push(mediaToken(background))
  }
  const visiblePageSignature = () => {
    const root = document.body ?? document.documentElement
    let count = 0
    const media = []
    for (const element of root.querySelectorAll('*')) {
      const visible = element.checkVisibility ? element.checkVisibility() : element.getClientRects().length > 0
      if (!visible) continue
      count++
      collectMedia(element, media)
    }
    return pageSignature(root.innerText, count, media)
  }
  let label = null
  const showLabel = (text) => {
    if (text === null) {
      label?.remove()
      return
    }
    if (!label) {
      label = document.createElement('div')
      label.setAttribute('data-slide-translation-label', '')
      label.setAttribute('translate', 'no')
      label.setAttribute('role', 'status')
      label.style.cssText = 'position: fixed; top: max(8px, env(safe-area-inset-top)); left: max(8px, env(safe-area-inset-left)); z-index: 2147483647; padding: 4px 10px; border-radius: 999px; background: ${stageColors.stage}; color: ${stageColors.inverseInk}; font: 12px/1.4 system-ui, sans-serif; pointer-events: none; user-select: none; white-space: nowrap;'
    }
    label.textContent = text
    if (!label.isConnected) document.documentElement.append(label)
  }
  let askedText = null
  let deferredAsk = null
  // Never use the legacy numbered request path for bundled pages: a turn
  // could make one of them current and replace the nodes awaiting translation.
  const questionsOf = ({ id, basePage, ahead }) => {
    if (!Array.isArray(ahead) || basePage !== pageOf() || !Number.isInteger(basePage) || basePage < 1) return []
    const ids = new Set([id.toLowerCase()])
    const questions = []
    for (let i = 0; i < 2; i++) {
      const page = basePage + i + 1
      const requestedId = translationId(ahead[i]?.id)
      const key = requestedId?.toLowerCase()
      if (!key || ids.has(key) || ahead[i].page !== page || page > 9999) continue
      ids.add(key)
      questions.push({ id: requestedId, page })
    }
    return questions
  }
  const readPeithoAhead = async (ask, questions) => {
    const slides = await peithoSlides()
    const live = () => askedText === ask && pageOf() === ask.page && peithoCanvas() === ask.canvas
    if (!slides || !live()) return
    for (const { id, page } of questions) {
      if (page > slides.length) continue
      peithoTextsOf(page).then((texts) => {
        if (live()) parent.postMessage({ type: ${JSON.stringify(TEXT_MESSAGE)}, id, page, texts }, ${JSON.stringify(viewerOrigin)})
      })
    }
  }
  const readAhead = (ask, questions, message) => {
    if (!questions?.length || ask.page !== pageOf()) return
    if (ask.canvas) return readPeithoAhead(ask, questions)
    for (const { id, page } of questions) {
      try {
        const total = reportableTotal(ask.page, totalOf(ask.page))
        if (total === null || page > total) continue
        const root = pageRoot(page, null)
        if (!root) continue
        const texts = textNodesIn(root, true, null).map(currentOriginal)
        message.ahead ??= []
        message.ahead.push({ id, page, texts })
      } catch {
        // A tool may not have mounted this page yet. Keep the other answers.
      }
    }
  }
  const answerText = (id, askedPage, marked, questions) => {
    // A request with a page asks for the text of another page, to translate it ahead
    // (F50-AC60). Its answer is not the translation's counterpart, so it keeps no
    // nodes: the translation of the page on screen is still handed over to its own.
    const ahead = Number.isInteger(askedPage) && askedPage !== pageOf() ? askedPage : null
    const page = ahead ?? pageOf()
    const canvas = peithoCanvas()
    if (canvas && ahead !== null) {
      peithoTextsOf(ahead).then((texts) => {
        parent.postMessage({ type: ${JSON.stringify(TEXT_MESSAGE)}, id, page: ahead, texts }, ${JSON.stringify(viewerOrigin)})
      })
      return
    }
    const root = page === null ? null : pageRoot(page, canvas)
    // Peitho fetches the manifest and slide HTML after the document is parsed: wait only
    // for the matching section. Legacy requests wait only for an empty canvas.
    if (canvas && ahead === null && !root && (marked || !canvas.firstElementChild)) {
      deferredAsk = { id, page: askedPage, marked, at: page, questions }
      return
    }
    const nodes = root ? textNodesIn(root, ahead !== null, canvas) : []
    const texts = nodes.map(currentOriginal)
    if (ahead === null) askedText = { id, nodes, texts, marked, page, root, canvas }
    const message = { type: ${JSON.stringify(TEXT_MESSAGE)}, id, page, texts }
    if (marked && ahead === null) readAhead(askedText, questions, message)
    parent.postMessage(message, ${JSON.stringify(viewerOrigin)})
  }
  const resumeText = () => {
    if (deferredAsk === null || document.readyState === 'loading') return
    const { id, page, marked, at, questions } = deferredAsk
    deferredAsk = null
    if (marked && at !== pageOf()) return
    answerText(id, page, marked, questions)
  }
  const stillCurrent = (ask) => {
    const canvas = peithoCanvas()
    if (ask.page !== pageOf() || ask.canvas !== canvas || !ask.root?.isConnected ||
        pageRoot(ask.page, canvas) !== ask.root) return false
    const nodes = textNodesIn(ask.root, false, canvas)
    return nodes.length === ask.nodes.length && nodes.every((node, i) =>
      node === ask.nodes[i] && node.isConnected && currentOriginal(node) === ask.texts[i])
  }
  addEventListener('peitho:shadow-mounted', () => {
    if (!viewed || !peithoCanvas()) return
    watchPeitho()
    // Peitho replaces the section even when returning to a previously seen page.
    for (const node of originals.keys()) {
      if (!node.isConnected) originals.delete(node)
    }
    if (askedText?.marked) {
      if (deferredAsk) return resumeText()
      const root = pageRoot(pageOf(), peithoCanvas())
      if (root && root !== askedText.root) {
        askedText = null
        tell(true)
      }
      return
    }
    if (askedText?.nodes.some((node) => !node.isConnected)) askedText = null
    resumeText()
  })
  addEventListener('message', (event) => {
    if (!viewed || event.source !== parent || event.origin !== ${JSON.stringify(viewerOrigin)}) return
    const type = event.data?.type
    if (type === ${JSON.stringify(PAGE_REQUEST)}) {
      told = 0
      tell()
      announce()
    } else if (type === ${JSON.stringify(SIGN_REQUEST)}) {
      const id = event.data.id
      if (!Number.isInteger(id) || id < 0 || id > 2147483647) return
      // Let the page settle. Animation frames can stop in an offscreen frame.
      setTimeout(() => {
        const signature = visiblePageSignature()
        if (signature !== null) parent.postMessage({ type: ${JSON.stringify(SIGN_MESSAGE)}, id, signature }, ${JSON.stringify(viewerOrigin)})
      }, 150)
    } else if (type === ${JSON.stringify(TEXT_REQUEST)}) {
      const id = translationId(event.data.id)
      if (id === null) return
      const page = event.data.page
      const current = page === undefined || page === pageOf()
      const marked = current && event.data.originalFirst === true
      const questions = marked && page === undefined ? questionsOf(event.data) : null
      if (current) {
        originalFirst = marked
        if (marked) mask(false)
        if (marked || askedText?.marked) askedText = null
        if (marked || deferredAsk?.marked) deferredAsk = null
      }
      // While the document loads, the page has no root yet, and an empty answer
      // would tell the viewer there is nothing to translate (F50-AC34).
      if (document.readyState === 'loading') {
        // Keep the current page separate from the optional read-ahead target.
        deferredAsk = { id, page, marked, at: marked ? pageOf() : undefined, questions }
        return
      }
      answerText(id, page, marked, questions)
    } else if (type === ${JSON.stringify(TRANSLATION_MESSAGE)}) {
      if (!askedText || askedText.closed || translationId(event.data.id) !== askedText.id) return
      const texts = fittingTexts(event.data.texts, askedText.nodes.length)
      if (askedText.marked) {
        askedText.closed = true
        if (!texts || !stillCurrent(askedText)) {
          parent.postMessage({ type: ${JSON.stringify(TRANSLATION_REJECTED)}, id: askedText.id }, ${JSON.stringify(viewerOrigin)})
          return
        }
      } else if (!texts || askedText.nodes.some((node, i) =>
        node.isConnected && currentOriginal(node) !== askedText.texts[i])) return
      askedText.nodes.forEach((node, i) => {
        if (!node.isConnected) return
        const original = currentOriginal(node)
        const next = withEdges(original, texts[i])
        if (node.data !== next) node.data = next
        originals.set(node, { original, written: next })
      })
      translating = true
      mask(false)
      const message = { type: ${JSON.stringify(TRANSLATED_MESSAGE)}, id: askedText.id }
      parent.postMessage(message, ${JSON.stringify(viewerOrigin)})
    } else if (type === ${JSON.stringify(LABEL_MESSAGE)}) {
      showLabel(labelText(event.data.text))
    } else if (type === ${JSON.stringify(ORIGINAL_MESSAGE)}) {
      for (const [node, entry] of originals) {
        if (node.data === entry.written && node.data !== entry.original) node.data = entry.original
      }
      originals.clear()
      askedText = null
      if (deferredAsk?.marked) deferredAsk = null
      translating = false
      mask(false)
    } else if (type === ${JSON.stringify(RELEASE_MESSAGE)}) {
      if (askedText?.marked) askedText = null
      if (deferredAsk?.marked) deferredAsk = null
      mask(false)
    } else if (type === ${JSON.stringify(READING_MESSAGE)}) {
      const mode = event.data.mode
      const previous = readingMode
      readingMode = mode === 'vertical' || mode === 'fullscreen' ? mode : 'off'
      if (readingMode !== previous) tell()
    } else if (type === ${JSON.stringify(TURN_MESSAGE)}) {
      const turn = event.data.turn
      if (turn === 'previous') press('prev')
      else if (turn === 'next') press('next')
    } else if (type === ${JSON.stringify(OPEN_MESSAGE)}) {
      // The article's image of a page (F03-AC193). A tool is told in its own
      // way; for slides of no known tool the page goes where it is read from.
      const asked = numberOf(String(event.data.page))
      if (asked === null) return
      parent.postMessage({ type: ${JSON.stringify(OPENED_MESSAGE)}, page: asked, id: event.data.id }, ${JSON.stringify(viewerOrigin)})
      // For slides of no known tool the address is where the page is read
      // from, as it was before the service knew any tool: the version's top
      // with the page as the fragment, which drops what a tool such as
      // peitho keeps in the query.
      if (tool) tool.open(asked)
      else location.replace(location.origin + '/#' + asked)
    } else if (type === ${JSON.stringify(OFFLINE_MESSAGE.register)}) {
      import(${JSON.stringify(FRAME_SCRIPT_PATH)})
        .then((frame) => frame.startFrame())
        .then((state) => parent.postMessage({ type: ${JSON.stringify(OFFLINE_MESSAGE.state)}, state }, ${JSON.stringify(viewerOrigin)}))
        .catch(() => {})
    }
  })
  // reveal.js. Its API is global when the page loads it with a script tag,
  // and it tells the page of its own events (they bubble to the document):
  // 'ready' once it has laid the slides out, 'slidechanged' when a slide
  // shows. It reads the address once, on start, as a number from 0 (#3 is
  // the fourth slide), so the page asked for is opened when it is ready.
  const revealOf = () => {
    const deck = window.Reveal
    const known = deck && typeof deck.isReady === 'function' && typeof deck.getIndices === 'function' && typeof deck.slide === 'function'
    return known && deck.isReady() && document.querySelector('.reveal .slides') ? deck : null
  }
  // How many slides each column holds: a column that is a stack holds the
  // slides inside it, any other holds itself.
  const columnsOf = () => Array.from(document.querySelectorAll('.reveal .slides > section'), (column) => Math.max(1, column.querySelectorAll(':scope > section').length))
  const startReveal = () => {
    const deck = tool ? null : revealOf()
    if (!deck) return
    tool = {
      totalOf: () => totalOfColumns(columnsOf()),
      rootOf: (page) => {
        if (page === pageOf()) return deck.getCurrentSlide?.() ?? null
        const at = slideOfPage(columnsOf(), page)
        return at ? deck.getSlide?.(at.h, at.v) ?? null : null
      },
      pageOf: () => {
        const at = deck.getIndices()
        return pageOfSlide(columnsOf(), at.h, at.v)
      },
      open: (page) => {
        const slide = slideOfPage(columnsOf(), page)
        if (!slide) return
        // Without the slides' move from one to another, which would show, and
        // at the first step of the slide: going back to a slide, reveal.js
        // shows all its fragments unless told which one.
        const slides = document.querySelector('.reveal .slides')
        slides.classList.add('no-transition')
        deck.slide(slide.h, slide.v, -1)
        void slides.offsetWidth
        slides.classList.remove('no-transition')
      },
    }
    if (viewed) new MutationObserver(tell).observe(document.querySelector('.reveal .slides'), { childList: true, subtree: true })
    startTool()
  }
  // Turning pages by touch, for slides that only know the keyboard. Touches
  // reach this window because the viewer (and the embed page) make the
  // frame count as having a touch handler, which iOS Safari asks for. A
  // tap is read from the touches: iOS gives no click to a window. The turn
  // is the key the slides already answer to, sent after they have had a
  // moment to turn the page themselves, so slides with a touch of their own
  // are not turned twice.
  // Only inside a frame: a capture or a direct visit has the slides as the
  // top document and is left to them.
  let touch = null
  let spoiled = false
  let latched = false
  // When the touch correction last sent a key, by performance.now().
  let sentAt = -1
  const chainOf = (element) => {
    const chain = []
    for (let at = element; at instanceof Element; at = at.parentElement) {
      const style = getComputedStyle(at)
      chain.push({
        tag: at.localName,
        role: at.getAttribute('role'),
        onclick: at.hasAttribute('onclick'),
        editable: at.isContentEditable,
        pointer: style.cursor === 'pointer',
        scrollsX: at.scrollWidth > at.clientWidth + 1 && (style.overflowX === 'auto' || style.overflowX === 'scroll'),
      })
    }
    return chain
  }
  const zoomed = () => !!window.visualViewport && window.visualViewport.scale > 1.01
  const selecting = () => String(getSelection() ?? '') !== ''
  const press = (turn) => {
    const { key, code, keyCode } = keyOf(turn)
    const event = new KeyboardEvent('keydown', { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true })
    // An engine that leaves the legacy codes out of the init is given them.
    if (event.keyCode !== keyCode) Object.defineProperty(event, 'keyCode', { value: keyCode })
    if (event.which !== keyCode) Object.defineProperty(event, 'which', { value: keyCode })
    ;(document.body ?? document.documentElement).dispatchEvent(event)
  }
  if (framed) addEventListener('touchstart', (event) => {
    spoiled = event.touches.length > 1
    const first = event.changedTouches[0]
    touch = spoiled || !first ? null : { x: first.clientX, y: first.clientY, t: event.timeStamp, page: pageOf(), element: event.target, began: performance.now() }
  }, { passive: true })
  if (framed) addEventListener('touchcancel', () => {
    touch = null
    spoiled = false
  }, { passive: true })
  if (framed) addEventListener('touchend', (event) => {
    const began = touch
    const alone = !spoiled && event.touches.length === 0
    touch = null
    if (event.touches.length === 0) spoiled = false
    else spoiled = true
    const last = event.changedTouches[0]
    if (!began || !alone || !last) return
    const end = { x: last.clientX, y: last.clientY, t: event.timeStamp }
    if (readingMode !== 'off') return
    const gesture = gestureOf(began, end, innerWidth)
    if (!gesture || zoomed() || selecting()) return
    const chain = chainOf(began.element)
    if (gesture.tap ? tappedForItself(chain) : scrollsAcross(chain)) return
    if (!mayTurn(tool, began.page, latched)) return
    setTimeout(() => {
      if (readingMode !== 'off') return
      if (afterSettling(began.page, pageOf(), sentAt > began.began) === 'send') {
        sentAt = performance.now()
        press(gesture.turn)
      } else latched = true
    }, SETTLE_MS)
  }, { passive: true })
  if (viewed) {
    const pressed = (event) => {
      if (!event.isTrusted) return
      removeEventListener('keydown', pressed, true)
      parent.postMessage({ type: ${JSON.stringify(KEY_MESSAGE)} }, ${JSON.stringify(viewerOrigin)})
    }
    addEventListener('keydown', pressed, true)
  }
  // The slides have the keyboard, so the viewer does not hear the key for a note. It is
  // passed on once they have had it and left it alone.
  if (viewed) addEventListener('keydown', (event) => {
    if (!asksForNote(event)) return
    const at = event.composedPath()[0]
    if (at instanceof Element && isTheirs(at)) return
    setTimeout(() => {
      if (!event.defaultPrevented) parent.postMessage({ type: ${JSON.stringify(NOTE_KEY_MESSAGE)} }, ${JSON.stringify(viewerOrigin)})
    })
  })
  document.addEventListener('ready', startReveal)
  document.addEventListener('slidechanged', tell)
  addEventListener('load', startReveal)
  startReveal()
  // Slidev. Its only sign is a meta in the head (<meta property=
  // "slidev:version">), and this script runs before the head is read, so the
  // meta is waited for as the parser adds it: Slidev's own module runs only
  // after the whole document is parsed, so the address can be set before it
  // starts. Its router reads the path, not the fragment, and sends '/' on to
  // '/1', so the page asked for is put into the path first.
  const startSlidev = () => {
    if (tool || !document.querySelector('meta[property="slidev:version"]')) return
    tool = {
      totalOf: (page) => {
        if (readingMode !== 'vertical') return null
        const label = Array.from(document.querySelectorAll('div')).find((el) =>
          !el.closest('.slidev-page') && el.children.length === 2 && /^\\s*\\d+\\s*\\/\\s*\\d+\\s*$/.test(el.textContent ?? '')
        )?.textContent ?? null
        const numbers = Array.from(document.querySelectorAll('.slidev-page[data-slidev-no]'), (el) => el.getAttribute('data-slidev-no'))
        return slidevTotal(page, label, numbers)
      },
      pageOf: () => slidevPageIn(location.pathname, location.hash),
      rootOf: (page) => document.querySelector('.slidev-page[data-slidev-no="' + page + '"]'),
      // Its router reads the path. Before it runs, the path is enough (it
      // sends '/' on to '/1', so the page asked for is set first); once it
      // runs, it is told of the new path as it is of the back button: an
      // event without a state of its own makes it go to the address.
      open: (page) => {
        history.replaceState(history.state, '', slidevPathOf(page) + location.search)
        dispatchEvent(new PopStateEvent('popstate', { state: null }))
      },
    }
    if (viewed) {
      const reportVertical = () => {
        if (readingMode === 'vertical') tell()
      }
      const observePages = () => {
        new MutationObserver(reportVertical).observe(document.body, { childList: true, subtree: true })
        reportVertical()
      }
      if (document.body) observePages()
      else addEventListener('DOMContentLoaded', observePages, { once: true })
    }
    startTool()
  }
  const observer = new MutationObserver(() => {
    startSlidev()
    if (tool) observer.disconnect()
  })
  observer.observe(document, { childList: true, subtree: true })
  addEventListener('DOMContentLoaded', () => {
    startSlidev()
    observer.disconnect()
  })
  startSlidev()
  // suraido.js. Nothing in its built index.html says what made it, so it is
  // recognised once it runs, by what the deck itself sets: it writes its
  // scale to the root's own style as --suraido-scale when it fits itself to
  // the window, and its theme gives the root --suraido-fg and --suraido-bg.
  // Both are needed: a stylesheet or a script may name one by chance, and a
  // slide's own elements carry no mark of its name unless it uses the
  // built-in layout, so they are not looked at. It reads the fragment as a
  // number from 0 on start and on hashchange, so once it is recognised the
  // page asked for is put there, as a number from 0.
  const isSuraido = () => {
    const root = document.documentElement
    if (root.style.getPropertyValue('--suraido-scale').trim() === '') return false
    const style = getComputedStyle(root)
    return style.getPropertyValue('--suraido-fg').trim() !== '' && style.getPropertyValue('--suraido-bg').trim() !== ''
  }
  const startSuraido = () => {
    if (tool || !isSuraido()) return
    tool = {
      totalOf: (page) => {
        const pagers = document.querySelectorAll('#root > .deck > .pager')
        return pagers.length === 1 ? suraidoTotal(page, pagers[0].textContent) : null
      },
      pageOf: () => suraidoPageIn(location.hash),
      // The overview (the 'o' key) draws every slide at once: no page is the one on screen.
      // One deck is drawn again for every page, so no other page has a root.
      rootOf: (page) => {
        const deck = document.querySelector('#root > .deck')
        return page === pageOf() && deck && !deck.querySelector('.overview') ? deck : null
      },
      open: (page) => {
        if (suraidoPageIn(location.hash) === page) return
        ours = suraidoHashOf(page)
        location.replace(location.pathname + location.search + ours)
      },
    }
    const root = document.getElementById('root')
    if (viewed && root) new MutationObserver(tell).observe(root, { childList: true, subtree: true, characterData: true })
    startTool()
  }
  const suraidoWatch = new MutationObserver(() => {
    startSuraido()
    if (tool) suraidoWatch.disconnect()
  })
  // The scale is written to the root's style, which is no change of its children.
  suraidoWatch.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
  // A stylesheet that loads after the page was built sets the properties.
  document.addEventListener('load', startSuraido, true)
  addEventListener('load', () => {
    startSuraido()
    suraidoWatch.disconnect()
  })
  // Each event carries its own address: two changes close together are two
  // events, and the document's address is already the later one. A hash this
  // script set for a tool is not a request of anyone's.
  addEventListener('hashchange', (event) => {
    if (new URL(event.newURL).hash === ours) ours = null
    tell()
  })
  const watchTotal = () => {
    if (!viewed) return
    if (!tool && document.querySelector('svg[data-marpit-svg]')) {
      new MutationObserver(tell).observe(document, { childList: true, subtree: true })
    } else if (!tool) {
      const observer = new MutationObserver(tell)
      for (const section of sections()) {
        observer.observe(section, { attributeFilter: ['hidden', 'class', 'style'] })
      }
    }
    tell()
    watchPeitho()
    resumeText()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchTotal)
  else watchTotal()
  addEventListener('popstate', tell)
  tell()
  announce()
})()
`

/**
 * The hash of a script's text, spelled as a CSP hash source (`'sha256-…'`).
 * The validator of a served top page names the page script by it.
 */
export async function scriptHashSource(script: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(script),
  )
  return `'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`
}
