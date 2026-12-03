/** Only the service origin and its production address can identify a hosted slide. */
export function localSlideUrl(value: string, origin: string | undefined) {
  const parsed = URL.parse(value)
  return parsed &&
    (parsed.origin === origin || parsed.origin === 'https://slide.community')
    ? parsed
    : null
}
