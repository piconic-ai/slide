import type { SESSION_HINT_KEY } from './account-menu-client'

/**
 * Draws the account that this browser knows into the header, for the first picture of the
 * page to have it (F03-AC277). The page is the same for everybody, and the component of
 * the header wakes up to a second later on a phone. The page waits for this one
 * (known-account.tsx), so it is a script of its own and as small as it can be. From what
 * another script reads too it takes types alone, or the build would have it load another
 * file.
 */
const KEY: typeof SESSION_HINT_KEY = 'slide:session'

type Kept = Readonly<Record<string, unknown>>

/** What a page of the service was told last, which may be from an older one. */
function known(): Kept | null {
  try {
    const kept = localStorage.getItem(KEY)
    // Whatever else is kept there is of nobody.
    return kept ? Object(JSON.parse(kept)) : null
  } catch {
    return null
  }
}

const matching = (value: unknown, form: RegExp) =>
  typeof value === 'string' && form.test(value) ? value : null

/** The way to their profile, the last part that is set. Once it is read, all are there. */
const LAST = '.menu-items > a'

/**
 * Sets what AccountMenu does, which then finds all of it as it would have drawn it. Of
 * what is kept it takes the same as accountView (account-menu-client.ts).
 */
function draw(area: Element, account: Kept) {
  const login = matching(account.login, /./)
  const isMember = account.signedIn === true && login !== null
  area.setAttribute('data-who', isMember ? 'member' : 'guest')
  if (!isMember) return
  const face = area.querySelector('.avatar > span')!
  face.setAttribute('data-letter', login.slice(0, 1))
  const path = matching(account.avatarUrl, /^\/(?![/\\])[^\\]*$/)
  if (path) {
    const picture = face.querySelector('img')!
    picture.srcset = `${path}${path.includes('?') ? '&' : '?'}s=96 96w, ${path} 256w`
    picture.src = path
  }
  const { unread } = account
  if (Number.isSafeInteger(unread) && Number(unread) > 0) {
    const bell = area.querySelector<HTMLElement>('.bell')!
    const name = bell.dataset.unread!.replace('{count}', String(unread))
    bell.setAttribute('aria-label', name)
    bell.querySelector<HTMLElement>('.unread-dot')!.hidden = false
  }
  const handle = matching(account.handle, /^[a-z0-9][a-z0-9-]{0,38}$/)
  if (!handle) return
  const profile = area.querySelector<HTMLAnchorElement>(LAST)!
  profile.href = `/@${handle}`
  profile.hidden = false
}

const account = known()
if (account) {
  // The page is read on from here, and the browser draws none of it before that.
  const reading = new MutationObserver(() => {
    const area = document.querySelector('.site-header > .account')
    if (!area?.querySelector(LAST)) return
    reading.disconnect()
    draw(area, account)
  })
  reading.observe(document, { childList: true, subtree: true })
  document.addEventListener('DOMContentLoaded', () => reading.disconnect())
}
