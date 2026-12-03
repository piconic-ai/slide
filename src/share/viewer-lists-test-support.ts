import { expect } from 'vitest'

/** Read the supplemental lists through the URL supplied by the viewer. */
export async function followViewerLists(
  page: string,
  get: (path: string) => Promise<Response>,
) {
  const path = /data-viewer-lists-url="([^"]+)"/.exec(page)?.[1]
  expect(path).toBeTruthy()
  const response = await get(path!.replaceAll('&amp;', '&'))
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toContain('private')
  const lists = await response.json<{ html: string }>()
  return lists.html
}
