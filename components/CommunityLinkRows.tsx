'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import type {
  LinkListProblem,
  LinkProblem,
} from '../src/communities/link-fields'
import {
  linkRowId,
  rowsShown,
  stillWrong,
  withoutRow,
} from '../src/communities/link-rows'
import { linkText } from '../src/communities/link-text'
import { GIVE_UP_EVENT } from '../src/decks/give-up-event'
import type { Lang } from '../src/site/i18n'
import { SERVICE_NAME } from '../src/site/service'
import { Button } from './ui/button'
import { Input } from './ui/input'

interface CommunityLinkRowsProps {
  /** Every row there may be; those after `shown` hold nothing yet. */
  rows: readonly Readonly<{
    value: string
    problem: LinkProblem | null
    /** What is saved of it, on a form that changes a community. */
    saved?: string
  }>[]
  shown: number
  most: number
  /** What is wrong with all of them together. */
  problem: LinkListProblem | null
  lang: Lang
}

/**
 * The links that gather slides, one row each: its address and a button that takes it
 * away, and a button that adds a row (F30-AC39). Both work at once on the page
 * (F30-AC104); without this script they send the form back to be drawn again. A row
 * that waits to be added is hidden and disabled, so that it is not sent.
 */
export function CommunityLinkRows(props: CommunityLinkRowsProps) {
  const t = linkText[props.lang]
  const [values, setValues] = createSignal(props.rows.map((row) => row.value))
  const [shown, setShown] = createSignal(props.shown)
  const [problems, setProblems] = createSignal(
    props.rows.map((row) => row.problem),
  )
  const [listProblem, setListProblem] = createSignal(props.problem)
  let root: HTMLElement | undefined
  const inputs = () =>
    Array.from(
      root?.querySelectorAll<HTMLInputElement>('input[name="link"]') ?? [],
    )

  /**
   * Takes in what the fields hold, which may come from the reader, from the browser on
   * the way back to the page, or from what gives all of it up. What was wrong with a
   * link is over once it is what is saved again.
   */
  function read() {
    const held = inputs().map((input) => input.value)
    setValues(held)
    setShown(rowsShown(held, shown()))
    setProblems(
      stillWrong(
        problems(),
        held,
        props.rows.map((row) => row.saved),
      ),
    )
  }

  /** Only what is saved is left: no row that was added, and nothing that was wrong. */
  function giveUp() {
    setShown(rowsShown(values(), 1))
    setProblems(props.rows.map(() => null))
    setListProblem(null)
  }
  let line: HTMLElement | null | undefined
  onMount(() => {
    if (!root) return
    read()
    line = root.closest('details')
    line?.addEventListener(GIVE_UP_EVENT, giveUp)
  })
  onCleanup(() => line?.removeEventListener(GIVE_UP_EVENT, giveUp))

  function add(event: Event) {
    event.preventDefault()
    const index = shown()
    setShown(index + 1)
    inputs()[index]?.focus()
  }

  function remove(event: Event, index: number) {
    event.preventDefault()
    setValues(withoutRow(values(), index))
    setProblems([...problems().filter((_, i) => i !== index), null])
    setShown(Math.max(1, shown() - 1))
    // What follows the fields hears of it as of anything typed.
    inputs()[0]?.dispatchEvent(new Event('input', { bubbles: true }))
    const next =
      index < shown()
        ? `button[name="remove"][value="${index}"]`
        : 'button[name="add"]'
    root?.querySelector<HTMLButtonElement>(next)?.focus()
  }

  function handle(index: number) {
    const problem = problems()[index]
    return problem?.kind === 'taken' ? problem.handle : ''
  }

  function refusal(index: number) {
    const problem = problems()[index]
    return problem?.kind === 'refused' ? t.refused[problem.reason] : ''
  }

  function listRefusal() {
    const problem = listProblem()
    return problem ? t.list(props.most)[problem] : ''
  }

  return (
    <div
      ref={(element: HTMLElement) => {
        root = element
      }}
      onInput={read}
    >
      {props.rows.map((row, index) => (
        <div
          key={index}
          className="community-link-row"
          hidden={index >= shown()}
        >
          <div className="community-link-line">
            <Input
              id={linkRowId(index)}
              name="link"
              type="url"
              inputmode="url"
              autocomplete="off"
              spellcheck={false}
              maxlength={2000}
              value={values()[index]}
              data-saved={row.saved}
              disabled={index >= shown()}
              aria-label={t.field(index + 1)}
              aria-invalid={problems()[index] ? 'true' : undefined}
              aria-describedby={
                problems()[index] ? linkRowId(index) + '-error' : undefined
              }
            />
            <Button
              variant="outline"
              type="submit"
              name="remove"
              value={String(index)}
              formnovalidate
              disabled={index >= shown()}
              aria-label={t.removeLabel(index + 1)}
              onClick={(event: Event) => remove(event, index)}
            >
              {t.remove}
            </Button>
          </div>
          {problems()[index] && (
            <p
              className="field-error"
              id={linkRowId(index) + '-error'}
              role="alert"
            >
              {/* Its own text: a choice of two would keep the words of another
                  refusal, as nothing of the choice changes. */}
              {refusal(index)}
              {handle(index) && (
                <>
                  {t.taken.before}
                  {/* In a tab of its own, as the form here is not saved. */}
                  <a href={`/@${handle(index)}`} target="_blank" rel="noopener">
                    {SERVICE_NAME}/@{handle(index)}
                  </a>
                  {t.taken.after}
                </>
              )}
            </p>
          )}
        </div>
      ))}
      {listRefusal() && (
        <p className="field-error" id="community-links-error" role="alert">
          {listRefusal()}
        </p>
      )}
      {shown() < props.most && (
        <Button
          variant="outline"
          type="submit"
          name="add"
          value="link"
          formnovalidate
          onClick={add}
        >
          {t.add}
        </Button>
      )}
    </div>
  )
}
