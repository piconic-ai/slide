import { html } from 'hono/html'

/**
 * The styles of the pages of communities: their own page, the forms that
 * make and edit one, and the logo. They come with each page's markup, so a
 * move between pages carries them; every value is a token.
 */
export const communityStyle = html`<style>
  .community-logo {
    display: grid;
    place-items: center;
    flex: none;
    box-sizing: border-box;
    border-radius: 22%;
    background: var(--secondary);
    color: var(--foreground);
    font-weight: 800;
    font-family: var(--font-head);
    line-height: 1;
    object-fit: cover;
    overflow: hidden;
  }
  .community-logo-64 {
    width: 64px;
    height: 64px;
    font-size: 28px;
  }
  .community-logo-48 {
    width: 48px;
    height: 48px;
    font-size: 22px;
  }
  .community-logo-32 {
    width: 32px;
    height: 32px;
    font-size: 17px;
  }
  .community-logo-28 {
    width: 28px;
    height: 28px;
    font-size: var(--text-note);
  }
  /* Its own picture as a band over all of it, whatever its shape is. */
  .community-page > .cover-image {
    margin: 0 0 14px;
  }
  .community-head {
    padding-top: 12px;
  }
  .community-head > .gathering-ways {
    margin-top: 16px;
  }
  .community-head > .poster-name {
    margin-bottom: clamp(10px, 1.4vw, 20px);
  }
  .community-description {
    margin: 0;
    max-width: 40em;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  /* Communities are words, one under the other. A name is as large as the line has
     room for, by its width in ems (name-width.ts). */
  .community-names {
    --logo: 64px;
    --gap: 22px;
    --most: 62px;
    display: grid;
    gap: clamp(14px, 2vw, 26px);
    margin: 24px 0 0;
    padding: 0;
    list-style: none;
  }
  .community-names > li {
    display: flex;
    align-items: center;
    gap: var(--gap);
    min-width: 0;
  }
  .community-names > li > a {
    --ems: calc(
      var(--tens, 0) * 10 + var(--ones, 0) + var(--tenths, 0) / 10 +
        var(--hundredths, 0) / 100
    );
    min-width: 0;
    color: inherit;
    font: 800
      clamp(
        24px,
        (
            min(100vw, 1460px) - 2 * var(--pad) - var(--logo) - 44px - 2 *
              var(--gap)
          ) /
          var(--ems),
        var(--most)
      ) /
      1.12 var(--font-head);
    letter-spacing: -0.012em;
    overflow-wrap: anywhere;
    text-decoration: none;
  }
  @media (max-width: 760px) {
    .community-names {
      --logo: 44px;
      --gap: 12px;
      --most: 34px;
    }
    .community-names .community-logo {
      width: var(--logo);
      height: var(--logo);
      font-size: 20px;
    }
  }
  /* The gatherings of a page that begins with a name of its own, which stays the
     largest. */
  .posters-under {
    row-gap: clamp(44px, 4.4vw, 64px);
  }
  .posters.posters-under > .poster > .poster-name > * {
    --least: 24px;
    --most: 40px;
  }
  .community-head > .poster-name > * {
    --least: 44px;
  }
  @media (max-width: 760px) {
    .posters.posters-under > .poster > .poster-name > * {
      --most: 28px;
    }
    .community-head > .poster-name > * {
      --least: 32px;
    }
  }
  /* All of them in twos, the first as well. */
  .posters-even > .poster:first-child {
    grid-column: auto;
    grid-row: span 2;
    grid-template-rows: subgrid;
    row-gap: clamp(8px, 1vw, 15px);
  }
  /* The newest slides of each are one row, also on the smallest phone. */
  .posters-even > .poster > .poster-slides {
    --narrow: 4;
  }
  @media (max-width: 379px) {
    .posters.posters-even > .poster > .poster-slides[data-size] {
      grid-template-columns: repeat(var(--narrow), minmax(0, 1fr));
    }
  }
  .posters-even > .poster:first-child > .poster-slides {
    grid-template-columns: repeat(var(--half), minmax(0, 1fr));
  }
  /* What else can be done stands at the end of the line of the name. */
  .poster:has(> .poster-ways) {
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 12px;
  }
  .poster:has(> .poster-ways) > .poster-slides {
    grid-column: 1 / -1;
  }
  .poster-ways {
    display: flex;
    align-items: center;
    align-self: end;
    gap: 8px;
  }
  /* The forms that make and edit a community. */
  .community-form-page {
    max-width: 600px;
    margin: 20px 0 0;
  }
  .community-form-page h1 {
    margin: 0 0 8px;
  }
  .community-form .field {
    margin: 0 0 24px;
  }
  .community-form .prefixed-field input,
  .community-form .prefixed-field input:focus {
    border: 0;
    max-width: none;
  }
  .community-form input,
  .community-form textarea,
  .community-form .prefixed-field {
    max-width: none;
  }
  .community-links {
    margin: 0 0 24px;
    padding: 0;
    border: 0;
  }
  .community-links > legend {
    padding: 0;
  }
  .community-link-forms {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 4px 16px;
    margin: 12px 0 16px;
    font-size: var(--text-note);
  }
  .community-link-forms dt {
    font-weight: 700;
    font-family: var(--font-head);
  }
  .community-link-forms dd {
    margin: 0;
    color: var(--muted-foreground);
    overflow-wrap: anywhere;
  }
  @media (max-width: 599px) {
    .community-link-forms {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
    }
    .community-link-forms dd {
      margin-bottom: 8px;
    }
  }
  .community-link-row {
    margin: 0 0 12px;
  }
  .community-link-line {
    display: flex;
    gap: 8px;
  }
  .community-link-line > input {
    flex: 1;
    min-width: 0;
  }
  .community-link-line > button {
    flex: none;
  }
  .community-logo-preview {
    display: contents;
  }
  .community-appearance,
  .community-picture-field {
    display: contents;
  }
  .community-image-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  /* The five color swatches: each radio covers its own swatch and name. */
  .community-colors {
    min-width: 0;
    margin: 0 0 24px;
    padding: 0;
    border: 0;
  }
  .community-colors > legend {
    padding: 0;
  }
  .community-color-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    margin: 8px 0 0;
  }
  .community-color {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 52px;
    padding: 4px 0;
    font-size: var(--text-note);
    font-weight: 400;
    cursor: pointer;
  }
  .community-color > input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .community-swatch {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 44px;
    height: 44px;
    border-radius: 22%;
    font-size: 22px;
    font-weight: 800;
    font-family: var(--font-head);
    line-height: 1;
  }
  .community-color > input:checked + .community-swatch {
    box-shadow:
      0 0 0 3px var(--background),
      0 0 0 5px var(--foreground);
  }
  .community-color > input:checked + .community-swatch::after {
    content: '✓';
  }
  .community-color > input:checked ~ .community-color-name {
    font-weight: 700;
    font-family: var(--font-head);
  }
  .community-color > input:focus-visible + .community-swatch {
    outline: 4px solid var(--ring);
    outline-offset: 8px;
  }
  .community-cover-preview > .cover-pattern,
  .community-cover-preview > .cover-image {
    margin: 0 0 12px;
  }
  .community-form-page .panel {
    margin-top: 40px;
  }
  .community-form-page [role='status'] {
    margin: 0 0 24px;
  }
  .community-admin {
    padding: 8px 0;
    border-top: 1px solid var(--border);
  }
  /* The row of a list of people is a wrapping flex row: the name and the
     button take a line of their own, and the reason one below. */
  .community-admin-line {
    display: flex;
    flex-basis: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .community-admin-last {
    flex-basis: 100%;
    margin: 0;
  }
  .community-admin-line > a {
    display: flex;
    flex-direction: column;
    min-width: 0;
    color: var(--foreground);
  }
  .community-admin form,
  .community-admin-add {
    margin: 0;
  }
  .community-admin-add {
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }
  .community-admin-add .prefixed-field {
    flex: 1;
    min-width: 0;
    max-width: none;
  }
  .community-admin-add .prefixed-field input {
    border: 0;
    max-width: none;
  }
  .community-scope {
    margin: 24px 0 0;
    max-width: 40em;
  }
  .community-delete input {
    max-width: none;
    margin-bottom: 16px;
  }
  .field-error[hidden] {
    display: none;
  }
  /* The hidden first button that Enter presses. */
  .default-submit {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    border: 0;
    padding: 0;
  }
</style>`
