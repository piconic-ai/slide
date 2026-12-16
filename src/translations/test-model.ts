type ModelPage = { page: number; texts: string[] }

export function readModelInput(
  messages: readonly { role: string; content: string }[],
): { target: 'ja' | 'en'; pages: ModelPage[] } {
  const user = messages.find((message) => message.role === 'user')
  if (!user) throw new Error('Missing user message')
  return JSON.parse(user.content)
}

export function modelLines(
  pages: readonly ModelPage[],
  source: 'ja' | 'en',
  translate: (text: string) => string,
): string {
  return pages
    .map(({ page, texts }) =>
      JSON.stringify({ page, source, texts: texts.map(translate) }),
    )
    .join('\n')
}
