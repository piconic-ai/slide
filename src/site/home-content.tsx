/** @jsxImportSource hono/jsx */
import { HomeCommunities } from '@/components/HomeCommunities'
import { HomePeople } from '@/components/HomePeople'
import { HomeSlides } from '@/components/HomeSlides'
import { MorePosters } from '@/components/MorePosters'
import { Poster } from '@/components/Poster'
import { TranslatedImages } from '@/components/TranslatedImages'
import type { ReceiveCaps } from '../translations/receive-caps'
import type { HomeCommunity, HomePerson } from './home-newcomers'
import type { Posters } from './home-posters'
import type { HomeSlide, MoreSlides } from './home-slides'
import type { Lang } from './i18n'

/** The slides of the top page: the same for everyone who hides nobody's. */
export type HomeLists = Posters &
  Readonly<{
    /** The first of the slides that stand on none of the posters. */
    slides: readonly HomeSlide[]
    moreSlides: boolean
  }>

/** What the top page holds from its first HTML on (F44-AC48). */
export type HomeContent = HomeLists &
  Readonly<{
    /** The new slides past the first ones, where a reader had asked for them. */
    kept: MoreSlides | null
    people: readonly HomePerson[]
    communities: readonly HomeCommunity[]
    signedIn: boolean
    translationCaps?: ReceiveCaps
    translatedImages: boolean
  }>

/**
 * The top page: the gatherings with everyone's slides, the slides of no
 * gathering, and the newest people and communities. What there is none of is
 * left out, its heading with it (F44-AC46).
 */
export const homeContent = (lang: Lang, content: HomeContent) => (
  <>
    {content.posters.length > 0 && (
      <div class="posters">
        {content.posters.map((poster, index) => (
          <Poster poster={poster} place={index === 0 ? 'first' : 'half'} />
        ))}
      </div>
    )}
    {content.next && <MorePosters lang={lang} next={content.next} />}
    {content.slides.length > 0 && (
      <>
        <HomeSlides
          lang={lang}
          first={content.slides}
          more={content.moreSlides}
          kept={content.kept ?? undefined}
          translationCaps={content.translationCaps}
        />
        {content.translatedImages && (
          <TranslatedImages enabled language={lang} />
        )}
      </>
    )}
    {content.people.length > 0 && (
      <HomePeople
        lang={lang}
        people={content.people}
        signedIn={content.signedIn}
      />
    )}
    {content.communities.length > 0 && (
      <HomeCommunities
        lang={lang}
        communities={content.communities}
        signedIn={content.signedIn}
      />
    )}
  </>
)
