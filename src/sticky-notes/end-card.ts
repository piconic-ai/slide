import { isLastPage } from '../share/last-page'

/** Whether the card of the last page is to go, to stay, or to come in a second. */
export function cardPhase(
  page: number | null,
  total: number | null,
  dismissed: boolean,
  open: boolean,
) {
  if (dismissed || !isLastPage(page, total)) return 'hide'
  return open ? 'keep' : 'arm'
}
