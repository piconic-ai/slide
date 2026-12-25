'use client'

import { onMount } from '@barefootjs/client'

import {
  keepProfileTabInView,
  revealReachedTab,
} from '../src/profile/profile-tabs-client'
import type { Child } from '../types'

/** Keep the open section visible on a narrow page without moving keyboard focus. */
export function ProfileTabs(props: { label: string; children?: Child }) {
  let row: HTMLElement
  onMount(() => {
    row.addEventListener('focusin', revealReachedTab)
    void keepProfileTabInView(row, () => document.fonts.ready)
  })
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
