/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { DeckTextValue } from '@/components/DeckTextValue'
import { PageButton } from '@/components/ui/button/server'
import { messages, type Lang } from '../site/i18n'
import { editItem } from './edit-item'

const text = messages({
  ja: {
    none: 'まだありません',
    unsaved: '保存していません',
    saveFirst: 'まだ保存していません。先に、保存するか、やめてください。',
    save: '保存する',
    cancel: 'やめる',
  },
  en: {
    none: 'Not written yet',
    unsaved: 'Not saved',
    saveFirst: 'Not saved yet. Save it or cancel it first.',
    save: 'Save',
    cancel: 'Cancel',
  },
})

const linesOf = (words: string) => words.replace(/\r\n?/g, '\n')

/** A field of a refused form says what is saved, so that its line can tell the difference. */
export const besideSaved = (typed: string, stored: string) =>
  linesOf(typed) === linesOf(stored) ? {} : { 'data-saved': linesOf(stored) }

/** What several saved things come to in the one line that names them. */
export const inOneLine = (names: readonly string[], lang: Lang) =>
  names.join(lang === 'ja' ? '、' : ', ')

/** What a line says of the fields with these ids: what is saved, or that it is not. */
export const textItemValue = (
  {
    fields,
    saved,
    none,
  }: Readonly<{ fields: readonly string[]; saved: string; none?: string }>,
  lang: Lang,
) => (
  <DeckTextValue
    fields={fields}
    saved={saved}
    none={none ?? text[lang].none}
    unsaved={text[lang].unsaved}
  />
)

/** The end of a line: its buttons, and what its script shows when they are due. */
export const textItemEnd = (lang: Lang) => {
  const t = text[lang]
  return (
    <>
      <p class="field-error" role="alert" hidden data-not-saved>
        {t.saveFirst}
      </p>
      <div class="edit-item-buttons">
        <PageButton type="submit">{t.save}</PageButton>
        <PageButton type="button" variant="outline" hidden data-give-up>
          {t.cancel}
        </PageButton>
      </div>
    </>
  )
}

/**
 * A line that opens into fields of the form around all of its lines (F28-AC129,
 * F30-AC105): whichever is saved, nothing that was typed in another is lost.
 */
export const textItem = (
  item: Readonly<{
    id: string
    name: string
    /** The ids of its fields. */
    fields: readonly string[]
    /** What is saved, as the line tells it. */
    saved: string
    open: boolean
  }>,
  lang: Lang,
  body: Child,
) =>
  editItem(
    {
      id: item.id,
      name: item.name,
      open: item.open,
      value: textItemValue(item, lang),
    },
    <>
      {body}
      {textItemEnd(lang)}
    </>,
  )
