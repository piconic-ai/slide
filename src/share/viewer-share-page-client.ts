import { MAX_PAGE, parsePage } from './path'

/** Ask once after attaching so an early frame report survives hydration. */
export function watchSharePage(
  menu: HTMLElement,
  base: string,
  report: (url: string) => void,
) {
  const frame = menu
    .closest('main')
    ?.querySelector<HTMLIFrameElement>('iframe#deck[data-share]')
  if (!frame || !frame.dataset.share) return
  const path = frame.dataset.share
  const origin = new URL(frame.dataset.origin ?? frame.src).origin
  const show = (page: number) =>
    report(new URL(page === 1 ? path : path + '/' + page, base).href)
  const early = parsePage(menu.dataset.reportedPage ?? '')
  if (early !== null) show(early)
  const receive = (event: MessageEvent) => {
    if (
      event.origin !== origin ||
      event.source !== frame.contentWindow ||
      event.data?.type !== 'slide:page'
    )
      return
    const page = event.data.page
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) return
    show(page)
  }
  window.addEventListener('message', receive)
  frame.contentWindow?.postMessage({ type: 'slide:page-request' }, origin)
  return () => window.removeEventListener('message', receive)
}
