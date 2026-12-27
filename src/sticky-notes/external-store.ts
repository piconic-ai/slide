import { and, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, externalSlides, externalTalks } from '../db/schema'
import { readClaimedDocument } from '../external-slides/viewer-store'
import { externalSharePath } from '../external-slides/share-path'
import { externalDocumentPath } from '../communities/external-document'
import { readExternalDocument } from '../communities/external-document-store'
import { externalHttpUrl } from '../communities/external-talk-input'
import { chosenColoursSchema } from '../decks/chosen-colours'
import { deckSlugSchema } from '../decks/deck-id'
import { normalizedUrlOf } from '../links/normalize'
import { handleSchema } from '../share/handle'
import { listedDeck, listedTalk } from '../site/listed-slide'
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
  if (claim.kind === 'unavailable' && claim.takenDown)
    return { kind: 'hidden' } as const
  if (claim.kind === 'public') {
    const doc = claim.document
    const key = externalNoteKey(doc.source, doc.title, '@' + doc.handle)
    return {
      kind: 'readable',
      ...key,
      path: externalSharePath(doc.handle, doc.key),
      deckId: doc.id,
      slide: listedDeck({
        deckId: doc.id,
        handle: handleSchema.parse(doc.handle),
        slug: deckSlugSchema.parse(doc.slug),
        title: key.title,
        colours: chosenColoursSchema.parse(doc.colours),
        authorName: doc.authorName,
        deploymentId: null,
        coverPath: null,
        externalUrl: doc.key,
      }),
    } as const
  }
  // The slides of a suspended author hide what a community listed as well.
  const doc =
    claim.kind === 'unavailable'
      ? null
      : await readExternalDocument(db, source, origin, viewer)
  const first = doc?.listings[0]
  if (doc && first) {
    const { url } = doc.registered
    const key = externalNoteKey(url, first.title, first.presenter)
    return {
      kind: 'readable',
      ...key,
      path: externalDocumentPath(url),
      deckId: null,
      slide: listedTalk({
        id: first.id,
        title: key.title,
        url,
        presenter: key.author,
      }),
    } as const
  }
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
