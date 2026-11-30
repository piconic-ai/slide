// The provider owns the document and its native controls. Request a page by
// URL only. A cross-origin frame does not reveal its current page or length.
const frame = document.querySelector('iframe')
const source = new URL(frame.dataset.sourceUrl)
const pages = document.querySelector('#pages')
const previous = document.querySelector('#previous')
const next = document.querySelector('#next')
const requested = document.querySelector('output')
const simple = document.querySelector('#simple')
const queryPage = source.searchParams.get('slide')
// reveal.js horizontal hashes count from zero. Its vertical stacks and
// fragments need the deck's native controls to know which slide comes next.
const horizontal =
  queryPage === null &&
  (/^#\/(?:0|[1-9][0-9]{0,3})?$/.test(source.hash) ||
    (source.hash === '' && frame.dataset.sourceFormat === 'reveal'))
const initial = queryPage ?? (source.hash.slice(1) || '1')
let page = horizontal ? Number(source.hash.slice(2)) + 1 : Number(initial)
const numbered = horizontal ? page <= 9999 : /^[1-9][0-9]{0,3}$/.test(initial)

function showRequest() {
  requested.textContent = String(page)
  previous.disabled = page === 1
  next.disabled = page === 9999
}

function requestPage(step) {
  page += step
  const url = new URL(source)
  if (queryPage !== null) url.searchParams.set('slide', String(page))
  else url.hash = horizontal ? '/' + (page - 1) : String(page)
  frame.src = url.href
  showRequest()
}

function showControls() {
  if (!numbered) return
  showRequest()
  pages.hidden = false
}

previous.addEventListener('click', () => requestPage(-1))
next.addEventListener('click', () => requestPage(1))
// As in the hosted viewer, mark the frame's area as touch-enabled for iOS.
frame.addEventListener('touchstart', () => {}, { passive: true })

if (simple) {
  simple.hidden = false
  simple.addEventListener('click', () => {
    frame.src = source.href
    simple.hidden = true
    showControls()
    frame.focus()
  })
} else {
  showControls()
}
