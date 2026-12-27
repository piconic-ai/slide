/** @jsxImportSource hono/jsx */
import { PageField } from '@/components/ui/field/server'
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import type { JSX } from 'hono/jsx/jsx-runtime'
import { messages, type Lang } from '../site/i18n'
import { editItem } from './edit-item'
import type { OpeningItem } from './edit-items'

const text = messages({
  ja: {
    heading: '削除',
    note: '公開中の URL は、すぐに読めなくなります。置いたすべての版のファイルと記録は、24 時間ほど後に消えます。元には戻せません。',
    confirm: (deck: JSX.Element) => (
      <>確認のため、URL の末尾({deck})を入力してください</>
    ),
    delete: 'スライドを削除',
  },
  en: {
    heading: 'Delete',
    note: 'Their public URL stops working at once. The files and records of every version are erased about 24 hours later. This cannot be undone.',
    confirm: (deck: JSX.Element) => (
      <>To confirm, type the end of the URL ({deck})</>
    ),
    delete: 'Delete slides',
  },
})

/**
 * Deleting one of the author's slides. It is laid out top to bottom: what
 * happens, a labelled field to type the end of the URL into, then the button. No
 * field sits in the middle of a sentence. `confirm` is the value the label
 * shows: the URL name, or the share URL after `/@handle/` of an external slide.
 */
export const deletionFrame = (
  { deck, confirm }: Readonly<{ deck: string; confirm: string }>,
  open: OpeningItem | null,
  lang: Lang,
) => {
  const t = text[lang]
  return editItem(
    { id: 'delete', name: t.heading, open: open === 'delete' },
    <>
      <p>{t.note}</p>
      <form
        method="post"
        action={routeOf('POST /my/slides/:deck/delete', { params: { deck } })}
      >
        <PageField
          id="delete-confirm"
          label={t.confirm(<code>{confirm}</code>)}
        >
          <PageInput
            id="delete-confirm"
            name="confirm"
            autocomplete="off"
            required
          />
        </PageField>
        <PageButton variant="destructive" type="submit">
          {t.delete}
        </PageButton>
      </form>
    </>,
  )
}
