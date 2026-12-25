'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { hand } from '../src/drops/browser-client'
import { dragDepth } from '../src/drops/drag-depth'
import { UPLOAD_MARK } from '../src/site/upload-mark'

/**
 * A file can be dropped anywhere on the top page. The frame of the page to
 * upload comes over all of it, and that page goes on with the file (F22-AC60).
 */
export function HomeDrop(props: { release: string }) {
  const [over, setOver] = createSignal(false)
  const drag = dragDepth(setOver)
  // Pictures and links of the page can be dragged too, and a browser may call
  // them files.
  let own = false
  /** The files are let go, and the page to upload is about to open. */
  let going = false
  const carriesFiles = (event: DragEvent) =>
    !own && !going && !!event.dataTransfer?.types.includes('Files')
  const ended = () => {
    own = false
    if (!going) drag.end()
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    const files = Array.from(event.dataTransfer?.files ?? [])
    going = files.length > 0
    if (going) void hand.over(files)
    else drag.end()
  }
  onMount(() => {
    const events = new AbortController()
    const { signal } = events
    const began = () => {
      own = true
    }
    const entered = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      drag.enter()
    }
    const left = (event: DragEvent) => {
      if (carriesFiles(event)) drag.leave()
    }
    const gone = () => {
      going = false
      drag.end()
    }
    window.addEventListener('dragstart', began, { signal })
    window.addEventListener('dragenter', entered, { signal })
    window.addEventListener('dragleave', left, { signal })
    window.addEventListener('dragend', ended, { signal })
    // The mouse is not heard while something is dragged: however the drag
    // ended, and whether or not the page was told, it is over.
    window.addEventListener('mousemove', ended, { signal, passive: true })
    window.addEventListener('pagehide', gone, { signal })
    onCleanup(() => events.abort())
  })
  return (
    <div
      className="home-drop"
      hidden={!over()}
      onDragOver={(event: DragEvent) => event.preventDefault()}
      onDrop={drop}
    >
      <div className="drop-frame">
        <svg className="drop-mark" viewBox="0 0 28 28" aria-hidden="true">
          <path d={UPLOAD_MARK} />
        </svg>
        <p className="drop-title">{props.release}</p>
      </div>
    </div>
  )
}
