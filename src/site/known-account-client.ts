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
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return typeof kept === 'object' ? (kept as Kept | null) : null
  } catch {
    return null
  }
}

const matching = (value: unknown, form: RegExp) =>
  typeof value === 'string' && form.test(value) ? value : null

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
  area.querySelector<HTMLElement>('.unread-dot')!.hidden = !(
    Number.isSafeInteger(account.unread) && Number(account.unread) > 0
  )
  const handle = matching(account.handle, /^[a-z0-9][a-z0-9-]{0,38}$/)
  const profile = area.querySelector<HTMLAnchorElement>('.menu-items > a')!
  if (handle) profile.href = `/@${handle}`
  profile.hidden = !handle
}

const account = known()
if (account) {
  // The page is read on from here, and the browser draws none of it before that.
  const reading = new MutationObserver(() => {
    const area = document.querySelector('.site-header > .account')
    // All of it is there once something follows it.
    if (!area?.nextElementSibling) return
    reading.disconnect()
    draw(area, account)
  })
  reading.observe(document, { childList: true, subtree: true })
  document.addEventListener('DOMContentLoaded', () => reading.disconnect())
}
