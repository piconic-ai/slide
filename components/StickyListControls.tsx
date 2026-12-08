'use client'

import { createEffect, createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import type { ListQuery } from '../src/sticky-notes/list'
import { createListControls } from '../src/sticky-notes/list-controls'
import { listText } from '../src/sticky-notes/list-text'

interface StickyListControlsProps {
  query: ListQuery
  lang: Lang
  action: string
  closeHref: string
  choices: { label: string; href: string; checked: boolean }[]
}

export function StickyListControls(props: StickyListControlsProps) {
  const t = listText[props.lang]
  const [searching, setSearching] = createSignal(Boolean(props.query.words))
  const [menuOpen, setMenuOpen] = createSignal(false)
  let input: HTMLInputElement | undefined
  let sort: HTMLButtonElement | undefined
  let menu: HTMLElement | undefined

  const controls = createListControls<EventTarget | null>({
    menuOpen,
    setMenuOpen,
    showSearch: () => setSearching(true),
    focusSearch: () => queueMicrotask(() => input?.focus()),
    focusChecked: () =>
      queueMicrotask(() =>
        menu?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(),
      ),
    focusSort: () => sort?.focus(),
    insideSort: (target) =>
      target instanceof Node && Boolean(sort?.contains(target)),
    insideMenu: (target) =>
      target instanceof Node && Boolean(menu?.contains(target)),
    items: () => Array.from(menu?.querySelectorAll('a') ?? []),
    active: () => document.activeElement,
  })

  createEffect(() => {
    if (!menuOpen()) return
    const click = (event: MouseEvent) => controls.closeOutside(event.target)
    const focusOut = (event: FocusEvent) =>
      controls.closeOutside(event.relatedTarget)
    document.addEventListener('click', click)
    document.addEventListener('focusout', focusOut)
    onCleanup(() => {
      document.removeEventListener('click', click)
      document.removeEventListener('focusout', focusOut)
    })
  })

  return (
    <div className="notes-controls">
      <div className="notes-heading">
        <h1 className={searching() ? 'visually-hidden' : ''}>{t.title}</h1>
        <button
          type="button"
          className="notes-icon"
          hidden={searching()}
          aria-expanded={searching() ? 'true' : 'false'}
          aria-label={t.search}
          onClick={controls.openSearch}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="10" cy="10" r="6" />
            <path d="m15 15 6 6" />
          </svg>
        </button>
        <button
          type="button"
          className="notes-icon"
          aria-label={t.sort + ': ' + t.arrangements[props.query.arrange]}
          hidden={searching()}
          aria-haspopup="menu"
          aria-expanded={menuOpen() ? 'true' : 'false'}
          ref={(element: HTMLButtonElement) => {
            sort = element
          }}
          onClick={controls.toggleMenu}
          onKeyDown={controls.sortKey}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M7 3v17m-5-5 5 5 5-5M17 21V4m-5 5 5-5 5 5" />
          </svg>
        </button>
        <div
          className="notes-menu"
          role="menu"
          aria-label={t.sort}
          hidden={!menuOpen()}
          onKeyDown={(event: KeyboardEvent) =>
            controls.menuKey(
              event,
              event.target instanceof HTMLAnchorElement ? event.target : null,
            )
          }
          ref={(element: HTMLElement) => {
            menu = element
          }}
        >
          {props.choices.map((choice) => (
            <a
              key={choice.href}
              role="menuitemradio"
              tabindex={-1}
              aria-checked={choice.checked ? 'true' : 'false'}
              href={choice.href}
            >
              <span aria-hidden="true">{choice.checked ? '✓' : ''}</span>
              {choice.label}
            </a>
          ))}
        </div>
      </div>
      <form
        className="notes-search"
        role="search"
        hidden={!searching()}
        method="get"
        action={props.action}
      >
        <input type="hidden" name="arrange" value={props.query.arrange} />
        {props.query.color && (
          <input type="hidden" name="color" value={props.query.color} />
        )}
        <input
          type="search"
          name="q"
          aria-label={t.search}
          placeholder={t.search}
          value={props.query.words}
          ref={(element: HTMLInputElement) => {
            input = element
          }}
        />
        <a
          className="notes-icon"
          aria-label={t.closeSearch}
          href={props.closeHref}
        >
          ×
        </a>
      </form>
    </div>
  )
}
