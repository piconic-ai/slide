/**
 * Sent from a frame before it does what ends on another page, or on this one read
 * anew. A part of this page that would lose something stops it, and calls the
 * `detail` once its author gave that up: then the frame asks again.
 */
export const LEAVE_EVENT = 'slide-leave-page'
export type LeaveEvent = CustomEvent<() => void>
