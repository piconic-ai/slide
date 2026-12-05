/** @jsxImportSource hono/jsx */
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../auth/owner-middleware'
import { deckIdSchema } from '../decks/deck-id'
import { langOf } from '../site/lang'
import { privatePage } from '../site/private-page-routes'
import { messages } from '../site/i18n'
import { readAuthorshipClaim, submitAuthorshipClaim } from './authorship-store'

const words = messages({
  ja: {
    title: 'この資料の作者として異議を申し立てる',
    login: 'ログインして申し立てる',
    prompt:
      'ご自身が作者である資料について、登録を確認するよう運営に申し立てられます。',
    submit: '異議を申し立てる',
    pending:
      '申し立てを受け付けました。次の確認コードを配布元の資料の説明文か資料のページに載せてください。',
    rejected: '運営が申し立てを確認し、退けました。',
  },
  en: {
    title: 'Dispute authorship of this document',
    login: 'Sign in to dispute ownership',
    prompt:
      'If you are the author, ask the operator to review the registration of this document.',
    submit: 'Submit dispute',
    pending:
      'Your dispute was received. Place this verification code in the original document description or on its page.',
    rejected: 'The operator reviewed and rejected this dispute.',
  },
})
export const authorshipForms = new Hono<{ Bindings: Env }>()
const path = '/authorship/:deck'
authorshipForms.post(path, csrf())
authorshipForms.on(['GET', 'POST'], path, async (c) => {
  const deck = deckIdSchema.safeParse(c.req.param('deck'))
  if (!deck.success) return c.notFound()
  const t = words[langOf(c)]
  const owner = await currentOwner(c)
  if (!owner)
    return privatePage(
      c,
      t.title,
      <>
        <h1>{t.title}</h1>
        <a
          class="button-primary"
          href={'/login?to=' + encodeURIComponent(c.req.path)}
        >
          {t.login}
        </a>
      </>,
      401,
      'narrow',
    )
  const claim =
    c.req.method === 'POST'
      ? await submitAuthorshipClaim(
          c.env.DB,
          deck.data,
          owner.userId,
          Math.floor(Date.now() / 1000),
        )
      : await readAuthorshipClaim(c.env.DB, deck.data, owner.userId)
  if (!claim) return c.notFound()
  if (c.req.method === 'POST') return c.redirect(c.req.path, 303)
  return privatePage(
    c,
    t.title,
    <>
      <h1>{t.title}</h1>
      {claim.status === 'rejected' ? (
        <p>{t.rejected}</p>
      ) : claim.code ? (
        <>
          <p>{t.pending}</p>
          <p>
            <code>{claim.code}</code>
          </p>
        </>
      ) : (
        <form method="post" action={c.req.path}>
          <p>{t.prompt}</p>
          <button class="button-primary" type="submit">
            {t.submit}
          </button>
        </form>
      )}
    </>,
    200,
    'narrow',
  )
})
