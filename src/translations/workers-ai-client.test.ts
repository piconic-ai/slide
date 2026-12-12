// The stand-in answers in the shape Workers AI answered with in the trial (docs/dev/f50-auto-translation.md). Passing here does not show that Workers AI itself works.
import { expect, test, vi } from 'vitest'
import { TRANSLATION_MODEL, type ChatMessage } from './prompt'
import { askWorkersAi } from './workers-ai-client'

const messages = [
  { role: 'user', content: 'こんにちは' },
] as const satisfies readonly ChatMessage[]
const content = '{"source":"ja","texts":["Hello"]}'
const trialAnswer = {
  id: 'chatcmpl-0ef69f05-51ca-47ba-87ca-a1f0f199d2dc',
  object: 'chat.completion',
  created: 1797062765,
  model: '@cf/openai/gpt-oss-120b',
  choices: [
    {
      index: 0,
      message: {
        role: 'assistant',
        content,
        refusal: null,
        annotations: null,
        audio: null,
        function_call: null,
        reasoning:
          'We need translate from Japanese to English. Two items. Provide source ja.',
        reasoning_content:
          'We need translate from Japanese to English. Two items. Provide source ja.',
      },
      logprobs: null,
      finish_reason: 'stop',
      stop_reason: null,
      token_ids: null,
      routed_experts: null,
    },
  ],
  service_tier: null,
  usage: {
    prompt_tokens: 523,
    completion_tokens: 51,
    total_tokens: 574,
    prompt_tokens_details: { cached_tokens: 0 },
    neurons: 20.118085861206055,
  },
  prompt_logprobs: null,
  prompt_token_ids: null,
  prompt_text: null,
  kv_transfer_params: null,
  ec_transfer_params: null,
  metrics: null,
}

test("Given a binding that answers as Workers AI did in the trial, When asked, Then the model's text comes back", async () => {
  const run = vi.fn().mockResolvedValue(trialAnswer)
  await expect(askWorkersAi({ run })(messages)).resolves.toBe(content)
})

test('Given messages, When asked, Then the binding is called once with the model and the messages', async () => {
  const run = vi.fn().mockResolvedValue(trialAnswer)
  await askWorkersAi({ run })(messages)
  expect(run).toHaveBeenCalledTimes(1)
  expect(run).toHaveBeenCalledWith(TRANSLATION_MODEL, {
    messages,
    temperature: 0,
    max_tokens: 4096,
    reasoning_effort: 'low',
  })
})

test('F50-AC18: Given a binding that rejects, When asked, Then the asking rejects', async () => {
  const failure = new Error('Binding failed')
  const run = vi.fn().mockRejectedValue(failure)
  await expect(askWorkersAi({ run })(messages)).rejects.toBe(failure)
})

test.each([
  {},
  null,
  { choices: [{ message: { content: '', reasoning: 'private answer' } }] },
])(
  'F50-AC18: Given an answer in another shape, When asked, Then the asking rejects and its message holds neither the sentences nor the answer',
  async (answer) => {
    const run = vi.fn().mockResolvedValue(answer)
    await expect(askWorkersAi({ run })(messages)).rejects.toThrow(
      new Error('Workers AI answered in an unknown shape'),
    )
  },
)
