'use client'

import { onMount } from '@barefootjs/client'

import type { Child } from '../types'

/** Keep the open section visible on a narrow page without moving keyboard focus. */
export function ProfileTabs(props: { label: string; children?: Child }) {
  let row: HTMLElement
  onMount(() => {
    const open = row.querySelector('[aria-current="page"]')
    if (!open || row.scrollWidth <= row.clientWidth) return
    const rowBox = row.getBoundingClientRect()
    const openBox = open.getBoundingClientRect()
    row.scrollLeft +=
      openBox.left - rowBox.left - (rowBox.width - openBox.width) / 2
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
