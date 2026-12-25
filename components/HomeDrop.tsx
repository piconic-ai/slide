'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { hand } from '../src/drops/browser-client'
import { UPLOAD_MARK } from '../src/site/upload-mark'

/**
 * A file can be dropped anywhere on the top page. The frame of the page to
 * upload comes over all of it, and that page goes on with the file (F22-AC60).
 */
export function HomeDrop(props: { release: string }) {
  const [over, setOver] = createSignal(false)
  // Pictures and links of the page can be dragged too, and a browser may call
  // them files.
  let own = false
  /** The files are let go, and the page to upload is about to open. */
  let going = false
  const left = () => {
    if (!going) setOver(false)
  }
  onMount(() => {
    const events = new AbortController()
    const { signal } = events
    const began = () => {
      own = true
    }
    const ended = () => {
      own = false
    }
    const entered = (event: DragEvent) => {
      if (own || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setOver(true)
    }
    const gone = () => {
      going = false
      setOver(false)
    }
    window.addEventListener('dragstart', began, { signal })
    window.addEventListener('dragend', ended, { signal })
    window.addEventListener('dragenter', entered, { signal })
    window.addEventListener('pagehide', gone, { signal })
    onCleanup(() => events.abort())
  })
  return (
    <div
      className="home-drop"
      hidden={!over()}
      onDragOver={(event: DragEvent) => event.preventDefault()}
      onDragLeave={left}
      // The mouse is not heard while something is dragged: the drag has ended.
      onMouseMove={left}
      onDrop={(event: DragEvent) => {
        event.preventDefault()
        const files = Array.from(event.dataTransfer?.files ?? [])
        going = files.length > 0
        if (going) void hand.over(files)
        left()
      }}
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
