import { SLIDE_COLOURS, type SlideColours } from './slide-colours'

/** What the fields of a slide's page hold, whether it was saved or not. */
export type HeldLook = Readonly<{
  title: string | null
  description: string | null
  colours: SlideColours | null
}>

const held = (editor: HTMLElement): HeldLook => {
  const value = (selector: string) =>
    editor.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)
      ?.value ?? null
  const colours = value('input[name="colours"]:checked')
  return {
    title: value('#deck-title'),
    description: value('#deck-description'),
    colours: SLIDE_COLOURS.find((name) => name === colours) ?? null,
  }
}

/**
 * Tells what the fields inside an element hold, now and after each change,
 * until the answer is called. The fields are where it is kept: a browser fills
 * them again when the author comes back to the page, before any script asks.
 */
export function followFields(
  editor: HTMLElement,
  show: (look: HeldLook) => void,
) {
  const read = () => show(held(editor))
  // A form has its first values back only after it said that it is reset.
  const readLater = () => requestAnimationFrame(read)
  editor.addEventListener('input', read)
  editor.addEventListener('change', read)
  editor.addEventListener('reset', readLater)
  read()
  return () => {
    editor.removeEventListener('input', read)
    editor.removeEventListener('change', read)
    editor.removeEventListener('reset', readLater)
  }
}
