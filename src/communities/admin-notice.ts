/** What an action on the admins or the deletion left to say. */
export type AdminNotice =
  | 'admin-added'
  | 'admin-already'
  | 'admin-unknown'
  | 'admin-removed'
  | 'admin-last'
  | 'delete-mismatch'

/** Whether a notice tells of something refused. */
export const isRefusal = (notice: AdminNotice) =>
  notice === 'admin-unknown' ||
  notice === 'admin-last' ||
  notice === 'delete-mismatch' ||
  notice === 'admin-already'
