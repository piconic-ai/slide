import { communityTitleTranslation } from '../communities/handle-routes'
import { readKeptSlides } from '../share/kept-list-store'
import type { Lang } from '../site/i18n'
import type { Embed, TitleFor } from './markdown'

/**
 * The pages of other slides in an article, with the titles of these for a reader of
 * another language (F50-AC320): translated where that is kept, and else for the browser
 * to ask for, where the author of the slides lets it. Both are read at once.
 */
export async function withTitles(
  env: Env,
  embeds: ReadonlyMap<string, Embed>,
  language: Lang,
): Promise<ReadonlyMap<string, Embed>> {
  const named = [...embeds.values()].flatMap((embed) =>
    embed.kind === 'other' && embed.deck
      ? [{ ...embed.deck, title: embed.title }]
      : [],
  )
  if (!named.length) return embeds
  const slides = named.map(({ title, deploymentId: id }) => ({
    title,
    cover: { kind: 'deployment', id } as const,
  }))
  const [kept, asked] = await Promise.all([
    readKeptSlides(env, slides, language),
    // The article is there without them.
    communityTitleTranslation(env, named, language).catch(() => undefined),
  ])
  const titleFor = (id: string): TitleFor | undefined => {
    const text = kept.titles.get(id)
    if (text !== undefined) return { kind: 'kept', text }
    const item = asked?.titles.get(id)
    return item && { kind: 'asked', handle: item.handle, slug: item.slug }
  }
  return new Map(
    [...embeds].map(([key, embed]) => [
      key,
      embed.kind === 'other' && embed.deck
        ? { ...embed, titleFor: titleFor(embed.deck.deploymentId) }
        : embed,
    ]),
  )
}
