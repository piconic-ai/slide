// The header's account area starts empty. Ask who is signed in, then put
// the way in, or the bell and their icon,
// which opens their menu. The last answer is kept in this browser and drawn
// at once on the next page, so the area does not blink in on every visit; the
// fresh answer then corrects it. When no answer comes, what is drawn stays,
// and a first visit gets the way in.
const account = document.querySelector('[data-account]')
if (account) {
  const KEPT = 'slide:session'
  const HANDLE = /^[a-z0-9][a-z0-9-]{0,38}$/
  // The service serves every profile picture itself, from its own paths.
  const AVATARS = '/'
  const SVG = 'http://www.w3.org/2000/svg'
  const words = account.dataset
  const anchor = (href, text) => {
    const link = document.createElement('a')
    link.href = href
    link.textContent = text
    return link
  }
  // A bell drawn as two paths: the body, and the clapper under it.
  const bellIcon = () => {
    const svg = document.createElementNS(SVG, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '2')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')
    for (const d of [
      'M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7',
      'M10 20a2 2 0 0 0 4 0',
    ]) {
      const path = document.createElementNS(SVG, 'path')
      path.setAttribute('d', d)
      svg.append(path)
    }
    return svg
  }
  const signedIn = (login, handle, avatar, unread) => {
    const bell = anchor('/notifications', '')
    bell.className = 'bell'
    // The label carries the number, as the list's own title does.
    bell.setAttribute(
      'aria-label',
      unread ? words.unread.replace('{count}', unread) : words.notifications,
    )
    const bellFace = document.createElement('span')
    bellFace.append(bellIcon())
    if (unread) {
      const dot = document.createElement('span')
      dot.className = 'unread-dot'
      bellFace.append(dot)
    }
    bell.append(bellFace)
    const menu = document.createElement('details')
    menu.className = 'menu'
    menu.setAttribute('data-menu', '')
    const icon = document.createElement('summary')
    icon.className = 'avatar'
    icon.title = login
    icon.setAttribute('aria-label', `${words.menu} (${login})`)
    icon.setAttribute('aria-expanded', 'false')
    // Their picture covers the initial, which shows again if it fails.
    const face = document.createElement('span')
    face.textContent = login.slice(0, 1)
    if (avatar) {
      const picture = document.createElement('img')
      picture.alt = ''
      picture.referrerPolicy = 'no-referrer'
      picture.addEventListener('error', () => picture.remove())
      picture.src = avatar
      face.append(picture)
    }
    icon.append(face)
    const items = document.createElement('div')
    items.className = 'menu-items'
    if (handle) items.append(anchor(`/@${handle}`, words.profile))
    items.append(
      anchor('/my/slides', words.decks),
      anchor('/my/communities', words.communities),
      anchor('/settings', words.settings),
    )
    const logout = document.createElement('form')
    logout.method = 'post'
    logout.action = '/auth/logout'
    const button = document.createElement('button')
    button.textContent = words.logout
    logout.append(button)
    items.append(logout)
    menu.append(icon, items)
    return [bell, menu]
  }
  // The login page takes the page to come back to, which it accepts for the
  // top page, the settings, the communities run and share paths only; any
  // other page needs none.
  const loginPath = () => {
    const here = location.pathname
    if (here === '/') return '/login?to=top'
    if (here === '/settings') return '/login?to=settings'
    if (here === '/my/communities')
      return `/login?to=${encodeURIComponent(here)}`
    if (here.startsWith('/@')) return `/login?to=${encodeURIComponent(here)}`
    return '/login'
  }
  const signIn = () => {
    const link = anchor(loginPath(), words.signIn)
    link.className = 'sign-in'
    return link
  }
  // What is drawn, so an answer that changes nothing leaves an open menu be.
  let drawn = null
  const draw = (session) => {
    const login =
      session?.signedIn === true && typeof session.login === 'string'
        ? session.login
        : ''
    const handle =
      login && typeof session.handle === 'string' && HANDLE.test(session.handle)
        ? session.handle
        : ''
    const avatar =
      login &&
      typeof session.avatarUrl === 'string' &&
      session.avatarUrl.startsWith(AVATARS)
        ? session.avatarUrl
        : ''
    const unread =
      login && Number.isInteger(session.unread) && session.unread > 0
        ? session.unread
        : 0
    const next = `${login}\n${handle}\n${avatar}\n${unread}`
    if (next === drawn) return
    drawn = next
    account.replaceChildren(
      ...(login ? signedIn(login, handle, avatar, unread) : [signIn()]),
    )
  }
  // Storage may be blocked, and what it holds is only a hint for drawing.
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null')
    if (kept) draw(kept)
  } catch {}
  // Set while signing out is being sent, and from then on once it worked.
  let signingOut = false
  const answer = fetch('/api/session', { credentials: 'same-origin' }).then(
    (response) => {
      if (!response.ok) throw new Error(`session answered ${response.status}`)
      return response.json()
    },
  )
  // The page asks who is signed in once. Another script of the page that
  // needs to know, such as the drop zone's, reads the same answer here;
  // null stands for no answer.
  window.slideSession = answer.catch(() => null)
  answer
    .then((session) => {
      // An answer from before the sign-out would bring the author back.
      if (signingOut) return
      draw(session)
      try {
        localStorage.setItem(KEPT, JSON.stringify(session))
      } catch {}
    })
    // No answer, or a refusal such as 429.
    .catch(() => {
      if (drawn === null) draw(null)
    })
  // Signing out is sent by this script, not as a form: the viewer, the
  // help, the legal and the error pages let no form be sent. The form stays
  // for where no script runs. What this browser kept of the session is
  // forgotten only once the session has ended, so a failed attempt leaves
  // the author shown as they still are: signed in. The page is then read
  // again, as a visitor. The page's own question about the session may
  // still be unanswered when signing out is pressed, as the icon is drawn
  // from the last visit; its answer is then left unused.
  const forget = () => {
    try {
      localStorage.removeItem(KEPT)
    } catch {}
  }
  const signOut = async (form) => {
    if (signingOut) return
    signingOut = true
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        credentials: 'same-origin',
        // The answer is a redirect to the top page; it is not followed.
        redirect: 'manual',
        body: new URLSearchParams(),
      })
      if (!response.ok && response.type !== 'opaqueredirect')
        throw new Error(`sign-out answered ${response.status}`)
      forget()
      location.reload()
    } catch {
      signingOut = false
    }
  }
  document.addEventListener('submit', (event) => {
    const action = event.target.getAttribute?.('action')
    if (action === '/auth/logout') {
      event.preventDefault()
      signOut(event.target)
    }
    // Leaving the service is a form of its own page; its answer is the top
    // page, drawn for a visitor.
    if (action === '/account/delete') forget()
  })
}
// Menus are <details data-menu>: the account menu in the header, and the
// share and "more" menus under the slides. Each says whether it is open in
// aria-expanded on its summary. An open one closes on a click outside it and
// on Escape, which hands the focus back to its summary; opening one closes
// the others. The toggle event does not bubble, hence the capturing listener,
// which also covers the header's menu, drawn after this script ran.
document.addEventListener(
  'toggle',
  (event) => {
    const menu = event.target
    if (!(menu instanceof HTMLDetailsElement) || !menu.matches('[data-menu]'))
      return
    menu.querySelector('summary')?.setAttribute('aria-expanded', menu.open)
    if (!menu.open) return
    for (const other of document.querySelectorAll('details[data-menu][open]'))
      if (other !== menu) other.open = false
  },
  true,
)
document.addEventListener('click', (event) => {
  for (const menu of document.querySelectorAll('details[data-menu][open]'))
    if (!menu.contains(event.target)) menu.open = false
})
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  for (const menu of document.querySelectorAll('details[data-menu][open]')) {
    menu.open = false
    menu.querySelector('summary')?.focus()
  }
})
// A press inside the slides never reaches this page: the frame is another
// origin's. The window loses focus to the frame instead, which is taken as
// the press outside that closes an open menu. Losing focus to another window
// leaves the frame unfocused and the menus as they are. Firefox names the
// frame as the active element only after the event, hence the next task.
addEventListener('blur', () => {
  setTimeout(() => {
    if (!(document.activeElement instanceof HTMLIFrameElement)) return
    for (const menu of document.querySelectorAll('details[data-menu][open]'))
      menu.open = false
  }, 0)
})
// What binds to a page's own markup is bound by a function given a root:
// the document, for a page loaded whole, and again, by the router
// (/components/assets/router.js), for the markup a move between pages puts
// in the frame. Listeners on the document or the window are set once, above
// and below, and look up what they need when they run, so a page moved to
// needs none of them again. An element is bound once, however many times
// its root is bound.
const bindings = []
const unseen = () => {
  const seen = new WeakSet()
  return (element) => !seen.has(element) && Boolean(seen.add(element))
}
window.slidePage = {
  // Binds the page on screen now, and the markup of each move after.
  onMount(bind) {
    bindings.push(bind)
    bind(document)
  },
  mount(region) {
    for (const bind of bindings) bind(region)
  },
}
// The language switcher in the footer stays through a move between pages,
// so it is pointed at the page now on screen when it is used. Without
// scripts its links already name the page they were drawn for.
document.addEventListener(
  'click',
  (event) => {
    const link = event.target.closest?.('a[hreflang]')
    if (!link || !link.closest('.site-footer')) return
    const url = new URL(location.href)
    const lang = link.getAttribute('hreflang')
    // Under /link/ the whole query is the link's own, `lang` included, so
    // the switch goes through /link, which keeps the choice and comes back.
    if (url.pathname.startsWith('/link/')) {
      const to = url.pathname + url.search
      link.href = `/link?${new URLSearchParams({ to, lang })}`
      return
    }
    url.searchParams.set('lang', lang)
    link.href = url.pathname + url.search
  },
  true,
)
// Copies the value of the input that a [data-copy] button names, then shows
// the button's copied face (its .copy-done text, in the page's language), for two
// seconds. The same text goes to the status line the button names in
// data-copy-status, which a screen reader reads out. Where the clipboard is
// unavailable, the value is selected for a manual copy; a field kept hidden
// until then is shown.
// Each status line empties two seconds after it was last written, whichever
// button wrote it, so the same words are read out again on the next copy.
const statusTimers = new WeakMap()
function say(status, words) {
  status.textContent = words
  clearTimeout(statusTimers.get(status))
  statusTimers.set(
    status,
    setTimeout(() => {
      status.textContent = ''
    }, 2000),
  )
}
const newCopyButton = unseen()
function bindCopyButtons(root) {
  for (const button of root.querySelectorAll('[data-copy]')) {
    if (!newCopyButton(button)) continue
    let timer = 0
    button.addEventListener('click', async () => {
      const input = document.getElementById(button.dataset.copy)
      if (!input) return
      try {
        await navigator.clipboard.writeText(input.value)
        if (!button.dataset.copied) return
        // The button already holds both texts; showing one never resizes it.
        button.toggleAttribute('data-copied-now', true)
        clearTimeout(timer)
        timer = setTimeout(() => {
          button.toggleAttribute('data-copied-now', false)
        }, 2000)
        const status = document.getElementById(button.dataset.copyStatus ?? '')
        if (status) say(status, button.dataset.copied)
      } catch {
        // Refused, or no clipboard here: the value is left selected to copy by hand.
        input.hidden = false
        input.focus()
        input.select()
      }
    })
  }
}
// A cover is an image over a face that carries the deck's name. An image
// that cannot be read is hidden, so the name shows and no broken-image mark
// does. Error events do not bubble, hence the capturing listener; it also
// covers cards drawn after this script ran.
document.addEventListener(
  'error',
  (event) => {
    const image = event.target
    if (image instanceof HTMLImageElement && image.hasAttribute('data-cover'))
      image.hidden = true
  },
  true,
)
function hideBrokenCovers(root) {
  for (const image of root.querySelectorAll('img[data-cover]'))
    if (image.complete && image.naturalWidth === 0) image.hidden = true
}
// Keyboard navigation of a deck works once its frame has focus.
// iOS Safari sends touches into a cross-origin frame only where it finds a
// touch listener, and it does not count the frame's own window or document
// listeners. A deck that pages on window touch events then never moves. An
// empty listener on the frame element marks its area as handling touches.
const newAutofocusFrame = unseen()
function focusDeckFrame(root) {
  const frame = root.querySelector('iframe[data-autofocus]')
  if (!frame) return
  frame.focus()
  if (newAutofocusFrame(frame))
    frame.addEventListener('touchstart', () => {}, { passive: true })
}
// A reader who follows a deck's link to another deck: the deck's frame loads
// the service's own page, which asks to open the path. Only the frame of the
// deck this page is about may ask, from this origin, and only for a share
// path.
// Slides only their author may open start from a form that posts a one-time
// token to the slides' own origin, into the frame; see viewerPage.
// When the form was sent, for the page on screen; 0 where there is none.
let launchedAt = 0
const newLaunch = unseen()
function launchOwnerSlides(root) {
  for (const form of root.querySelectorAll('form[data-launch]')) {
    if (!newLaunch(form)) continue
    launchedAt = Date.now()
    form.submit()
  }
}
// The profile picture is shrunk in the browser and sent as soon as a file is
// chosen: the middle square of the picture, turned the way the browser shows
// it, drawn at the page's size and written as PNG (WebP cannot be written in
// Safari, and JPEG turns transparency black). Writing it anew leaves the
// original's metadata behind. A file that is not a PNG, JPEG or WebP, too
// large, unreadable, or too wide is not sent: the reason shows under the
// field, in the page's own words. The service keeps only such a PNG, so the
// field stays disabled where this script does not run or cannot shrink.
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const canShrinkPictures = () =>
  typeof createImageBitmap === 'function' &&
  typeof DataTransfer === 'function' &&
  typeof HTMLCanvasElement.prototype.toBlob === 'function'
// The picture as the browser shows it. A browser that does not know the
// orientation option applies the picture's own orientation by default.
async function pictureBitmap(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    return createImageBitmap(file)
  }
}
// The square PNG, or the name of the reason it cannot be made.
async function squarePicture(file, limits) {
  let bitmap
  try {
    bitmap = await pictureBitmap(file)
  } catch {
    return { refusal: 'unreadable' }
  }
  try {
    const { width, height } = bitmap
    if (width > limits.maxSide || height > limits.maxSide)
      return { refusal: 'tooWide' }
    // The middle of the picture in the shape asked for (width over height).
    const { aspect } = limits
    const cropWidth = width / height > aspect ? height * aspect : width
    const cropHeight = cropWidth / aspect
    const outWidth = limits.noUpscale
      ? Math.max(1, Math.min(limits.side, Math.round(cropWidth)))
      : limits.side
    const outHeight = Math.max(1, Math.round(outWidth / aspect))
    const canvas = document.createElement('canvas')
    canvas.width = outWidth
    canvas.height = outHeight
    const context = canvas.getContext('2d')
    if (!context) return { refusal: 'cannotShrink' }
    context.imageSmoothingQuality = 'high'
    context.drawImage(
      bitmap,
      (width - cropWidth) / 2,
      (height - cropHeight) / 2,
      cropWidth,
      cropHeight,
      0,
      0,
      outWidth,
      outHeight,
    )
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    )
    return blob?.type === 'image/png'
      ? { file: new File([blob], 'picture.png', { type: 'image/png' }) }
      : { refusal: 'cannotShrink' }
  } finally {
    bitmap.close()
  }
}
// Why a chosen file is not even read, or '' when it may be.
const pictureFileRefusal = (file, limits) =>
  file.type !== '' && !PICTURE_TYPES.includes(file.type)
    ? 'unsupported'
    : file.size > limits.maxBytes
      ? 'tooLarge'
      : ''
// Whether the file's first bytes are those of a PNG, a JPEG or a WebP: what
// it is named and what type it claims are not trusted.
async function isPictureFile(file) {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const at = (offset, bytes) =>
    bytes.every((byte, index) => head[offset + index] === byte)
  return (
    at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
    at(0, [0xff, 0xd8, 0xff]) ||
    (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]))
  )
}
// With data-sniff, the bytes decide the type and the size is checked;
// without, the type the file claims, as before.
async function chosenFileRefusal(file, limits) {
  if (!limits.sniff) return pictureFileRefusal(file, limits)
  if (file.size > limits.maxBytes) return 'tooLarge'
  try {
    return (await isPictureFile(file)) ? '' : 'unsupported'
  } catch {
    return 'unreadable'
  }
}
const newPictureInput = unseen()
function bindPictureUpload(root) {
  for (const input of root.querySelectorAll('input[data-picture-upload]')) {
    if (!newPictureInput(input)) continue
    const form = document.getElementById(input.getAttribute('form'))
    const notice = document.getElementById(
      input.dataset.notice ?? 'picture-client-error',
    )
    const words = input.dataset
    const show = (refusal) => {
      if (!notice) return
      notice.textContent = refusal ? (words[refusal] ?? '') : ''
      notice.hidden = !refusal
    }
    if (!form) continue
    if (!canShrinkPictures()) {
      show('cannotShrink')
      continue
    }
    const limits = {
      side: Number(words.side),
      maxSide: Number(words.maxSide),
      maxBytes: Number(words.maxBytes),
      // A community's cover is 4:1 and never drawn larger than it was.
      aspect: Number(words.aspect ?? 1) || 1,
      noUpscale: 'noUpscale' in words,
      sniff: 'sniff' in words,
    }
    input.disabled = false
    let sending = false
    input.addEventListener('change', async () => {
      const chosen = input.files?.[0]
      if (!chosen || sending) return
      // Once chosen, a second choice waits for the page that answers.
      sending = true
      const early = await chosenFileRefusal(chosen, limits)
      const square = early
        ? { refusal: early }
        : await squarePicture(chosen, limits)
      show(square.refusal)
      if (square.refusal) {
        input.value = ''
        sending = false
        return
      }
      // Only the square goes: it takes the chosen file's place in the field.
      // Safari before 16 has no requestSubmit; a browser that will not take
      // the square into the field says so, and another file can be chosen.
      try {
        const files = new DataTransfer()
        files.items.add(square.file)
        input.files = files.files
        if (typeof form.requestSubmit === 'function') form.requestSubmit()
        else form.submit()
      } catch {
        show('cannotShrink')
        input.value = ''
        sending = false
      }
    })
  }
}
// A form that publishes is sent once: a second press would be refused.
const newOnceForm = unseen()
function sendOnce(root) {
  for (const form of root.querySelectorAll('form'))
    if (form.querySelector('button[data-once]') && newOnceForm(form))
      form.addEventListener('submit', () => {
        setTimeout(() => {
          for (const button of form.querySelectorAll('button'))
            button.disabled = true
        })
      })
}
// That session lasts five minutes and is not renewed. Shown again after
// that, the page is made again, which opens the slides with a new token.
const reopenIfOld = () => {
  if (
    launchedAt > 0 &&
    document.querySelector('form[data-launch]') &&
    document.visibilityState === 'visible' &&
    Date.now() - launchedAt > 240000
  )
    location.reload()
}
document.addEventListener('visibilitychange', reopenIfOld)
addEventListener('pageshow', (event) => event.persisted && reopenIfOld())
const deckFrames = (root) => root.querySelectorAll('iframe[data-deck]')
const SHARE_PATH =
  /^\/@[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9-]{0,63}(?:\/[1-9][0-9]{0,3})?$/
// A viewer always starts its frames on decks. Going back, some browsers
// bring a frame up on the service's page instead: by restoring this page
// as it was when the reader left, or by loading the frame from history. That
// is a return to the deck, not the link followed again. So a request counts
// only after the deck has loaded in the frame, and each load allows one; any
// other request loads the deck again in the frame's place.
// A frame's location is readable only while it is on this origin.
function onServicePage(frame) {
  try {
    return frame.contentWindow?.location.origin === location.origin
  } catch {
    return false
  }
}
// A frame whose location cannot be read has left this origin for a deck.
function onDeck(frame) {
  try {
    void frame.contentWindow.location.href
    return false
  } catch {
    return true
  }
}
const shown = new WeakSet()
function deckLoaded(event) {
  // The service's page may finish loading before its request arrives.
  const frame = event.currentTarget
  if (!onServicePage(frame)) shown.add(frame)
}
const newDeckFrame = unseen()
function registerDecks(root) {
  for (const frame of deckFrames(root)) {
    if (!newDeckFrame(frame)) continue
    // This script may start after a deck has loaded, and would miss its load.
    if (onDeck(frame)) shown.add(frame)
    frame.addEventListener('load', deckLoaded)
  }
}
function restoreDeck(frame) {
  // A frame with no address was opened by a form, whose token is used up.
  if (frame.hasAttribute('src') && onServicePage(frame))
    frame.contentWindow.location.replace(frame.src)
}
addEventListener('pageshow', () => deckFrames(document).forEach(restoreDeck))
// A request that is not followed puts the deck back once. A deck that sends
// its frame away again by itself is left there, not loaded in a loop.
const putBack = new WeakSet()
function refuse(frame) {
  if (putBack.has(frame)) return
  putBack.add(frame)
  restoreDeck(frame)
}
// A post reports its own rendered height. Blocked or unavailable posts keep
// their ordinary link without reserving an empty card.
addEventListener('message', (event) => {
  if (event.origin !== 'https://platform.twitter.com') return
  const message = event.data?.['twttr.embed']
  if (message?.method !== 'twttr.private.resize') return
  const height = message.params?.[0]?.height
  if (!Number.isFinite(height) || height < 1) return
  const frame = Array.from(
    document.querySelectorAll('iframe[data-x-post]'),
  ).find((item) => item.contentWindow === event.source)
  if (frame) frame.height = String(Math.min(Math.ceil(height), 4096))
})

addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.data?.type !== 'slide:open')
    return
  const frame = Array.from(deckFrames(document)).find(
    (deck) => deck.contentWindow === event.source,
  )
  if (!frame) return
  if (frame.id !== 'deck' || !shown.has(frame)) return refuse(frame)
  const path = event.data.path
  if (typeof path !== 'string' || !SHARE_PATH.test(path)) return
  shown.delete(frame)
  location.assign(path)
})
// The slides tell which page they show, when their author added the script
// for it. The address, the page's URL to copy and the post links follow, so
// what the reader shares opens on the page they were looking at. The URL of
// the slides as a whole stays as it is. Only the frame of the slides this
// page is about is heard, from the origin it was given. The frame is looked
// up when a message arrives, so one listener serves every viewer the page
// shows, one after another.
const slidesFrame = () => document.querySelector('iframe#deck[data-share]')
const slidesOrigin = (main) => new URL(main.dataset.origin ?? main.src).origin
addEventListener('message', (event) => {
  const main = slidesFrame()
  if (!main) return
  if (event.source !== main.contentWindow) return
  if (event.origin !== slidesOrigin(main)) return
  if (event.data?.type !== 'slide:page') return
  const page = event.data.page
  if (!Number.isInteger(page) || page < 1 || page > 9999) return
  const path = page === 1 ? main.dataset.share : `${main.dataset.share}/${page}`
  sharePage(path)
  // Confirming an action should return to the page the reader last saw.
  for (const link of document.querySelectorAll('a[data-slide-return]'))
    updateSlideReturn(link, path)
  // Some browsers refuse when slides turn pages faster than they allow.
  try {
    history.replaceState(history.state, '', path + location.search)
  } catch {}
})
// The requests to move to a page that wait for the slides' answer, by their
// number: the fallback move of each is cancelled when its answer comes, or
// when a newer request is made (only the latest is of the reader's interest).
const waiting = new Map()
let requests = 0
addEventListener('message', (event) => {
  const main = slidesFrame()
  if (!main || event.source !== main.contentWindow) return
  if (event.origin !== slidesOrigin(main)) return
  if (event.data?.type !== 'slide:opened') return
  clearTimeout(waiting.get(event.data.id))
  waiting.delete(event.data.id)
})
// A page of these slides shown as an image in the article: pressing it asks
// the slides above to move to that page, then brings them into view. The
// request is a message the slides' page script answers (it knows how the tool
// that made them keeps its pages). Without this script the link opens the
// page's own viewer, which shows the same page.
document.addEventListener('click', (event) => {
  const link =
    event.target instanceof Element
      ? event.target.closest('a[data-article-page]')
      : null
  if (!link || event.defaultPrevented || event.button !== 0) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const main = slidesFrame()
  const page = Number(link.dataset.articlePage)
  if (!main || !Number.isInteger(page) || page < 1 || page > 9999) return
  event.preventDefault()
  for (const timer of waiting.values()) clearTimeout(timer)
  waiting.clear()
  const id = ++requests
  main.contentWindow.postMessage(
    { type: 'slide:open', page, id },
    slidesOrigin(main),
  )
  // Slides that run no page script (a piece of HTML the service serves as it
  // was put up) cannot answer; they are moved as they always were, by the
  // address of the top of the version with the page as the fragment.
  const target = `${slidesOrigin(main)}/#${page}`
  waiting.set(
    id,
    setTimeout(() => {
      waiting.delete(id)
      try {
        main.contentWindow.location.replace(target)
      } catch {
        main.src = target
      }
    }, 500),
  )
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  main.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
})
// A frame that could not show owner-only slides says so, by the notice
// above the slides.
addEventListener('message', (event) => {
  const main = slidesFrame()
  if (!main) return
  if (event.source !== main.contentWindow) return
  if (event.origin !== slidesOrigin(main)) return
  if (event.data?.type !== 'slide:preview-unavailable') return
  // The slides' own page may send this too; all it can do is show the
  // author this notice, so only the two known reasons are read.
  // A frame session lasts five minutes and the browser drops its cookie
  // then too, so a frame that finds no cookie after that has not met a
  // browser that keeps none: its time ran out.
  const ran = launchedAt > 0 && Date.now() - launchedAt > 300000
  const reason =
    event.data.reason === 'expired' || ran ? 'expired' : 'unsupported'
  for (const notice of document.querySelectorAll(
    '[data-preview-unavailable]',
  )) {
    notice.hidden = false
    for (const line of notice.querySelectorAll('[data-reason]'))
      line.hidden = line.dataset.reason !== reason
  }
})
// What the slides told before this script was listening is asked again.
const newSlidesFrame = unseen()
function askSlidesPage(root) {
  const main = root.querySelector('iframe#deck[data-share]')
  if (main && newSlidesFrame(main))
    main.contentWindow?.postMessage(
      { type: 'slide:page-request' },
      slidesOrigin(main),
    )
}
// The share menu learns the page on screen: its URL can now be copied, and
// a post carries it. Slides that never tell a page leave that item hidden
// and the posts on the URL of the slides.
function sharePage(path) {
  const pageUrl = document.getElementById('share-page-url')
  if (!pageUrl) return
  pageUrl.value = new URL(path, pageUrl.value).href
  for (const item of document.querySelectorAll('[data-share-page]'))
    item.hidden = false
  for (const link of document.querySelectorAll('a[data-share-post]'))
    link.href = link.dataset.sharePost + encodeURIComponent(pageUrl.value)
}
// Hands the title and the URL of the page on screen to the system's share
// sheet. Hidden where the browser has none. A reader who closes the sheet
// without choosing has done nothing wrong, so its refusal is not reported.
const newShareButton = unseen()
function bindNativeShare(root) {
  for (const button of root.querySelectorAll('[data-share-native]')) {
    if (typeof navigator.share !== 'function' || !newShareButton(button))
      continue
    button.hidden = false
    button.addEventListener('click', () => {
      const url = document.getElementById('share-page-url')?.value
      if (!url) return
      navigator.share({ title: button.dataset.shareTitle, url }).catch(() => {})
    })
  }
}
function updateSlideReturn(link, path) {
  const url = new URL(link.dataset.muteHref ?? link.href, location.href)
  url.searchParams.set('slide', path)
  const href = url.pathname + url.search
  // While muted the live link goes to settings. Keep the mute fallback current.
  if (link.hasAttribute('data-mute-href')) link.dataset.muteHref = href
  if (link.dataset.muted !== 'true') link.href = href
}

function showFollowing(link, following) {
  const data = link.dataset
  data.following = String(following)
  link.textContent = following ? data.followingLabel : data.followLabel
  link.title = following ? data.releaseLabel : data.followLabel
  link.setAttribute('aria-label', link.title)
}

function showMuted(link, muted, result) {
  const data = link.dataset
  data.muted = String(muted)
  link.href = muted ? data.releaseHref : data.muteHref
  link.textContent = muted ? data.releaseLabel : data.muteLabel
  link.title = muted ? data.releaseName : data.muteEffect
  link.setAttribute('aria-label', muted ? data.releaseName : data.muteLabel)
  link.parentElement.querySelector('[data-mute-status]').hidden = !muted
  // A mute removes the follow; a release reports the follow that is stored.
  const follow = document.querySelector('a[data-follow-handle]')
  if (!follow) return
  showFollowing(follow, !muted && result.following === true)
  follow.hidden = muted
}

// A mute removes a follow, so only one of the two requests can be in flight.
let pendingToggle = null
function clearPendingToggle() {
  pendingToggle?.removeAttribute('aria-busy')
  pendingToggle = null
}

async function postAuthorChange(path, form) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      body: form,
    })
    return response.status === 200 ? await response.json() : null
  } catch {
    return null
  }
}

function bindAuthorToggle(link, field, collection, render) {
  link.addEventListener('click', async (event) => {
    if (
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return
    event.preventDefault()
    if (pendingToggle) return
    pendingToggle = link
    link.setAttribute('aria-busy', 'true')
    link.focus()
    const wanted = link.dataset[field] !== 'true'
    const form = new URL(link.dataset.muteHref ?? link.href, location.href)
      .searchParams
    const path = wanted
      ? collection
      : `${collection}/${form.get('handle')}/release`
    const result = await postAuthorChange(path, form)
    if (result?.[field] !== wanted) {
      location.assign(link.href)
      return
    }
    if (field === 'muted' && !(await refreshReaderLists())) {
      reopenViewer()
      return
    }
    render(link, wanted, result)
    clearPendingToggle()
  })
}

const newFollowLink = unseen()
const newMuteLink = unseen()
function bindAuthorLinks(root) {
  const follow = root.querySelector('a[data-follow-handle]')
  if (follow && newFollowLink(follow))
    bindAuthorToggle(follow, 'following', '/follows', showFollowing)
  const mute = root.querySelector('a[data-mute-handle]')
  if (mute && newMuteLink(mute))
    bindAuthorToggle(mute, 'muted', '/mutes', showMuted)
}
addEventListener('pageshow', (event) => {
  if (event.persisted) clearPendingToggle()
})
// A modal over the page: the sign-in prompt or the check of a link's address,
// one at a time. Opening moves the focus into the modal, stops the page
// behind it from scrolling and from taking focus; Esc, its close button and
// a press on the backdrop close it, and the focus returns to what opened it.
// Tab goes round inside the modal.
let modal = null
const modalFocusables = (dialog) =>
  dialog.querySelectorAll('a[href], button:not([disabled])')
function closeModal() {
  if (!modal) return
  const { dialog, opener, inerted, overflow } = modal
  modal = null
  dialog.remove()
  for (const element of inerted) element.inert = false
  document.body.style.overflow = overflow
  opener.focus()
}
// How long after the link check opens a press of the pointer that starts in
// it is taken for the rest of the press that opened it (a double click or a
// double tap), not for a choice.
const MODAL_SETTLING_MS = 500
// `first` takes the focus (else the first button or link); with `settling`,
// presses that start right after opening are let go (MODAL_SETTLING_MS).
function showModal(
  dialog,
  opener,
  close,
  { first = null, settling = false } = {},
) {
  const openedAt = performance.now()
  document.body.append(dialog)
  const inerted = [...document.body.children].filter(
    (element) => element !== dialog && !element.inert,
  )
  for (const element of inerted) element.inert = true
  const overflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  modal = { dialog, opener, inerted, overflow }
  // Only a press that began on the backdrop and ended on it closes: a drag
  // from the panel out onto the backdrop does not.
  let pressedBackdrop = false
  let pressedEarly = false
  dialog.addEventListener('pointerdown', (event) => {
    pressedBackdrop = event.target === dialog
    pressedEarly = settling && performance.now() - openedAt < MODAL_SETTLING_MS
  })
  // A press of the keyboard comes with no pointerdown and is always a choice.
  dialog.addEventListener(
    'click',
    (event) => {
      if (!pressedEarly) return
      pressedEarly = false
      pressedBackdrop = false
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true,
  )
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && pressedBackdrop) closeModal()
    pressedBackdrop = false
  })
  close?.addEventListener('click', closeModal)
  ;(first ?? modalFocusables(dialog)[0])?.focus()
}
// A press with a modifier, or another button, is the browser's own.
const isPlainPress = (event) =>
  event.button === 0 &&
  !event.altKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.shiftKey
// A link that asks for a sign-in (data-login-prompt="follow", "mute",
// "report") opens a modal built from the page's own template of that kind,
// instead of being followed. The template holds the words and the way to
// sign in; nothing is sent and the server is not asked. Closing returns the
// focus to the menu's summary when the link sat in a menu, which closes. A
// link pressed with a modifier, or without scripts, is followed as before: it
// leads to the page that asks for the sign-in. One listener on the document
// serves every page the router shows.
function openLoginPrompt(trigger) {
  const template = document.querySelector(
    `template[data-login-prompt-for="${trigger.dataset.loginPrompt}"]`,
  )
  const dialog = template?.content.firstElementChild?.cloneNode(true)
  if (!dialog || modal) return false
  // A viewer's links follow the page on screen (see updateSlideReturn), so
  // the way back from signing in is that page, not the one first loaded.
  const slide = new URL(trigger.href, location.href).searchParams.get('slide')
  const signIn = dialog.querySelector('a[href^="/login?to="]')
  if (slide && signIn) signIn.href = `/login?to=${encodeURIComponent(slide)}`
  const menu = trigger.closest('details[data-menu]')
  const opener = menu?.querySelector('summary') ?? trigger
  if (menu) menu.open = false
  showModal(dialog, opener, dialog.querySelector('[data-login-prompt-close]'))
  return true
}
document.addEventListener('click', (event) => {
  const trigger = event.target.closest?.('a[data-login-prompt]')
  if (!trigger || !isPlainPress(event)) return
  if (openLoginPrompt(trigger)) event.preventDefault()
})
document.addEventListener('click', (event) => {
  const button = event.target.closest?.('button[data-external-player]')
  if (!button) return
  const frame = document.createElement('iframe')
  frame.className = 'external-talk-player'
  frame.title = button.dataset.playerTitle
  frame.src = button.dataset.externalPlayer
  frame.referrerPolicy = 'no-referrer'
  frame.allowFullscreen = true
  button.replaceWith(frame)
  frame.focus()
})

// A related link or a link of the article out of the service (data-link-check)
// shows the whole address it leads to before it is followed (F27-AC53,
// F26-AC97). The address is the link's href as the page holds it, which the
// server sanitized; "Open" is a plain link to it with the same rel, so the
// reader goes where the link would have taken them, including its tab. Without
// scripts, or with a modifier, the link is followed at once.
function openLinkCheck(link) {
  const template = document.querySelector('template[data-link-check-prompt]')
  const dialog = template?.content.firstElementChild?.cloneNode(true)
  const href = link.getAttribute('href')
  const open = dialog?.querySelector('a[data-link-check-open]')
  const shown = dialog?.querySelector('[data-link-check-url]')
  if (!dialog || !open || !shown || !href || modal) return false
  shown.textContent = href
  open.setAttribute('href', href)
  open.rel = link.rel
  if (link.target === '_blank') open.target = '_blank'
  // Closed once the press has started the way there; removing the link
  // during its own click would stop it.
  open.addEventListener('click', () => setTimeout(closeModal, 0))
  // Cancel takes the focus: a second Enter, or a key held down, does not
  // confirm what the reader has not read.
  const cancel = dialog.querySelector('[data-link-check-close]')
  showModal(dialog, link, cancel, { first: cancel, settling: true })
  return true
}
document.addEventListener('click', (event) => {
  const link = event.target.closest?.('a[data-link-check]')
  if (!link || event.defaultPrevented || !isPlainPress(event)) return
  if (openLinkCheck(link)) event.preventDefault()
})
addEventListener('pageshow', (event) => {
  if (event.persisted) closeModal()
})
document.addEventListener(
  'keydown',
  (event) => {
    if (!modal) return
    if (event.key === 'Escape') {
      event.preventDefault()
      closeModal()
    }
    if (event.key !== 'Tab') return
    // The focus is moved here, not left to the browser: some (WebKit) skip
    // links on Tab, and would leave the modal.
    event.preventDefault()
    const items = [...modalFocusables(modal.dialog)]
    const at = items.indexOf(document.activeElement)
    const step = event.shiftKey ? -1 : 1
    const next = at === -1 ? 0 : (at + step + items.length) % items.length
    items[next]?.focus()
  },
  true,
)
// Shows the deck alone. Where the browser cannot fullscreen an iframe (iPhone
// Safari), the deck fills the window instead, and a button leaves it.
const newFullscreenButton = unseen()
function bindFullscreen(root) {
  if (!document.querySelector('[data-pseudo-fullscreen]'))
    document.documentElement.style.overflow = ''
  for (const button of root.querySelectorAll('[data-fullscreen]')) {
    const target = document.getElementById(button.dataset.fullscreen)
    if (!target) continue
    if (!newFullscreenButton(button)) continue
    button.hidden = false
    if (target.requestFullscreen && document.fullscreenEnabled) {
      button.addEventListener('click', async () => {
        await target.requestFullscreen().catch(() => {})
        target.focus()
      })
      continue
    }
    bindWindowFullscreen(button)
  }
}
function setWindowFullscreen(on) {
  const target = document.querySelector('[data-deck]')
  const exit = document.querySelector('[data-fullscreen-exit]')
  if (!target || !exit) return
  target.toggleAttribute('data-pseudo-fullscreen', on)
  exit.hidden = !on
  document.documentElement.style.overflow = on ? 'hidden' : ''
  // Focus stays out of the (cross-origin) deck so Escape reaches this page.
  if (on) exit.focus()
}
function bindWindowFullscreen(button) {
  button.addEventListener('click', () => setWindowFullscreen(true))
  const exit = document.querySelector('[data-fullscreen-exit]')
  exit?.addEventListener('click', () => {
    setWindowFullscreen(false)
    button.focus()
  })
}
// Set once. A page move replaces the markup, never <html>, so the scroll lock
// is released when no deck is left in the window.
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setWindowFullscreen(false)
})

const readerListNames = ['cites', 'cited-by', 'same-event', 'same-community']
function readerLists(page) {
  const wrappers = page.querySelectorAll('[data-reader-lists]')
  if (wrappers.length !== readerListNames.length)
    throw new Error('Unexpected reader lists')
  return readerListNames.map((name) => {
    const wrapper = page.querySelector(`[data-reader-lists="${name}"]`)
    if (!wrapper) throw new Error('Missing reader list')
    return wrapper
  })
}

// Reopen only when the list fetch fails, its status is not 200, or a wrapper
// is missing. This can lose the deck's position, but recovers the saved lists.
// Firefox restores frames by position on reload; replace starts each one fresh.
function reopenViewer() {
  // With a fragment in the address, going to it again would only scroll.
  const url = new URL(location.href)
  url.hash = ''
  if (location.hash) history.replaceState(history.state, '', url)
  location.replace(url)
}

// The viewer shows the decks on either side of a citation, and the other
// talks of the same event and community, as cover cards. After a mute or a
// release it fetches the page again, as this reader is answered now, and
// puts the lists in the places of the ones shown. The
// slides and the menus stay as they are. The lists hold links and pictures
// alone; a frame in what was fetched is dropped, never run.
async function refreshReaderLists() {
  let current, fresh
  try {
    const response = await fetch(location.href, {
      credentials: 'same-origin',
      headers: { Accept: 'text/html' },
      cache: 'no-store',
    })
    if (response.status !== 200) return false
    const page = new DOMParser().parseFromString(
      await response.text(),
      'text/html',
    )
    current = readerLists(document)
    fresh = readerLists(page)
  } catch {
    return false
  }
  for (const wrapper of fresh)
    for (const frame of wrapper.querySelectorAll('iframe')) frame.remove()
  fresh.forEach((wrapper, index) =>
    current[index].replaceWith(document.adoptNode(wrapper)),
  )
  return true
}

// A community's events send their slides sideways (F30-AC20). The frame
// scrolls by itself, with a finger or the arrow keys once focused; the
// "‹" and "›" buttons show only while the row is wider than its frame, and
// send it by most of a frame.
const newCarousel = unseen()
function bindCarousels(root) {
  for (const frame of root.querySelectorAll('[data-carousel]')) {
    if (!newCarousel(frame)) continue
    const buttons = document.querySelector(
      `[data-carousel-buttons="${frame.id}"]`,
    )
    if (!buttons) continue
    const [back, ahead] = buttons.querySelectorAll('[data-carousel-step]')
    const update = () => {
      const overflow = frame.scrollWidth > frame.clientWidth + 1
      buttons.hidden = !overflow
      if (back) back.disabled = frame.scrollLeft <= 0
      if (ahead)
        ahead.disabled =
          frame.scrollLeft + frame.clientWidth >= frame.scrollWidth - 1
    }
    for (const button of [back, ahead])
      button?.addEventListener('click', () => {
        const step = Number(button.dataset.carouselStep)
        frame.scrollBy({
          left: step * frame.clientWidth * 0.8,
          behavior: 'smooth',
        })
      })
    frame.addEventListener('scroll', update, { passive: true })
    if (typeof ResizeObserver === 'function')
      new ResizeObserver(update).observe(frame)
    update()
  }
}

// A profile's tabs stay on one row, which slides sideways on a narrow
// screen; the open tab is brought into the row's view, without moving the
// page (F21-AC66). Moving along the tabs with the keyboard brings each into
// view by itself.
const newTabRow = unseen()
function revealOpenTab(root) {
  for (const row of root.querySelectorAll('.profile-tabs')) {
    if (!newTabRow(row)) continue
    const open = row.querySelector('[aria-current="page"]')
    if (!open || row.scrollWidth <= row.clientWidth) continue
    const rowBox = row.getBoundingClientRect()
    const openBox = open.getBoundingClientRect()
    row.scrollLeft +=
      openBox.left - rowBox.left - (rowBox.width - openBox.width) / 2
  }
}

// Deleting a community: "delete" stays disabled until its handle is typed
// (F30-AC32). The service checks the handle again.
const newConfirmField = unseen()
function bindConfirmMatch(root) {
  for (const field of root.querySelectorAll('input[data-confirm-match]')) {
    if (!newConfirmField(field)) continue
    const button = field.form?.querySelector('[data-confirm-button]')
    if (!button) continue
    const update = () => {
      button.disabled = field.value.trim() !== field.dataset.confirmMatch
    }
    field.addEventListener('input', update)
    update()
  }
}

// A community's editing page: choosing a color shows it at once on the
// logo's initial and the default cover there, before it is saved
// (F30-AC51). Each part drawn in the color names it in its own style, as
// --community-<color> with a shade after it; only the color is swapped. An
// uploaded logo or cover has no such part, so it stays as it is. Without
// scripts the new color shows once it is saved.
const COMMUNITY_COLOR = /--community-[a-z]+/u
const newColorField = unseen()
function showChosenColor(field) {
  const chosen = field.querySelector('input[type="radio"]:checked')
  const form = field.closest('form')
  if (!chosen || !form) return
  const parts = form.querySelectorAll(
    '[data-color-shown] [style*="--community-"]',
  )
  for (const part of parts) {
    part.style.background = part.style.background.replace(
      COMMUNITY_COLOR,
      `--community-${chosen.value}`,
    )
    if (part.style.color) part.style.color = `var(--${chosen.dataset.tone})`
  }
}
function previewCommunityColor(root) {
  for (const field of root.querySelectorAll('[data-color-preview]')) {
    if (!newColorField(field)) continue
    field.addEventListener('change', () => showChosenColor(field))
    // A page brought back from the history may keep a color chosen before.
    showChosenColor(field)
  }
}

// A viewer of public slides keeps them on this browser's disk for a day, so
// they open without a connection (F37). The code is loaded only for such a
// viewer, once for each frame; a browser that cannot do it is left alone.
const newOfflineFrame = unseen()
function bindOffline(root) {
  const frame = root.querySelector('iframe#deck[data-share]')
  if (!frame || !root.querySelector('[data-offline-shell]')) return
  if (!newOfflineFrame(frame)) return
  import('/offline-client.js')
    .then((offline) => offline.startViewer(root))
    .catch(() => {})
}

// Binds the page loaded whole, and each page moved to; see the top of this part.
// The order is the order the page's own script ran in before.
for (const bind of [
  bindCopyButtons,
  hideBrokenCovers,
  focusDeckFrame,
  launchOwnerSlides,
  sendOnce,
  bindPictureUpload,
  registerDecks,
  askSlidesPage,
  bindOffline,
  bindNativeShare,
  bindAuthorLinks,
  bindFullscreen,
  bindCarousels,
  bindConfirmMatch,
  previewCommunityColor,
  revealOpenTab,
])
  window.slidePage.onMount(bind)

// A compact card uses page images so the cover stays one navigation target.
let previewCard = null
let wantedPreview = null
function clearSlidePreview() {
  const image = previewCard?.querySelector('[data-preview-image]')
  if (image) image.hidden = true
  previewCard = null
  wantedPreview = null
}
document.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse') return
  const card = event.target.closest?.('[data-slide-preview]')
  if (card !== previewCard) {
    clearSlidePreview()
    previewCard = card
  }
  if (!card?.dataset.slidePreview) return
  const image = card.querySelector('[data-preview-image]')
  if (!image) return
  const pages = card.dataset.slidePreview.split(' ')
  const bounds = card.getBoundingClientRect()
  const index = Math.floor(
    ((event.clientX - bounds.left) / bounds.width) * (pages.length + 1),
  )
  const next = pages[index - 1] ?? null
  wantedPreview = next
  image.hidden =
    !next ||
    image.getAttribute('src') !== next ||
    !image.complete ||
    !image.naturalWidth
  if (!next || image.getAttribute('src') === next) return
  image.onload = () => {
    image.hidden =
      previewCard !== card || wantedPreview !== image.getAttribute('src')
  }
  image.src = next
})
document.addEventListener('pointerout', (event) => {
  if (previewCard && !previewCard.contains(event.relatedTarget))
    clearSlidePreview()
})
window.addEventListener('blur', clearSlidePreview)

const unseenAddSlide = unseen()
window.slidePage.onMount((root) => {
  for (const form of root.querySelectorAll('form[data-add-slide]')) {
    if (!unseenAddSlide(form)) continue
    const input = form.elements.namedItem('url')
    const fields = form.querySelector('[data-external-slide-fields]')
    const help = form.querySelector('[data-local-slide-help]')
    const preview = form.querySelector('[data-local-slide-preview]')
    let request
    let timer
    const update = () => {
      clearTimeout(timer)
      request?.abort()
      preview.textContent = ''
      const url = URL.parse(input.value)
      const local =
        url?.origin === location.origin ||
        url?.origin === 'https://slide.community'
      fields.hidden = local
      help.hidden = !local
      for (const field of fields.querySelectorAll('input'))
        field.disabled = local
      form.elements.namedItem('title').required = !local
      if (!local) return
      timer = setTimeout(async () => {
        request = new AbortController()
        const endpoint = new URL(form.action)
        endpoint.pathname += '/preview'
        endpoint.search = new URLSearchParams({ url: input.value })
        try {
          const signal = request.signal
          const response = await fetch(endpoint, { signal })
          if (!response.ok) return
          const deck = await response.json()
          if (!signal.aborted)
            preview.textContent = deck.title + ' · @' + deck.author
        } catch {
          // The save operation validates the URL independently.
        }
      }, 250)
    }
    input.addEventListener('input', update)
    update()
  }
})
