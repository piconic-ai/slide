'use client'

import {
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from '@barefootjs/client'
import {
  canShrinkPictures,
  pictureSelection,
  type PictureLimits,
  type PictureRefusal,
} from '../src/profile/picture-client'

export interface CommunityPicture {
  image: 'logo' | 'cover'
  limits: PictureLimits
  label: string
  reset: string | null
  note: string
  noScript: string
  errors: Record<PictureRefusal, string>
}

export function CommunityPictureField(props: {
  field: CommunityPicture
  logoUrl?: string | null
  initial?: string
  color?: string
  tone?: string
}) {
  const [supported, setSupported] = createSignal(false)
  const [problem, setProblem] = createSignal<PictureRefusal | null>(null)
  const message = createMemo(() => {
    const reason = problem()
    return reason ? props.field.errors[reason] : ''
  })
  const selection = pictureSelection(props.field.limits, setProblem)
  onMount(() => {
    const available = canShrinkPictures()
    setSupported(available)
    if (!available) setProblem('cannotShrink')
  })
  onCleanup(selection.cancel)
  const noticeId = 'community-' + props.field.image + '-error'
  const noteId = 'community-' + props.field.image + '-note'
  const form = 'community-' + props.field.image
  return (
    <div className="community-picture-field">
      <div className="community-image-row">
        {props.field.image === 'logo' ? (
          <span className="community-logo-preview">
            {props.logoUrl ? (
              <img
                className="community-logo community-logo-48"
                src={props.logoUrl}
                alt=""
                width={48}
                height={48}
              />
            ) : (
              <span
                className={`community-logo community-logo-48 tone-${props.color} tone-text-${props.tone}`}
                aria-hidden="true"
              >
                {props.initial}
              </span>
            )}
          </span>
        ) : null}
        <label className="button-secondary picture-pick">
          {props.field.label}
          <input
            type="file"
            name="image"
            form={form + '-form'}
            accept="image/png,image/jpeg,image/webp"
            disabled={!supported()}
            aria-describedby={noteId + ' ' + noticeId}
            onChange={(event: Event) =>
              selection.choose(event.currentTarget as HTMLInputElement)
            }
          />
        </label>
        {props.field.reset ? (
          <button
            className="button-secondary"
            type="submit"
            form={form + '-remove-form'}
          >
            {props.field.reset}
          </button>
        ) : null}
      </div>
      <p className="field-error" id={noticeId} role="alert" hidden={!problem()}>
        {message()}
      </p>
      <p className="field-note" id={noteId}>
        {props.field.note}
      </p>
      <noscript>
        <p className="field-note">{props.field.noScript}</p>
      </noscript>
    </div>
  )
}
