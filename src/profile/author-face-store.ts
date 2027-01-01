import { accounts, profilePictures, profiles } from '../db/schema'

/**
 * The columns that decide an author's face, for a list's query to read
 * beside each slide, so a card's picture costs no query of its own. The query
 * joins both tables to `accounts` from the left, as an author may have no
 * profile and no picture. Their names are those of `authorFaceColumns`.
 */
export const authorFaceFields = {
  authorUserId: accounts.user_id,
  uploadedAt: profilePictures.uploaded_at,
  useGravatar: profiles.use_gravatar,
  gravatarAt: profiles.gravatar_at,
  gravatarFound: profiles.gravatar_found,
}
