import type { Published } from '../metrics/published-routes'
import { listOwnDecks } from '../decks/own-decks-store'
import type { OwnDeck } from '../decks/own-decks'
import { setExternalPublication } from '../external-slides/publication-store'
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

async function unavailableVersion(database: D1Database, deckId: string) {
  const hold = await readTakedown(database, deckId)
  const reason =
    hold !== 'missing' && blockedByTakedown(hold) ? 'hidden' : 'not_publishable'
  return refusalResult(reason, refusal[reason])
}

async function changeExternalPublication(
  env: Env,
  owner: string,
  deckId: string,
  deck: Extract<OwnDeck, { external: unknown }>,
  revision: number,
  publish: boolean,
) {
  const result = await setExternalPublication(env.DB, {
    owner,
    deckId,
    revision,
    publish,
    now: Math.floor(Date.now() / 1000),
  })
  if (result === 'not_found') return toolError('unknown_slide')
  if (result !== 'applied' && result !== 'unchanged')
    return refusalResult(result, refusal[result])
  const handle = publish ? await readHandle(env.DB, owner) : null
  return toolResult({
    state: publish ? 'public' : 'draft',
    ...slideLinks(env.PUBLIC_ORIGIN, handle, { ...deck, isPublic: publish }),
  })
}

export async function changeSlidePublication(
  {
    env,
    ownerUserId,
    onPublished,
  }: {
    env: Env
    ownerUserId: string
    onPublished: (event: Published) => Promise<void>
  },
  slug: string,
  action: 'publish' | 'unpublish',
) {
  const deck = await resolveDeck(env.DB, ownerUserId, slug)
  if (!deck) return toolError('unknown_slide')
  const current = await readPublication(env.DB, deck.id, ownerUserId)
  if (!current) return toolError('unknown_slide')
  const [summary] = await listOwnDecks(env.DB, ownerUserId, deck.slug)
  if (summary && 'external' in summary)
    return changeExternalPublication(
      env,
      ownerUserId,
      deck.id,
      summary,
      current.revision,
      action === 'publish',
    )
  const command =
    action === 'publish'
      ? await publishCommand(env.DB, deck.id, current.publication)
      : ({ kind: 'pause' } as const)
  if (!command) return unavailableVersion(env.DB, deck.id)
  const now = Math.floor(Date.now() / 1000)
  const result = await applyAuthorCommand(env.DB, {
    deckId: deck.id,
    ownerUserId,
    command,
    expectedRevision: current.revision,
    now,
  })
  if (result.kind === 'not_found') return toolError('unknown_slide')
  if (result.kind !== 'applied' && result.kind !== 'unchanged')
    return refusalResult(result.kind, refusal[result.kind])
  if (result.kind === 'applied' && command.kind === 'publish')
    await onPublished({
      deckId: deck.id,
      deploymentId: command.deploymentId,
      at: now,
    })
  const isPublic = result.publication.publication.kind === 'public'
  const handle = isPublic ? await readHandle(env.DB, ownerUserId) : null
  return toolResult({
    state: isPublic ? 'public' : 'draft',
    ...slideLinks(env.PUBLIC_ORIGIN, handle, { slug: deck.slug, isPublic }),
  })
}
