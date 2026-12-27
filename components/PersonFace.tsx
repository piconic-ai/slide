import { initialOf } from '../src/communities/logo'
import { FACE_SHOWN } from '../src/profile/face-size'
import { FaceImage } from './FaceImage'

/**
 * A person's picture in a list, or the first letter of their name where they have
 * none. The letter stays under the picture, so it also shows when the picture
 * cannot be read: an image that fails is hidden (cover-fallback-client.ts).
 */
export function PersonFace(props: { name: string; avatarUrl: string | null }) {
  return (
    <span className="person-face" aria-hidden="true">
      {initialOf(props.name)}
      {props.avatarUrl && (
        <FaceImage src={props.avatarUrl} shown={FACE_SHOWN.list} />
      )}
    </span>
  )
}
