import { z } from 'zod'
import { TRANSLATION_MODEL, type ChatMessage } from './prompt'

/** The part of the Workers AI binding this file uses. */
export type AiBinding = Readonly<{
  run: (model: string, input: unknown) => Promise<unknown>
}>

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
 * Rejects on binding failure or an unknown answer shape so the caller can
 * leave the page as it is.
 */
export function askWorkersAi(
  ai: AiBinding,
): (messages: readonly ChatMessage[]) => Promise<string> {
  return async (messages) => {
    const answer = await ai.run(TRANSLATION_MODEL, {
      messages,
      temperature: 0,
      max_tokens: 4096,
      reasoning_effort: 'low',
    })
    const result = answerSchema.safeParse(answer)
    if (!result.success)
      throw new Error('Workers AI answered in an unknown shape')
    return result.data.choices[0].message.content
  }
}
