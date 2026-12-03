'use client'

import { createMemo, createSignal } from '@barefootjs/client'
import type { CommunityColor } from '../src/site/cover-pattern'
import {
  CommunityPictureField,
  type CommunityPicture,
} from './CommunityPictureField'

type ColorOption = { value: CommunityColor; label: string; tone: string }
interface AppearanceProps {
  selected: CommunityColor | null
  saved: CommunityColor
  options: readonly ColorOption[]
  colorsLabel: string
  colorsNote: string
  colorsError: string | null
  logoLabel: string
  logoUrl: string | null
  initial: string
  logo: CommunityPicture
  coverLabel: string
  coverAlt: string
  coverUrl: string | null
  shades: readonly string[]
  cover: CommunityPicture
}

/** One choice previews both the community's initial and the default cover. */
export function CommunityAppearance(props: AppearanceProps) {
  const [chosen, choose] = createSignal(props.selected)
  const color = createMemo(() => chosen() ?? props.saved)
  const tone = createMemo(
    () => props.options.find((option) => option.value === color())!.tone,
  )
  return (
    <div className="community-appearance">
      <fieldset
        className="community-colors"
        aria-describedby={
          props.colorsError
            ? 'community-color-note community-color-error'
            : 'community-color-note'
        }
      >
        <legend className="field-label">{props.colorsLabel}</legend>
        <div className="community-color-row">
          {props.options.map((option) => (
            <label className="community-color" key={option.value}>
              <input
                type="radio"
                name="color"
                value={option.value}
                checked={chosen() === option.value}
                required
                onChange={() => choose(option.value)}
              />
              <span
                className={`community-swatch tone-${option.value} tone-text-${option.tone}`}
                aria-hidden="true"
              ></span>
              <span className="community-color-name">{option.label}</span>
            </label>
          ))}
        </div>
        {props.colorsError ? (
          <p className="field-error" id="community-color-error">
            {props.colorsError}
          </p>
        ) : null}
        <p className="field-note" id="community-color-note">
          {props.colorsNote}
        </p>
      </fieldset>
      <div className="field">
        <p className="field-label">{props.logoLabel}</p>
        <CommunityPictureField
          field={props.logo}
          logoUrl={props.logoUrl}
          initial={props.initial}
          color={color()}
          tone={tone()}
        />
      </div>
      <div className="field">
        <p className="field-label">{props.coverLabel}</p>
        <div className="community-cover-preview">
          {props.coverUrl ? (
            <img
              className="cover-image"
              src={props.coverUrl}
              alt={props.coverAlt}
              referrerpolicy="no-referrer"
            />
          ) : (
            <div
              className="cover-pattern"
              role="img"
              aria-label={props.coverAlt}
            >
              {props.shades.map((shade, i) => (
                <span key={i} className={`tone-${color()}${shade}`}></span>
              ))}
            </div>
          )}
        </div>
        <CommunityPictureField field={props.cover} />
      </div>
    </div>
  )
}
