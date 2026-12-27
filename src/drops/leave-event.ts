/**
 * Sent from a frame before it does what reads this page anew, or leaves it. A part
 * of the page that would lose something stops it. Where a `detail` is given, what is
 * stopped is over but for that: it is called once nothing is left to lose.
 */
export const LEAVE_EVENT = 'slide-leave-page'
export type LeaveEvent = CustomEvent<(() => void) | undefined>
