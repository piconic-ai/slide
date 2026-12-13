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
    if (choice.kind === 'invalid')
      throw new Error('The AI Gateway name is not usable')
    const input = { messages, ...TRANSLATION_CALL_OPTIONS }
    const answer =
      choice.kind === 'gateway'
        ? await ai.run(TRANSLATION_MODEL, input, {
            gateway: { id: choice.id, skipCache: true, collectLog: false },
          })
        : await ai.run(TRANSLATION_MODEL, input)
    const result = answerSchema.safeParse(answer)
    if (!result.success)
      throw new Error('Workers AI answered in an unknown shape')
    return result.data.choices[0].message.content
  }
}
