import { deckSlugSchema, type DeckSlug } from '../decks/deck-id'
import { handleSchema, type Handle } from '../share/handle'

export type Availability =
  | {
      kind: 'readable'
      handle: Handle
      slug: DeckSlug
      title: string
      author: Handle
    }
  | { kind: 'gone'; title: string; author: string }
  | { kind: 'hidden' }

export function availability(
  snapshot: { title: string; authorHandle: string; slug: string | null },
  current: {
    hiddenAt: number | null
    deletedAt: number | null
    suspendedUser: string | null
    handle: string | null
    slug: string | null
    deploymentId: string | null
    title: string | null
  },
): Availability {
  if (current.hiddenAt !== null) return { kind: 'hidden' }
  const handle = handleSchema.safeParse(current.handle)
  const slug = deckSlugSchema.safeParse(current.slug)
  if (
    current.deletedAt !== null ||
    current.suspendedUser !== null ||
    current.deploymentId === null ||
    !handle.success ||
    !slug.success
  )
    return {
      kind: 'gone',
      title: snapshot.title,
      author: snapshot.authorHandle,
    }
  return {
    kind: 'readable',
    handle: handle.data,
    author: handle.data,
    slug: slug.data,
    title: current.title ?? slug.data,
  }
}
