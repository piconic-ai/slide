'use client'

import type { ButtonHTMLAttributes, HTMLBaseAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { tabKey } from '../../../src/site/tabs-client'

interface TabsListProps extends HTMLBaseAttributes {
  /** What the tabs change, for who hears the page. */
  label: string
  /** The tabs, of which one is chosen. */
  children?: Child
}

/**
 * A row of tabs, from the BarefootJS registry and drawn as DESIGN.md says. Whoever
 * uses it holds which one is chosen, and shows what belongs to that.
 */
function TabsList({
  label,
  className = '',
  children,
  ...props
}: TabsListProps) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`tabs ${className}`}
      {...props}
    >
      {children}
    </div>
  )
}

interface TabsTriggerProps extends ButtonHTMLAttributes {
  /** Whether it is the one that is chosen. */
  selected: boolean
  /** The id of what it shows. */
  controls: string
  children?: Child
}

/** One tab. The arrows, Home and End choose another one, and Tab goes past them all. */
function TabsTrigger(props: TabsTriggerProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.selected ? 'true' : 'false'}
      aria-controls={props.controls}
      tabindex={props.selected ? 0 : -1}
      onClick={props.onClick}
      onKeyDown={tabKey}
    >
      {props.children}
    </button>
  )
}

export { TabsList, TabsTrigger }
export type { TabsListProps, TabsTriggerProps }
