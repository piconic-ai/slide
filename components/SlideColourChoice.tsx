'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { Button } from './ui/button'
import { RadioGroupItem } from './ui/radio-group'
import type { SlideColours } from '../src/decks/slide-colours'
import { noteWrite } from '../src/site/kept-page-client'
import { savingInTurn } from '../src/site/save-in-turn'

interface SlideColourChoiceProps {
  /** Where the choice is saved, by a script or by the form itself. */
  action: string
  legend: string
  /** Every colour, by its name in the language of the page. */
  choices: readonly Readonly<{ colours: SlideColours; name: string }>[]
  chosen: SlideColours
  /** What the slide shows between its discs: its cover, or else its title. */
  title: string
  coverUrl: string | null
  save: string
  failed: string
}

async function send(action: string, colours: SlideColours) {
  noteWrite(window)
  try {
    const response = await fetch(action, {
      method: 'POST',
      body: new URLSearchParams({ colours }),
      headers: { Accept: 'application/json' },
      // It arrives even when the page is left before the answer.
      keepalive: true,
    })
    return response.ok
  } catch {
    return false
  }
}

/**
 * The colours of a slide to choose from, each shown as the page of this very
 * slide made small (F52-AC16). A choice holds at once, and goes back
 * when it could not be saved. Without this script the form has a button.
 */
export function SlideColourChoice(props: SlideColourChoiceProps) {
  const [chosen, setChosen] = createSignal(props.chosen)
  const [failed, setFailed] = createSignal(false)
  const [ready, setReady] = createSignal(false)
  const saving = savingInTurn(
    props.chosen,
    (colours) => send(props.action, colours),
    (kept) => {
      setChosen(kept)
      setFailed(true)
      // Going back is no press: what follows the choice hears of it from here.
      fieldset?.dispatchEvent(new Event('change', { bubbles: true }))
    },
  )
  let fieldset: HTMLElement | undefined
  function choose(colours: SlideColours) {
    setChosen(colours)
    setFailed(false)
    void saving.choose(colours)
  }
  onMount(() => {
    window.addEventListener('pagehide', saving.leave)
    setReady(true)
    // What was pressed while this script was still on its way.
    const pressed = fieldset?.querySelector<HTMLInputElement>(':checked')?.value
    const choice = props.choices.find(({ colours }) => colours === pressed)
    if (choice && choice.colours !== props.chosen) choose(choice.colours)
  })
  onCleanup(() => window.removeEventListener('pagehide', saving.leave))
  return (
    <form
      className="colour-choice"
      method="post"
      action={props.action}
      autocomplete="off"
      data-ready={ready() ? '' : undefined}
      onSubmit={(event: SubmitEvent) => event.preventDefault()}
    >
      <fieldset
        ref={(element: HTMLElement) => {
          fieldset = element
        }}
      >
        <legend className="visually-hidden">{props.legend}</legend>
        {props.choices.map((choice) => (
          <RadioGroupItem
            key={choice.colours}
            className="colour-option"
            name="colours"
            value={choice.colours}
            checked={chosen() === choice.colours}
            onChange={() => choose(choice.colours)}
          >
            <span
              className="colour-page"
              data-colours={choice.colours}
              aria-hidden="true"
            >
              <span className="slide-face">
                <span className="slide-title">{props.title}</span>
                {props.coverUrl && (
                  <img
                    data-cover=""
                    src={props.coverUrl}
                    alt=""
                    loading="lazy"
                    referrerpolicy="no-referrer"
                  />
                )}
              </span>
            </span>
            <span className="colour-name">{choice.name}</span>
          </RadioGroupItem>
        ))}
      </fieldset>
      <Button type="submit" variant="outline">
        {props.save}
      </Button>
      {failed() && (
        <p className="field-error" role="alert">
          {props.failed}
        </p>
      )}
    </form>
  )
}
