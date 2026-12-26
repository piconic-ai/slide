'use client'

import { createSignal } from '@barefootjs/client'
import type { GatheringAfter } from '../src/site/home-posters'
import { rememberPress } from '../src/site/home-presses-client'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import { keepFocus } from '../src/site/more-focus-client'
import { addPosters } from '../src/site/more-posters-client'
import { Button } from './ui/button'

/** Puts the next posters after those that stand before it (F44-AC39). */
export function MorePosters(props: { lang: Lang; next: GatheringAfter }) {
  const t = homeText[props.lang]
  const [next, setNext] = createSignal<GatheringAfter | null>(props.next)
  const [state, setState] = createSignal<'ready' | 'busy' | 'failed'>('ready')
  let root: HTMLElement | undefined
  const press = async (event: MouseEvent) => {
    const button = event.currentTarget as HTMLElement
    const list = root?.previousElementSibling
    const after = next()
    if (!list || !after || state() === 'busy') return
    setState('busy')
    const last = list.lastElementChild
    try {
      const then = await addPosters(list, after)
      rememberPress('posters', list)
      keepFocus(
        button,
        () => setNext(then),
        () => (last?.nextElementSibling ?? last)?.querySelector('a'),
      )
      setState('ready')
    } catch {
      setState('failed')
    }
  }
  return (
    <div
      className="home-more"
      hidden={next() === null}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <p role="status">{state() === 'failed' ? t.moreFailed : ''}</p>
      <Button
        type="button"
        variant="outline"
        aria-busy={state() === 'busy' ? 'true' : undefined}
        onClick={press}
      >
        {state() === 'failed' ? t.retry : t.more}
      </Button>
    </div>
  )
}
