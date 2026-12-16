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

// Each piece represents generated text inside one upstream SSE event.
export function modelStream(...pieces: (string | Promise<string>)[]) {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const content = await pieces.shift()
      if (content === undefined) {
        controller.enqueue(encoder.encode('data: [DONE]\n\n'))
        controller.close()
        return
      }
      const chunk = {
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { content }, finish_reason: null }],
      }
      controller.enqueue(
        encoder.encode('data: ' + JSON.stringify(chunk) + '\n\n'),
      )
    },
  })
}
