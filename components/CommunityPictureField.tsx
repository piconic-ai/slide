'use client'

import {
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from '@barefootjs/client'
import {
  canShrinkPictures,
  preparePicture,
  submitPicture,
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
  let revision = 0
  onMount(() => {
    const available = canShrinkPictures()
    setSupported(available)
    if (!available) setProblem('cannotShrink')
  })
  onCleanup(() => {
    revision++
  })
  const noticeId = 'community-' + props.field.image + '-error'
  const noteId = 'community-' + props.field.image + '-note'
  const form = 'community-' + props.field.image
  const choose = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement
    const selected = input.files?.[0]
    const current = ++revision
    setProblem(null)
    if (!selected) return
    try {
      const prepared = await preparePicture(selected, props.field.limits)
      if (current !== revision || !input.isConnected) return
      if (!prepared.refusal) {
        submitPicture(input, prepared.file)
        return
      }
      setProblem(prepared.refusal)
    } catch {
      if (current !== revision || !input.isConnected) return
      setProblem('cannotShrink')
    }
    input.value = ''
  }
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
            onChange={choose}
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
