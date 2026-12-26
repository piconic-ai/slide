/**
 * How far a spring is on its way, in even steps from its start to its rest
 * (DESIGN.md, "動き"). This file reaches the browser and reads nothing.
 *
 * What pops swings a little past its place. It is at rest after 340ms.
 */
export const POP = [
  0, 0.0462, 0.157, 0.3, 0.45, 0.591, 0.716, 0.819, 0.9, 0.959, 1, 1.03, 1.04,
  1.05, 1.05, 1.04, 1.03, 1.03, 1.02, 1.02, 1.01, 1.01, 1, 1, 1,
] as const
export const POP_MS = 340

/** The way of what goes from its place on one page to its place on another. It does not swing. */
export const SET = {
  duration: 230,
  easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)',
} as const
