import { resolveDeck } from '../decks/store'
import { applyAuthorCommand } from '../publication/author'
import type { Publication } from '../publication/state'
import { readLatestReady, readPublication } from '../publication/store'
import { readTakedown } from '../publication/takedown-store'
import { blockedByTakedown } from '../publication/takedown'
import type { AuthorCommand } from '../publication/transitions'
import { readHandle } from '../share/store'
import { refusalResult, slideLinks, toolError, toolResult } from './tools'

async function publishCommand(
  database: D1Database,
  deckId: string,
  publication: Publication,
): Promise<AuthorCommand | null> {
  if (publication.kind === 'paused' && publication.resumeTo)
    return { kind: 'resume' }
  if (publication.kind === 'public')
    return { kind: 'publish', deploymentId: publication.deploymentId }
  const latest = await readLatestReady(database, deckId)
  return latest && { kind: 'publish', deploymentId: latest.deploymentId }
}

const refusal = {
  conflict: 'Publication changed. Check the slide before trying again.',
  hidden: 'The operator has hidden this slide.',
  not_paused: 'This slide is no longer paused.',
  not_publishable: 'This slide has no ready version to publish.',
}

export async function changeSlidePublication(
  { env, ownerUserId }: { env: Env; ownerUserId: string },
  slug: string,
  action: 'publish' | 'unpublish',
) {
  const deck = await resolveDeck(env.DB, ownerUserId, slug)
  if (!deck) return toolError('unknown_slide')
  const current = await readPublication(env.DB, deck.id, ownerUserId)
  if (!current) return toolError('unknown_slide')
  const command =
    action === 'publish'
      ? await publishCommand(env.DB, deck.id, current.publication)
      : ({ kind: 'pause' } as const)
  if (!command) {
    const takedown = await readTakedown(env.DB, deck.id)
    const reason =
      takedown !== 'missing' && blockedByTakedown(takedown)
        ? 'hidden'
        : 'not_publishable'
    return refusalResult(reason, refusal[reason])
  }
  const result = await applyAuthorCommand(env.DB, {
    deckId: deck.id,
    ownerUserId,
    command,
    expectedRevision: current.revision,
    now: Math.floor(Date.now() / 1000),
  })
  if (result.kind === 'not_found') return toolError('unknown_slide')
  if (result.kind !== 'applied' && result.kind !== 'unchanged')
    return refusalResult(result.kind, refusal[result.kind])
  const isPublic = result.publication.publication.kind === 'public'
  const handle = isPublic ? await readHandle(env.DB, ownerUserId) : null
  return toolResult({
    state: isPublic ? 'public' : 'draft',
    ...slideLinks(env.PUBLIC_ORIGIN, handle, { slug: deck.slug, isPublic }),
  })
}
