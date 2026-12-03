/** @jsxImportSource hono/jsx */
import { LoginPrompt } from '@/components/LoginPrompt'
import type { Lang } from './i18n'
import { loginPromptText, type LoginPromptKind } from './login-prompt-text'
/** Each kind shares a native dialog across all of its links in the current page. */
export function loginPrompt(kind: LoginPromptKind, to: string, lang: Lang) {
  const t = loginPromptText[lang]
  return (
    <LoginPrompt
      __instanceId={'LoginPrompt_' + kind}
      kind={kind}
      to={to}
      title={t[kind].title}
      body={t[kind].body}
      signIn={t.continue}
      closeLabel={t.close}
    />
  )
}
