'use client'

import { onCleanup, onMount } from '@barefootjs/client'

import {
  keepProfileTabInView,
  revealReachedTab,
} from '../src/profile/profile-tabs-client'
import type { Child } from '../types'

/** Keep the open section visible on a narrow page without moving keyboard focus. */
export function ProfileTabs(props: { label: string; children?: Child }) {
  let row: HTMLElement
  let leave: (() => void) | undefined
  onMount(() => {
    row.addEventListener('focusin', revealReachedTab)
    leave = keepProfileTabInView(row)
  })
  onCleanup(() => leave?.())
  return (
    <nav
      className="profile-tabs"
      data-profile-tabs=""
      aria-label={props.label}
      ref={(element: HTMLElement) => {
        row = element
      }}
    >
      {props.children}
    </nav>
  )
}
