import { expect, test } from 'vitest'
import { loginPromptText } from './login-prompt-text'

// The prompt for readers who are not signed in must say what a note gives
// them, not only that they must sign in (F48-AC123).
test('Given the sticky prompt in Japanese, When read, Then the title names the action and the body names what the reader gets', () => {
  const { title, body } = loginPromptText.ja.sticky
  expect(title).toBe('付箋でメモを残すには、ログインしてください')
  expect(body).toContain('自分だけのメモ')
  expect(body).toContain('読み返せて')
  expect(body).toContain('どのスライドのどのページ')
})

test('Given the sticky prompt in English, When read, Then the title names the action and the body names what the reader gets', () => {
  const { title, body } = loginPromptText.en.sticky
  expect(title).toBe('Sign in to leave a note')
  expect(body).toContain('private notes')
  expect(body).toContain('Revisit them anytime')
  expect(body).toContain('which slide and page')
})

test.each(['ja', 'en'] as const)(
  'Given the %s prompts, When listed, Then no sticky copy mentions only account storage',
  (lang) => {
    expect(loginPromptText[lang].sticky.body).not.toMatch(
      /あなたのアカウントに保存|saved in your account/,
    )
  },
)
