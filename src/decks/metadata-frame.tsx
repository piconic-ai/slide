/** @jsxImportSource hono/jsx */
import { PageField } from '@/components/ui/field/server'
import { fieldState } from '../site/field'
import { PageInput } from '@/components/ui/input/server'
import { PageTextarea } from '@/components/ui/textarea/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { messages, type Lang } from '../site/i18n'
import {
  DESCRIPTION_MAX,
  TITLE_MAX,
  type MetadataField,
  type MetadataNotice,
} from './metadata-form'

const text = messages({
  ja: {
    heading: '題名と説明',
    title: 'スライドの題名',
    description: 'スライドの説明',
    titleNote: `${TITLE_MAX} 文字まで。`,
    descriptionNote: `${DESCRIPTION_MAX} 文字まで。共有したときのカードと、ビューアーの横に出ます。`,
    keptNote:
      '保存した項目は、新しい版を足してもそのまま残ります。保存していない項目は、資料に従います。',
    save: '保存する',
    originalTitle: '資料の題名：',
    originalDescription: '資料の説明：',
    noOriginal: '資料には書かれていません。',
    revert: '資料の値に戻す',
    registeredTitle:
      '題名が資料の URL のままです。読者と共有先に出る題名を付けてください。',
    notices: {
      saved: '題名と説明を保存しました。',
      reverted: '資料の値に戻しました。',
      unchanged: '変わったところがないので、保存しませんでした。',
      invalid: `題名は 1〜${TITLE_MAX} 文字、説明は ${DESCRIPTION_MAX} 文字までにしてください。`,
    } satisfies Record<MetadataNotice, string>,
  },
  en: {
    heading: 'Title and description',
    title: 'Slide title',
    description: 'Slide description',
    titleNote: `Up to ${TITLE_MAX} characters.`,
    descriptionNote: `Up to ${DESCRIPTION_MAX} characters. Shown on shared link cards and beside the viewer.`,
    keptNote:
      'A field you save stays when you add a new version. A field you leave follows the document.',
    save: 'Save',
    originalTitle: 'The document says: ',
    originalDescription: 'The document says: ',
    noOriginal: 'The document does not say.',
    revert: 'Use the document’s value',
    registeredTitle:
      'The title is still the address of the document. Give it the title readers and shared links should show.',
    notices: {
      saved: 'The title and description were saved.',
      reverted: 'The document’s value is back.',
      unchanged: 'Nothing changed, so nothing was saved.',
      invalid: `Use a title of 1 to ${TITLE_MAX} characters and a description of up to ${DESCRIPTION_MAX}.`,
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

const REVERT_FORM = 'deck-meta-revert'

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
    {field === 'title' ? t.originalTitle : t.originalDescription}
    {view.original[field] ?? t.noOriginal}
    {view.manual[field] && (
      <PageButton
        variant="outline"
        form={REVERT_FORM}
        name="revert"
        value={field}
      >
        {t.revert}
      </PageButton>
    )}
  </p>
)

const noticeTone = (notice: MetadataNotice) =>
  (
    {
      saved: 'success',
      reverted: 'success',
      unchanged: 'warning',
      invalid: 'danger',
    } as const
  )[notice]

/**
 * The slide's title and description, always open for editing in one form
 * with one button. It sits right under the page's title, so the author sees
 * and changes what readers get without opening anything first.
 */
export const metadataFrame = (
  view: Readonly<{
    slug: string
    name: string
    hosted: boolean
    metadata: MetadataView
  }>,
  lang: Lang,
) => {
  const t = text[lang]
  const { notice, description, registeredTitle } = view.metadata
  return (
    <section class="panel deck-meta" data-deck-meta>
      <h2>{t.heading}</h2>
      {notice && (
        <Notice
          tone={noticeTone(notice)}
          role={notice === 'invalid' ? 'alert' : 'status'}
        >
          {t.notices[notice]}
        </Notice>
      )}
      {registeredTitle && notice !== 'invalid' && (
        <Notice tone="warning" role="status">
          {t.registeredTitle}
        </Notice>
      )}
      <form
        method="post"
        action={routeOf('POST /my/slides/:deck/metadata', {
          params: { deck: view.slug },
        })}
        data-metadata-form
      >
        <input type="hidden" name="title_before" value={view.name} />
        <input type="hidden" name="description_before" value={description} />
        <PageField id="deck-title" label={t.title}>
          <PageInput
            {...fieldState('deck-title', { note: true })}
            name="title"
            required
            maxlength={TITLE_MAX}
            value={view.name}
          />
          <p class="field-note" id="deck-title-note">
            {t.titleNote}
          </p>
          {sourceNote(view.metadata, 'title', t)}
        </PageField>
        <PageField id="deck-description" label={t.description}>
          <PageTextarea
            {...fieldState('deck-description', { note: true })}
            name="description"
            rows={3}
            maxlength={DESCRIPTION_MAX}
          >
            {description}
          </PageTextarea>
          <p class="field-note" id="deck-description-note">
            {t.descriptionNote}
          </p>
          {sourceNote(view.metadata, 'description', t)}
        </PageField>
        {view.hosted && <p class="field-note">{t.keptNote}</p>}
        <PageButton variant="outline">{t.save}</PageButton>
      </form>
      <form
        id={REVERT_FORM}
        method="post"
        action={routeOf('POST /my/slides/:deck/metadata', {
          params: { deck: view.slug },
        })}
      />
    </section>
  )
}
