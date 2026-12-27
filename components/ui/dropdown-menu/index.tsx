'use client'

import type { ButtonHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import {
  closeMenuOf,
  mountDropdownMenu,
} from '../../../src/site/dropdown-menu-client'

interface DropdownMenuTriggerProps extends Omit<
  ButtonHTMLAttributes,
  'className'
> {
  /** The ID of the menu that it opens. */
  menu: string
  className?: string
  children?: Child
}

/**
 * The button of a menu of things to do, from the BarefootJS registry and drawn as
 * DESIGN.md says. The menu is a native popover, so the browser holds whether it is
 * open, and neither a position nor a layer of the page cuts it off.
 */
function DropdownMenuTrigger({
  menu,
  className,
  children,
  ...props
}: DropdownMenuTriggerProps) {
  return (
    <button
      type="button"
      aria-haspopup="menu"
      className={className}
      popovertarget={menu}
      {...props}
    >
      {children}
    </button>
  )
}

/** The menu: its items, in the order of how often they are wanted. */
function DropdownMenuContent(props: { id: string; children?: Child }) {
  return (
    <div
      id={props.id}
      role="menu"
      className="dropdown-menu"
      popover="auto"
      ref={mountDropdownMenu}
    >
      {props.children}
    </div>
  )
}

/** One thing to do. What cannot be taken back is red, and stands last. */
function DropdownMenuItem(props: {
  variant?: 'default' | 'destructive'
  onSelect: () => void
  children?: Child
}) {
  const select = (event: MouseEvent) => {
    closeMenuOf(event.currentTarget as HTMLElement)
    props.onSelect()
  }
  return (
    <button
      type="button"
      role="menuitem"
      tabindex={-1}
      data-variant={props.variant}
      onClick={select}
    >
      {props.children}
    </button>
  )
}

export { DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem }
export type { DropdownMenuTriggerProps }
