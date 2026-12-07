import { normalizedUrlOf } from '../links/normalize'

export function externalNoteKey(
  source: string,
  title: string,
  presenter: string,
) {
  const url = normalizedUrlOf(source)
  return {
    url,
    title: [...(title.trim() || new URL(url).host)].slice(0, 200).join(''),
    author: presenter.trim(),
  }
}
