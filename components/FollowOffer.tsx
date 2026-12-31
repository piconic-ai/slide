import {
  followPromptKind,
  HOME_SIGN_IN_PATH,
  type FollowKind,
} from '../src/site/home-follow'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import { PLUS_MARK } from '../src/site/plus-mark'
import { FollowPlus } from './FollowPlus'

/** The "+" beside a person or a community: to follow, or to sign in first. */
export function FollowOffer(props: {
  lang: Lang
  kind: FollowKind
  handle: string
  name: string
  /** What they are called themselves, where that is another name (F50-AC312). */
  ownName?: string
  following: boolean
  followsYou: boolean
  signedIn: boolean
  /** The sign-in that comes back to this page; that of the top page without it. */
  signIn?: string
}) {
  return (
    <span className="follow-offer">
      {props.signedIn ? (
        <FollowPlus
          lang={props.lang}
          kind={props.kind}
          handle={props.handle}
          name={props.name}
          ownName={props.ownName}
          following={props.following}
          followsYou={props.followsYou}
        />
      ) : (
        <a
          className="plus"
          href={props.signIn ?? HOME_SIGN_IN_PATH}
          data-login-prompt={followPromptKind(props.kind)}
          aria-haspopup="dialog"
          aria-label={homeText[props.lang].followOf(props.name)}
          data-own-label={
            props.ownName && homeText[props.lang].followOf(props.ownName)
          }
        >
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d={PLUS_MARK} />
          </svg>
        </a>
      )}
    </span>
  )
}
