import { and, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, externalSlides, externalTalks } from '../db/schema'
import { readClaimedDocument } from '../external-slides/viewer-store'
import { externalSharePath } from '../external-slides/share-path'
import { externalDocumentPath } from '../communities/external-document'
import { readExternalDocument } from '../communities/external-document-store'
import { externalHttpUrl } from '../communities/external-talk-input'
import { normalizedUrlOf } from '../links/normalize'
import { externalNoteKey } from './external-key'

export async function externalNoteDocument(
  db: D1Database,
  input: string,
  origin: string,
  viewer: string,
) {
  const source = input.length > 2000 ? null : externalHttpUrl(input)
  if (!source) return { kind: 'gone' } as const
  const key = normalizedUrlOf(source)
  const claim = await readClaimedDocument(db, source, key)
  if (claim.kind === 'unavailable') return { kind: 'hidden' } as const
  if (claim.kind === 'public') {
    const doc = claim.document
    return {
      kind: 'readable',
      ...externalNoteKey(doc.source, doc.title, '@' + doc.handle),
      listingId: null,
      path: externalSharePath(doc.handle, doc.key),
    } as const
  }
  const doc = await readExternalDocument(db, source, origin, viewer)
  const first = doc?.listings[0]
  if (doc && first)
    return {
      kind: 'readable',
      ...externalNoteKey(doc.registered.url, first.title, first.presenter),
      listingId: first.id,
      path: externalDocumentPath(doc.registered.url),
    } as const
  const database = drizzle(db)
  const hiddenTalk = await database
    .select({ id: externalTalks.id })
    .from(externalTalks)
    .where(
      and(
        eq(externalTalks.normalized_url, key),
        isNotNull(externalTalks.hidden_at),
      ),
    )
    .limit(1)
    .get()
  // An author's registration stays hidden after its deck is deleted or the
  // source released, for as long as the deck row that holds the takedown lives.
  const hiddenRegistration = hiddenTalk
    ? undefined
    : await database
        .select({ id: externalSlides.deck_id })
        .from(externalSlides)
        .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
        .where(
          and(
            eq(externalSlides.normalized_url, key),
            isNotNull(decks.hidden_at),
          ),
        )
        .limit(1)
        .get()
  return hiddenTalk || hiddenRegistration
    ? ({ kind: 'hidden' } as const)
    : ({ kind: 'gone' } as const)
}
