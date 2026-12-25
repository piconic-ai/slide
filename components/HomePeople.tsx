import { faceSizes, faceSrcset } from '../src/profile/face-size'
import type { DiscoverPerson } from '../src/site/home-discover'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import { FollowOffer } from './FollowOffer'

/** The widest a face stands here, in pixels (poster-style.ts). */
const FACE = 140

/** The newest people as their faces and names (F44-AC46). */
export function HomePeople(props: {
  lang: Lang
  people: readonly DiscoverPerson[]
  signedIn: boolean
}) {
  return (
    <section className="home-band" aria-labelledby="home-people-title">
      <h2 id="home-people-title">{homeText[props.lang].newPeople}</h2>
      <ul className="newcomers">
        {props.people.map((person) => (
          <li key={person.handle} className="newcomer">
            <a href={person.href}>
              <span className="newcomer-face" aria-hidden="true">
                {person.initial}
                {person.avatarUrl && (
                  <img
                    data-cover=""
                    src={person.avatarUrl}
                    srcset={faceSrcset(person.avatarUrl)}
                    sizes={faceSizes(FACE)}
                    alt=""
                    loading="lazy"
                    referrerpolicy="no-referrer"
                  />
                )}
              </span>
              <span className="newcomer-name">{person.name}</span>
            </a>
            <FollowOffer
              lang={props.lang}
              kind="person"
              handle={person.handle}
              name={'@' + person.handle}
              following={person.following}
              followsYou={person.followsYou}
              signedIn={props.signedIn}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}
