import type { AdminNotice } from './admin-notice'
import type { CommunityImage } from './image-policy'

/** The lines of the editing page that open in place, by the id each has there (F30-AC105). */
export type EditLine =
  | 'logo'
  | 'cover'
  | 'name'
  | 'description'
  | 'links'
  | 'gathering'
  | 'admins'
  | 'moderators'
  | 'delete'

/** What the last action on the editing page left to say. */
export type EditNotice =
  | 'saved'
  | `${CommunityImage}${'' | '-removed' | '-refused'}`
  | AdminNotice

/** The line where each was done, which tells of it; none for the words that were saved. */
const LINES: Readonly<Record<EditNotice, EditLine | null>> = {
  saved: null,
  logo: 'logo',
  'logo-removed': 'logo',
  'logo-refused': 'logo',
  cover: 'cover',
  'cover-removed': 'cover',
  'cover-refused': 'cover',
  'admin-added': 'admins',
  'admin-already': 'admins',
  'admin-unknown': 'admins',
  'admin-removed': 'admins',
  'admin-last': 'admins',
  'delete-mismatch': 'delete',
}

const isEditNotice = (value: string): value is EditNotice =>
  Object.hasOwn(LINES, value)

export const editNoticeOf = (value: string | undefined): EditNotice | null =>
  value !== undefined && isEditNotice(value) ? value : null

export const lineOf = (notice: EditNotice | null): EditLine | null =>
  notice && LINES[notice]
