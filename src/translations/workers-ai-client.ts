import { z } from 'zod'
import {
  TRANSLATION_CALL_OPTIONS,
  TRANSLATION_MODEL,
  type ChatMessage,
} from './prompt'

/** What this file asks of the binding when a call goes through a gateway. */
type GatewayOptions = Readonly<{
  gateway: Readonly<{ id: string; skipCache: boolean; collectLog: boolean }>
}>

/** The part of the Workers AI binding this file uses. */
export type AiBinding = Readonly<{
  run: (
    model: string,
    input: unknown,
    options?: GatewayOptions,
  ) => Promise<unknown>
}>

/**
 * Where a call goes, from TRANSLATION_AI_GATEWAY. Unset means a direct call.
 * A set but unusable name means no call: falling back to a direct call would
 * leave the gateway's spend limit off without anyone noticing.
 */
export type GatewayChoice =
  | Readonly<{ kind: 'direct' }>
  | Readonly<{ kind: 'gateway'; id: string }>
  | Readonly<{ kind: 'invalid' }>

const gatewayId = /^[a-z0-9][a-z0-9-]{0,62}$/

export function parseGateway(input: unknown): GatewayChoice {
  if (input === undefined) return { kind: 'direct' }
  if (typeof input === 'string' && gatewayId.test(input))
    return { kind: 'gateway', id: input }
  return { kind: 'invalid' }
}

const answerSchema = z.object({
  choices: z
    .tuple([
      z.object({
        message: z.object({ content: z.string().min(1) }),
      }),
    ])
    .rest(z.unknown()),
})

function runModel(ai: AiBinding, choice: GatewayChoice, input: unknown) {
  if (choice.kind === 'invalid')
    throw new Error('The AI Gateway name is not usable')
  if (choice.kind === 'direct') return ai.run(TRANSLATION_MODEL, input)
  return ai.run(TRANSLATION_MODEL, input, {
    gateway: { id: choice.id, skipCache: true, collectLog: false },
  })
}

/**
 * Asks Workers AI through the account's binding and returns the model's text.
 * Rejects on binding failure, an unusable gateway name, or an unknown answer
 * shape so the caller can leave the page as it is. Through a gateway, the
 * gateway's cache and request log are not used: this service keeps its own
 * translations, and the sentences are the slide's text.
 */
export function askWorkersAi(
  ai: AiBinding,
  choice: GatewayChoice,
): (messages: readonly ChatMessage[]) => Promise<string> {
  return async (messages) => {
    const input = { messages, ...TRANSLATION_CALL_OPTIONS }
    const answer = await runModel(ai, choice, input)
    const result = answerSchema.safeParse(answer)
    if (!result.success)
      throw new Error('Workers AI answered in an unknown shape')
    return result.data.choices[0].message.content
  }
}

// workers-types promises only a ReadableStream for stream: true. In the
// 2026-12-16 CLI sample only choices[0].delta.content carried generated text.
// Reasoning was separate and there was no response field.
const deltaSchema = z.object({
  role: z.literal('assistant').optional(),
  content: z.string().nullish(),
  reasoning: z.string().optional(),
  reasoning_content: z.string().optional(),
})
const chunkSchema = z.union([
  z.object({
    choices: z.tuple([z.object({ delta: deltaSchema })]).rest(z.unknown()),
  }),
  z.object({ choices: z.tuple([]).optional(), usage: z.object({}) }),
])

function readContent(data: string): string | undefined {
  const chunk = chunkSchema.parse(JSON.parse(data))
  return chunk.choices?.[0]?.delta.content ?? undefined
}

function* dataFields(lines: string[]) {
  for (const line of lines) {
    if (!line) continue
    if (!line.includes(':')) throw new Error('Unexpected SSE field')
    if (line.startsWith('data:')) yield line.slice(5).trim()
  }
}

async function* dataLines(stream: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false })
  const reader = stream.getReader()
  let carry = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      const text = done
        ? decoder.decode()
        : decoder.decode(value, { stream: true })
      const lines = (carry + text).split(/\r?\n/)
      carry = done ? '' : (lines.pop() ?? '')
      yield* dataFields(lines)
      if (done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

/**
 * Asks Workers AI for a streamed answer and yields the generated text piece by piece.
 * Rejects (throws from the iterator) on binding failure, an unusable gateway name, or an
 * unknown shape, so the caller can leave the pages as they are.
 */
export function askWorkersAiStream(
  ai: AiBinding,
  choice: GatewayChoice,
): (messages: readonly ChatMessage[]) => AsyncIterable<string> {
  return async function* (messages) {
    try {
      const answer = await runModel(ai, choice, {
        messages,
        ...TRANSLATION_CALL_OPTIONS,
        stream: true,
      })
      if (!(answer instanceof ReadableStream))
        throw new Error('Expected a stream')
      let received = false
      for await (const data of dataLines(answer)) {
        if (data === '[DONE]') break
        const content = readContent(data)
        if (!content) continue
        received = true
        yield content
      }
      if (!received) throw new Error('Missing generated text')
    } catch {
      throw new Error('Workers AI stream failed')
    }
  }
}
