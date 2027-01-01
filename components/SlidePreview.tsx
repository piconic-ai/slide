'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { followFields } from '../src/decks/fields-client'
import type { SlideColours } from '../src/decks/slide-colours'

interface SlidePreviewProps {
  /** Says that this is what readers see. */
  heading: string
  /** Opens the slide's own page; nothing while there is none to open. */
  view: string
  href: string | null
  title: string
  description: string
  colours: SlideColours
  coverUrl: string | null
}

/**
 * The top of a slide's page as its readers see it: its cover between its two
 * discs, its title and its description. It follows the fields beside it while
 * the author changes them, before anything is saved (F03-AC291).
 */
export function SlidePreview(props: SlidePreviewProps) {
  const [title, setTitle] = createSignal(props.title)
  const [description, setDescription] = createSignal(props.description)
  const [colours, setColours] = createSignal(props.colours)
  let root: HTMLElement | undefined
  let stop: (() => void) | undefined
  onMount(() => {
    const editor = root?.closest<HTMLElement>('[data-deck-editor]')
    if (!editor) return
    stop = followFields(editor, (look) => {
      // No title is saved empty, so readers would go on seeing this one.
      setTitle(look.title?.trim() || props.title)
      setDescription(look.description ?? props.description)
      setColours(look.colours ?? props.colours)
    })
  })
  onCleanup(() => stop?.())
  return (
    <section
      className="edit-look"
      data-deck-frame="look"
      aria-label={props.heading}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <p className="edit-look-head">
        <span>{props.heading}</span>
        {props.href && (
          <a className="on-link" href={props.href}>
            {props.view}
          </a>
        )}
      </p>
      <div className="edit-look-page">
        <div className="edit-look-stage" data-colours={colours()}>
          <span className="slide-face">
            <span className="slide-title">{title()}</span>
            {props.coverUrl && (
              <img
                data-cover=""
                src={props.coverUrl}
                alt=""
                referrerpolicy="no-referrer"
              />
            )}
          </span>
        </div>
        <p className="edit-look-title">{title()}</p>
        <p className="edit-look-description" hidden={!description()}>
          {description()}
        </p>
      </div>
    </section>
  )
}
