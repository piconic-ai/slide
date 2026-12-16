import { withinCaps, type ReceiveCaps } from './receive-caps'
import { STREAM_MAX_PAGES, streamCapsFor, type StreamPage } from './stream-caps'

export type PageChunks = Readonly<{
  /** Each inner list fits one request, in the order given. */
  chunks: readonly (readonly StreamPage[])[]
  /** Numbers of pages that exceed what even a request of their own may carry. */
  dropped: readonly number[]
}>

export function chunkPages(
  pages: readonly StreamPage[],
  caps: ReceiveCaps,
): PageChunks {
  const chunks: StreamPage[][] = []
  const dropped: number[] = []
  const shared = streamCapsFor(caps, 2)

  for (const page of pages) {
    if (!withinCaps(page.sentences, caps)) {
      dropped.push(page.page)
      continue
    }

    // Check the whole candidate so a long first page stays on its own.
    const last = chunks.at(-1)
    if (
      last &&
      last.length < STREAM_MAX_PAGES &&
      withinCaps(
        [...last, page].flatMap(({ sentences }) => sentences),
        shared,
      )
    ) {
      last.push(page)
    } else {
      chunks.push([page])
    }
  }
  return { chunks, dropped }
}
