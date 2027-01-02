'use client'

import { Checkbox } from './ui/checkbox'
import { Button } from './ui/button'
import { Notice } from './Notice'

import { FaceImage } from './FaceImage'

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
  imageUrl: string | null
  uploaded: boolean
  useGravatar: boolean
  /** What is saved of it: a refused form comes back with what was chosen. */
  savedGravatar: boolean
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
    // Giving up its line is giving up the picture that is still being made small, too.
    const giveUp = input.closest('details')?.querySelector('[data-give-up]')
    giveUp?.addEventListener('click', leave)
    configure()
    form?.addEventListener('formdata', submitted)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    dispose = () => {
      selection.cancel()
      giveUp?.removeEventListener('click', leave)
      form?.removeEventListener('formdata', submitted)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', restore)
    }
  }
  onCleanup(() => dispose?.())
  return (
    <div className="field" role="group" aria-label={props.heading}>
      <div className="picture-row">
        <span className="settings-face" aria-hidden="true">
          {props.initial}
          {props.imageUrl && <FaceImage src={props.imageUrl} />}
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
          <Button variant="outline" type="submit" form="picture-remove">
            {props.remove}
          </Button>
        ) : null}
      </div>
      {props.notice?.kind === 'error' ? (
        <Notice tone="danger" role="alert" fieldError>
          {props.notice.message}
        </Notice>
      ) : props.notice ? (
        <Notice tone="success" role="status">
          {props.notice.message}
        </Notice>
      ) : null}
      <noscript>
        <p className="notice-warning" id="picture-no-script">
          {props.choice.noScript}
        </p>
      </noscript>
      <Notice
        tone="danger"
        fieldError
        role="alert"
        id="picture-client-error"
        hidden={!problem()}
      >
        {error()}
      </Notice>
      <input type="hidden" name="gravatar" value="0" />
      <label className="choice">
        <Checkbox
          id="profile-gravatar"
          name="gravatar"
          value="1"
          checked={props.useGravatar}
          data-saved={props.savedGravatar ? 'on' : 'off'}
        />
        <span>{props.gravatar}</span>
      </label>
      <p className="field-note" id="profile-picture-note">
        {props.note}
      </p>
    </div>
  )
}
