/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import type { OpeningItem } from './edit-items'

/**
 * A line of a slide's page: the name of what can be changed, and what it is
 * now. It opens in place, one at a time, and needs no script (F03-AC257). A
 * value that follows a field inside is a part of its own: DeckTextValue and
 * SlideColoursValue of components/.
 */
export const editItem = (
  item: Readonly<{
    id: OpeningItem
    name: string
    value?: Child
    open: boolean
  }>,
  body: Child,
) => (
  <details
    class="edit-item"
    name="edit-item"
    id={item.id}
    data-deck-frame={item.id}
    open={item.open}
  >
    <summary>
      <h2 class="edit-item-name">{item.name}</h2>
      <div class="edit-item-value">{item.value}</div>
    </summary>
    <div class="edit-item-body">{body}</div>
  </details>
)

/** A line that has what it offers at hand, and nothing to open. */
export const editRow = (
  row: Readonly<{ frame: string; name: string; help?: Child }>,
  body: Child,
) => (
  <section class="edit-item edit-row" data-deck-frame={row.frame}>
    <div class="edit-row-name">
      <h2 class="edit-item-name">{row.name}</h2>
      {row.help}
    </div>
    <div class="edit-row-body">{body}</div>
  </section>
)
