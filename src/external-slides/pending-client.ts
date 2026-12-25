import {
  continueMark,
  isContinuing,
  stashSignInPath,
  type StashPlace,
} from '../drops/stash'
import { parseSourceUrl } from './registration'

const sourceKey = 'slide.external-source'
const markKey = 'slide.external-source.login'

export function signInForSource(source: string, place: StashPlace) {
  const token = crypto.randomUUID()
  sessionStorage.setItem(sourceKey, source)
  sessionStorage.setItem(markKey, continueMark(source, token, Date.now()))
  location.assign(stashSignInPath(place, token))
}

export function resumeSource(zone: HTMLElement) {
  const token = new URL(location.href).searchParams.get('drop')
  if (!token) return
  const form = zone.querySelector<HTMLFormElement>('form[data-source-form]')
  const input = form?.elements.namedItem('url')
  if (!form || !(input instanceof HTMLInputElement)) return
  try {
    const source = sessionStorage.getItem(sourceKey)
    const mark = sessionStorage.getItem(markKey)
    sessionStorage.removeItem(sourceKey)
    sessionStorage.removeItem(markKey)
    if (!source || !isContinuing(mark, { attempt: source }, token, Date.now()))
      return
    if (!parseSourceUrl(source).ok) return
    input.value = source
    form.submit()
  } catch {
    // Storage can be unavailable in a restricted browser.
  }
}
