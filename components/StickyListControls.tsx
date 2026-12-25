'use client'

import { Input } from './ui/input'
import { createEffect, createSignal, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import type { ListQuery } from '../src/sticky-notes/list'
import { bindListControls } from '../src/sticky-notes/list-controls'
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
  const controls = bindListControls({ menuOpen, setMenuOpen, setSearching })
  createEffect(() => {
    if (!menuOpen()) return
    onCleanup(controls.listenOutside())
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
          ref={controls.sortRef}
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
          onKeyDown={controls.menuKey}
          ref={controls.menuRef}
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
        <Input
          type="search"
          name="q"
          aria-label={t.search}
          placeholder={t.search}
          value={props.query.words}
          ref={controls.inputRef}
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
