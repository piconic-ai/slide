/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { DeckTextValue } from '@/components/DeckTextValue'
import { Notice } from '@/components/Notice'
import { PageButton } from '@/components/ui/button/server'
import { PageInput } from '@/components/ui/input/server'
import { PageTextarea } from '@/components/ui/textarea/server'
import { fieldState } from '../site/field'
import { editItem } from './edit-item'
import type { OpeningItem } from './edit-items'
import { messages, type Lang } from '../site/i18n'
import {
  DESCRIPTION_MAX,
  TITLE_MAX,
  type MetadataField,
  type MetadataNotice,
} from './metadata-form'

const text = messages({
  ja: {
    names: { title: '題名', description: '説明' },
    notes: {
      title: `${TITLE_MAX} 文字まで。`,
      description: `${DESCRIPTION_MAX} 文字まで。スライドのページと、共有したときのカードに出ます。`,
    },
    keptNote: '保存すると、新しい版を足しても変わりません。',
    none: 'まだありません',
    unsaved: '保存していません',
    saveFirst: 'まだ保存していません。先に、保存するか、やめてください。',
    save: '保存する',
    cancel: 'やめる',
    original: '資料に書かれているもの：',
    noOriginal: '資料には書かれていません。',
    revert: '資料の値に戻す',
    registeredTitle:
      '題名が資料の URL のままです。読者と共有先に出る題名を付けてください。',
    notices: {
      saved: '保存しました。',
      reverted: '資料の値に戻しました。',
      unchanged: '変わったところがないので、保存しませんでした。',
    },
    invalid: {
      title: `題名は 1〜${TITLE_MAX} 文字にしてください。`,
      description: `説明は ${DESCRIPTION_MAX} 文字までにしてください。`,
    },
  },
  en: {
    names: { title: 'Title', description: 'Description' },
    notes: {
      title: `Up to ${TITLE_MAX} characters.`,
      description: `Up to ${DESCRIPTION_MAX} characters. Shown on the page of the slides and on shared link cards.`,
    },
    keptNote: 'Once saved, it stays when you add a new version.',
    none: 'Not written yet',
    unsaved: 'Not saved',
    saveFirst: 'Not saved yet. Save it or cancel it first.',
    save: 'Save',
    cancel: 'Cancel',
    original: 'The document says: ',
    noOriginal: 'The document does not say.',
    revert: 'Use the document’s value',
    registeredTitle:
      'The title is still the address of the document. Give it the title readers and shared links should show.',
    notices: {
      saved: 'Saved.',
      reverted: 'The document’s value is back.',
      unchanged: 'Nothing changed, so nothing was saved.',
    },
    invalid: {
      title: `Use a title of 1 to ${TITLE_MAX} characters.`,
      description: `Use a description of up to ${DESCRIPTION_MAX} characters.`,
    },
  },
})

export type MetadataView = Readonly<{
  description: string
  /** What the last save came to, if this page follows one. */
  notice: MetadataNotice | null
  /** Whether an external slide still has the address as its title. */
  registeredTitle: boolean
  /** What the HTML or the external page says. */
  original: Readonly<Record<MetadataField, string | null>>
  /** Which fields hold the author's value. */
  manual: Readonly<Record<MetadataField, boolean>>
}>

/**
 * What the last save came to, and a title that nobody has given yet. What was
 * refused is told in its line, which is open again.
 */
export const metadataNotices = (view: MetadataView, lang: Lang) => {
  const t = text[lang]
  const { notice } = view
  return (
    <>
      {notice && notice !== 'invalid' && (
        <Notice
          tone={notice === 'unchanged' ? 'warning' : 'success'}
          role="status"
        >
          {t.notices[notice]}
        </Notice>
      )}
      {view.registeredTitle && notice !== 'invalid' && (
        <Notice tone="warning" role="status">
          {t.registeredTitle}
        </Notice>
      )}
    </>
  )
}

const WORDS_FORM = 'deck-words'
const REVERT_FORM = 'deck-revert'

type Words = Readonly<{
  slug: string
  name: string
  hosted: boolean
  metadata: MetadataView
}>

const savedWords = ({ name, metadata }: Words) => ({
  title: name,
  description: metadata.description,
})

/**
 * The forms of the title and the description, whose fields are in lines of their
 * own. One form sends both, as they were and as they are to be: whichever line
 * is saved, nothing that was typed in the other is lost, and only what differs is
 * kept as the author's own.
 */
export const metadataForms = (view: Words) => {
  const saved = savedWords(view)
  const action = routeOf('POST /my/slides/:deck/metadata', {
    params: { deck: view.slug },
  })
  return (
    <>
      <form
        id={WORDS_FORM}
        method="post"
        action={action}
        hidden
        data-metadata-form
      >
        <input type="hidden" name="title_before" value={saved.title} />
        <input
          type="hidden"
          name="description_before"
          value={saved.description}
        />
      </form>
      <form id={REVERT_FORM} method="post" action={action} hidden />
    </>
  )
}

/**
 * What the source says under a field, and, once the author saved their own
 * value, the button that drops it. The button belongs to a form of its own,
 * so pressing Enter in a field still saves.
 */
const sourceNote = (
  view: MetadataView,
  field: MetadataField,
  t: (typeof text)[Lang],
) => (
  <p class="field-note deck-meta-source" data-source={field}>
    {view.original[field] === null
      ? t.noOriginal
      : t.original + view.original[field]}
    {view.manual[field] && (
      <PageButton
        variant="outline"
        form={REVERT_FORM}
        name="revert"
        value={field}
        data-replaces={'deck-' + field}
      >
        {t.revert}
      </PageButton>
    )}
  </p>
)

/**
 * The slide's title or description, as a line that opens into its field. A
 * title that is still the address of the document is open from the start.
 */
export const metadataItem = (
  field: MetadataField,
  view: Words,
  open: OpeningItem | null,
  lang: Lang,
) => {
  const t = text[lang]
  const { metadata } = view
  const id = 'deck-' + field
  const saved = savedWords(view)[field]
  const refused = metadata.notice === 'invalid' && open === field
  const words = {
    ...fieldState(id, { note: true, error: refused }),
    form: WORDS_FORM,
    name: field,
    'aria-label': t.names[field],
  }
  return editItem(
    {
      id: field,
      name: t.names[field],
      value: (
        <DeckTextValue
          fields={[id]}
          saved={saved}
          none={t.none}
          unsaved={t.unsaved}
        />
      ),
      open:
        open === field ||
        (field === 'title' && open === null && metadata.registeredTitle),
    },
    <>
      {field === 'title' ? (
        <PageInput
          {...words}
          aria-required="true"
          maxlength={TITLE_MAX}
          autocomplete="off"
          value={saved}
        />
      ) : (
        <PageTextarea {...words} rows={3} maxlength={DESCRIPTION_MAX}>
          {saved}
        </PageTextarea>
      )}
      {refused && (
        <Notice tone="danger" role="alert" id={id + '-error'} fieldError>
          {t.invalid[field]}
        </Notice>
      )}
      <p class="field-error" role="alert" hidden data-not-saved>
        {t.saveFirst}
      </p>
      <p class="field-note" id={id + '-note'}>
        {t.notes[field]}
        {view.hosted && t.keptNote}
      </p>
      {sourceNote(metadata, field, t)}
      <div class="edit-item-buttons">
        <PageButton form={WORDS_FORM}>{t.save}</PageButton>
        {/* The script that closes the line shows it. */}
        <PageButton type="button" variant="outline" hidden data-give-up>
          {t.cancel}
        </PageButton>
      </div>
    </>,
  )
}
