import type { HomeCommunity } from '../src/site/home-newcomers'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import { FollowOffer } from './FollowOffer'

/** The newest communities as their names alone (F44-AC46). */
export function HomeCommunities(props: {
  lang: Lang
  communities: readonly HomeCommunity[]
  signedIn: boolean
}) {
  return (
    <section className="home-band" aria-labelledby="home-communities-title">
      <h2 id="home-communities-title" className="home-label">
        {homeText[props.lang].communities}
      </h2>
      <ul className="words">
        {props.communities.map((community) => (
          <li key={community.handle}>
            <a href={community.href} data-own-words={community.name.original}>
              {community.name.text}
            </a>
            <FollowOffer
              lang={props.lang}
              kind="community"
              handle={community.handle}
              name={community.name.text}
              ownName={community.name.original}
              following={false}
              followsYou={false}
              signedIn={props.signedIn}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
