import { parseCoverFile } from '../covers/shot'
import type { Lang } from '../site/i18n'

export const translatedImagesEnabled = (flag: string, lang: Lang) =>
  flag === 'on' && lang === 'en'

export function translatedImagePath(src: string): string | null {
  const match = /^\/covers\/([^/]+)$/.exec(src)
  const target = match && parseCoverFile(match[1])
  return target ? `/covers/en/${target.deploymentId.toLowerCase()}.jpg` : null
}

export function imageDistance(top: number, bottom: number, height: number) {
  const distance = Math.max(0, top - height, -bottom)
  return height > 0 && bottom > top && distance <= height ? distance : null
}

type ImageAction =
  | { kind: 'decode' }
  | { kind: 'original'; reason: 'ineligible' | 'failed' }

export function imageAction(status: number): ImageAction {
  if (status === 200) return { kind: 'decode' }
  return { kind: 'original', reason: status === 204 ? 'ineligible' : 'failed' }
}
