/** A colour written as in design-tokens.ts, in the way a browser gives it back. */
export const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`
