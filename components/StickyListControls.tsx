'use client'

import { createEffect, createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import type { ListQuery } from '../src/sticky-notes/list'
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
  let input: HTMLInputElement
  let sort: HTMLButtonElement
  let menu: HTMLElement

  createEffect(() => {
    if (!menuOpen()) return
    function closeOutside(target: EventTarget | null) {
      if (
        target instanceof Node &&
        (sort.contains(target) || menu.contains(target))
      )
        return
      setMenuOpen(false)
    }
    const click = (event: MouseEvent) => closeOutside(event.target)
    const focusOut = (event: FocusEvent) => closeOutside(event.relatedTarget)
    document.addEventListener('click', click)
    document.addEventListener('focusout', focusOut)
    onCleanup(() => {
      document.removeEventListener('click', click)
      document.removeEventListener('focusout', focusOut)
    })
  })

  function openSearch() {
    setMenuOpen(false)
    setSearching(true)
    queueMicrotask(() => input.focus())
  }

  function openMenu() {
    setMenuOpen(true)
    queueMicrotask(() => {
      menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    })
  }

  function sortKey(event: KeyboardEvent) {
    if (['ArrowDown', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      openMenu()
    }
  }

  function menuKey(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      sort.focus()
      setMenuOpen(false)
      return
    }
    if (event.key === ' ' && event.target instanceof HTMLAnchorElement) {
      event.preventDefault()
      event.target.click()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = Array.from(menu.querySelectorAll('a'))
    if (event.key === 'Home' || event.key === 'End') {
      items[event.key === 'Home' ? 0 : items.length - 1]?.focus()
      return
    }
    const index = items.findIndex((item) => item === document.activeElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    items[(index + step + items.length) % items.length].focus()
  }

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
          onClick={openSearch}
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
          onClick={() => (menuOpen() ? setMenuOpen(false) : openMenu())}
          onKeyDown={sortKey}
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
          onKeyDown={menuKey}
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
