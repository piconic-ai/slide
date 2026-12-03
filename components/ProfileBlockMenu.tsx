'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { observeProfileMenu } from '../src/blocks/profile-menu-client'

interface ProfileBlockMenuProps {
  menuLabel: string
  label: string
  href: string
}

/** The summary and link are native controls before hydration and with scripting off. */
export function ProfileBlockMenu(props: ProfileBlockMenuProps) {
  const [expanded, setExpanded] = createSignal<boolean | undefined>(undefined)
  let menu: HTMLDetailsElement
  let summary: HTMLElement
  let dispose: (() => void) | undefined
  onMount(() => {
    dispose = observeProfileMenu(menu, summary, setExpanded)
  })
  onCleanup(() => dispose?.())
  return (
    <details
      className="action-menu profile-menu"
      ref={(element: HTMLElement) => {
        menu = element as HTMLDetailsElement
      }}
    >
      <summary
        className="button-icon"
        aria-label={props.menuLabel}
        aria-expanded={expanded()}
        ref={(element: HTMLElement) => {
          summary = element
        }}
      >
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="menu-items">
        <a href={props.href}>{props.label}</a>
      </div>
    </details>
  )
}
