/**
 * A page as it would be at another address. Its header names the address that was opened,
 * in the links to other languages and, written in full, in the way back from signing in.
 */
export const atAddress = (html: string, opened: string, other: string) =>
  html
    .replaceAll(opened, other)
    .replaceAll(encodeURIComponent(opened), encodeURIComponent(other))
