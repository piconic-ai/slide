/** @jsxImportSource hono/jsx */
import type { CommunityCard } from './community-card'

/** The images decorate the adjacent name and the whole card links to the community. */
export const communityCard = (card: CommunityCard) => (
  <li class="community-card">
    <a href={card.href}>
      <span
        class={`community-card-cover community-card-cover-${card.cover.kind}`}
        aria-hidden="true"
      >
        {card.cover.kind === 'image' ? (
          <img src={card.cover.url} alt="" referrerpolicy="no-referrer" />
        ) : (
          card.cover.squares.map((square) => <span class={square}></span>)
        )}
      </span>
      <span class="community-card-head">
        {card.logo.kind === 'image' ? (
          <img
            class="community-card-logo"
            src={card.logo.url}
            alt=""
            width="48"
            height="48"
          />
        ) : (
          <span
            class={'community-card-logo ' + card.logo.className}
            aria-hidden="true"
          >
            {card.logo.letter}
          </span>
        )}
        <span class="community-card-name">{card.name}</span>
      </span>
      <span class="community-card-description">{card.description}</span>
    </a>
  </li>
)
