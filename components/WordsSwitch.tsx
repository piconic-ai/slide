'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import {
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from '../src/share/viewer-translation-events'
import { TRANSLATE_MARK } from '../src/site/translate-mark'
import { Toggle } from './ui/toggle'

/**
 * From what a page has in the language of its reader to the page's own words, and back
 * (F50-AC302, F50-AC303). It stands in the header, where it is seen only while the page
 * has any of it (src/site/page-style.ts). The page of a slide has a switch of its own,
 * beside the slides.
 */
export function WordsSwitch(props: { label: string }) {
  const [isTranslated, setTranslated] = createSignal(true)
  /** Then it stays, also while the page has none of its words translated yet. */
  const [wasPressed, setPressed] = createSignal(false)
  let moves: MutationObserver | undefined
  let asked: AbortController | undefined
  const main = () => document.querySelector('main')
  const page = () => main()?.querySelector('.page')
  function tell() {
    const kind = isTranslated() ? 'auto-seen' : 'original'
    page()?.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } }),
    )
  }
  function turn() {
    setPressed(true)
    setTranslated(!isTranslated())
    tell()
  }
  onMount(() => {
    const region = main()
    if (!region) return
    let shown = page()
    // The router brings another page into it and leaves the header, and what was
    // chosen was for the page before.
    const meet = () => {
      if (page() === shown) return
      shown = page()
      setPressed(false)
      setTranslated(true)
    }
    moves = new MutationObserver(meet)
    moves.observe(region, { childList: true })
    // A part of the page may be at work only after it was pressed.
    asked = new AbortController()
    region.addEventListener(
      READING_TRANSLATION_SYNC_EVENT,
      () => {
        meet()
        if (!isTranslated()) tell()
      },
      { signal: asked.signal },
    )
    // The lists under some slides have a way of their own to their own words, which is
    // for all of the page (F50-AC305).
    region.addEventListener(
      TRANSLATION_ORIGINAL_EVENT,
      () => {
        meet()
        if (isTranslated()) turn()
      },
      { capture: true, signal: asked.signal },
    )
  })
  onCleanup(() => {
    moves?.disconnect()
    asked?.abort()
  })
  return (
    <Toggle
      type="button"
      className="translation-switch words-switch"
      aria-label={props.label}
      data-was-pressed={wasPressed() ? '' : undefined}
      pressed={isTranslated()}
      onClick={turn}
    >
      <svg viewBox="-1 -1 26 26" width="28" height="28" aria-hidden="true">
        <path d={TRANSLATE_MARK} />
      </svg>
    </Toggle>
  )
}
