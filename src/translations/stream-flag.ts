export type StreamFlag =
  | Readonly<{ kind: 'off' }>
  | Readonly<{ kind: 'all' }>
  /** Keys are "handle/slug", lower case. */
  | Readonly<{ kind: 'decks'; decks: ReadonlySet<string> }>

export function parseStreamFlag(value: unknown): StreamFlag {
  if (typeof value !== 'string') return { kind: 'off' }
  const setting = value.trim().toLowerCase()
  if (setting === 'on') return { kind: 'all' }

  const decks = new Set<string>()
  for (const item of setting.split(',')) {
    const key = item.trim()
    if (!key.startsWith('@') && /^[^/]+\/[^/]+$/.test(key)) decks.add(key)
  }
  return decks.size ? { kind: 'decks', decks } : { kind: 'off' }
}

export function streamEnabledFor(
  flag: StreamFlag,
  handle: string,
  slug: string,
): boolean {
  switch (flag.kind) {
    case 'off':
      return false
    case 'all':
      return true
    case 'decks':
      return flag.decks.has(`${handle.toLowerCase()}/${slug.toLowerCase()}`)
  }
}
