import { followPromptKind, type FollowKind } from '../src/site/home-follow'
import { HOME_SIGN_IN_PATH } from '../src/site/home-shape'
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
  following: boolean
  followsYou: boolean
  signedIn: boolean
}) {
  return (
    <span className="follow-offer">
      {props.signedIn ? (
        <FollowPlus
          lang={props.lang}
          kind={props.kind}
          handle={props.handle}
          name={props.name}
          following={props.following}
          followsYou={props.followsYou}
        />
      ) : (
        <a
          className="plus"
          href={HOME_SIGN_IN_PATH}
          data-login-prompt={followPromptKind(props.kind)}
          aria-haspopup="dialog"
          aria-label={homeText[props.lang].followOf(props.name)}
        >
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d={PLUS_MARK} />
          </svg>
        </a>
      )}
    </span>
  )
}
