import { parseCoverFile } from '../covers/shot'
import type { Lang } from '../site/i18n'

export const translatedImagesEnabled = (flag: string) => flag === 'on'

export function translatedImagePath(src: string, language: Lang) {
  const match = /^\/covers\/([^/]+)$/.exec(src)
  const target = match && parseCoverFile(match[1])
  if (!target) return null
  return `/covers/${language}/${target.deploymentId.toLowerCase()}.jpg`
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
