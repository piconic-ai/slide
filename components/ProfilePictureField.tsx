'use client'

import { createMemo, createSignal, onCleanup } from '@barefootjs/client'
import {
  canShrinkPictures,
  pictureSelection,
  type PictureRefusal,
} from '../src/profile/picture-client'
import {
  PICTURE_MAX_BYTES,
  PICTURE_MAX_SIDE,
  PICTURE_SIDE,
  PICTURE_SMALL_SIDE,
} from '../src/profile/picture-policy'

export function ProfilePictureField(props: {
  initial: string
  imageUrl: string
  uploaded: boolean
  useGravatar: boolean
  heading: string
  pick: string
  remove: string
  gravatar: string
  note: string
  choice: Record<PictureRefusal, string> & { noScript: string }
  notice: { kind: 'error' | 'success'; message: string } | null
}) {
  const [supported, setSupported] = createSignal(false)
  const [problem, setProblem] = createSignal<PictureRefusal | null>(null)
  const error = createMemo(() => {
    const reason = problem()
    return reason ? props.choice[reason] : ''
  })
  const selection = pictureSelection(
    {
      side: PICTURE_SIDE,
      maxSide: PICTURE_MAX_SIDE,
      maxBytes: PICTURE_MAX_BYTES,
      aspect: 1,
      noUpscale: false,
      sniff: false,
      small: { side: PICTURE_SMALL_SIDE, field: 'picture_small' },
    },
    setProblem,
  )
  let sending = false
  let dispose: (() => void) | undefined
  const choose = (event: Event) => {
    if (!sending) void selection.choose(event.currentTarget as HTMLInputElement)
  }
  const bind = (input: HTMLInputElement) => {
    const form = input.form
    // Both requestSubmit() and submit() construct the multipart data; a canceled submit does not.
    const submitted = () => {
      sending = true
    }
    const configure = () => {
      sending = false
      const available = canShrinkPictures()
      setSupported(available)
      setProblem(available ? null : 'cannotShrink')
    }
    const leave = () => {
      selection.cancel()
      input.value = ''
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) configure()
    }
    configure()
    form?.addEventListener('formdata', submitted)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    dispose = () => {
      selection.cancel()
      form?.removeEventListener('formdata', submitted)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', restore)
    }
  }
  onCleanup(() => dispose?.())
  return (
    <div className="field" role="group" aria-labelledby="profile-picture-label">
      <span className="field-label" id="profile-picture-label">
        {props.heading}
      </span>
      <div className="picture-row">
        <span className="settings-face" aria-hidden="true">
          {props.initial}
          <img
            data-cover=""
            src={props.imageUrl}
            alt=""
            loading="lazy"
            referrerpolicy="no-referrer"
          />
        </span>
        <label className="button-secondary picture-pick">
          {props.pick}
          <input
            type="file"
            name="picture"
            form="picture-upload"
            accept="image/png,image/jpeg,image/webp"
            disabled={!supported()}
            aria-describedby="profile-picture-note picture-client-error picture-no-script"
            ref={bind}
            onChange={choose}
          />
        </label>
        {props.uploaded ? (
          <button
            className="button-secondary"
            type="submit"
            form="picture-remove"
          >
            {props.remove}
          </button>
        ) : null}
      </div>
      {props.notice?.kind === 'error' ? (
        <p className="notice-danger field-error" role="alert">
          {props.notice.message}
        </p>
      ) : props.notice ? (
        <p className="notice-success" role="status">
          {props.notice.message}
        </p>
      ) : null}
      <noscript>
        <p className="notice-warning" id="picture-no-script">
          {props.choice.noScript}
        </p>
      </noscript>
      <p
        className="notice-danger field-error"
        role="alert"
        id="picture-client-error"
        hidden={!problem()}
      >
        {error()}
      </p>
      <label className="check-row">
        <input type="hidden" name="gravatar" value="0" />
        <input
          type="checkbox"
          name="gravatar"
          value="1"
          checked={props.useGravatar}
        />
        {props.gravatar}
      </label>
      <p className="field-note" id="profile-picture-note">
        {props.note}
      </p>
    </div>
  )
}
