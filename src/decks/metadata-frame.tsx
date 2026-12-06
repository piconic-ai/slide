/** @jsxImportSource hono/jsx */
import { messages, type Lang } from '../site/i18n'
import {
  DESCRIPTION_MAX,
  TITLE_MAX,
  type MetadataNotice,
} from './metadata-form'

const text = messages({
  ja: {
    edit: '題名・説明を変える',
    title: 'スライドの題名',
    description: 'スライドの説明',
    titleNote: `${TITLE_MAX} 文字まで。`,
    descriptionNote: `${DESCRIPTION_MAX} 文字まで。共有したときのカードと、ビューアーの横に出ます。`,
    noDescription: '説明はまだありません。',
    keptNote:
      '変えた項目は、新しい版を足してもそのまま残ります。変えていない項目は、新しい版の HTML に従います。',
    save: '保存する',
    registeredTitle:
      '題名が資料の URL のままです。読者と共有先に出る題名を付けてください。',
    notices: {
      saved: '題名と説明を保存しました。',
      unchanged: '変わったところがないので、保存しませんでした。',
      invalid: `題名は 1〜${TITLE_MAX} 文字、説明は ${DESCRIPTION_MAX} 文字までにしてください。`,
    } satisfies Record<MetadataNotice, string>,
  },
  en: {
    edit: 'Change the title and description',
    title: 'Slide title',
    description: 'Slide description',
    titleNote: `Up to ${TITLE_MAX} characters.`,
    descriptionNote: `Up to ${DESCRIPTION_MAX} characters. Shown on shared link cards and beside the viewer.`,
    noDescription: 'No description yet.',
    keptNote:
      'A field you change stays when you add a new version. A field you leave follows the HTML of the new version.',
    save: 'Save',
    registeredTitle:
      'The title is still the address of the document. Give it the title readers and shared links should show.',
    notices: {
      saved: 'The title and description were saved.',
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
}>

/**
 * Under the slide's title: its description as readers get it, and a link
 * ("題名・説明を変える") that opens one form for both fields. It is a details
 * element, so it works with no script. It opens by itself after a refused
 * save, and while an external slide is still titled with its address.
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
    <div class="deck-meta" data-deck-meta>
      {notice && (
        <p
          class={
            notice === 'invalid'
              ? 'notice-danger'
              : notice === 'saved'
                ? 'notice-success'
                : 'notice-warning'
          }
          role={notice === 'invalid' ? 'alert' : 'status'}
        >
          {t.notices[notice]}
        </p>
      )}
      {registeredTitle && notice !== 'invalid' && (
        <p class="notice-warning" role="status">
          {t.registeredTitle}
        </p>
      )}
      <p
        class={
          description
            ? 'deck-description preserve-lines'
            : 'deck-description deck-description-empty'
        }
      >
        {description || t.noDescription}
      </p>
      <details
        class="url-change deck-meta-edit"
        open={notice === 'invalid' || registeredTitle}
      >
        <summary>{t.edit}</summary>
        <div class="panel">
          <form
            method="post"
            action={`/my/slides/${view.slug}/metadata`}
            data-metadata-form
          >
            <input type="hidden" name="title_before" value={view.name} />
            <input
              type="hidden"
              name="description_before"
              value={description}
            />
            <div class="field">
              <label for="deck-title">{t.title}</label>
              <input
                id="deck-title"
                name="title"
                required
                maxlength={TITLE_MAX}
                aria-describedby="deck-title-note"
                value={view.name}
              />
              <p class="field-note" id="deck-title-note">
                {t.titleNote}
              </p>
            </div>
            <div class="field">
              <label for="deck-description">{t.description}</label>
              <textarea
                id="deck-description"
                name="description"
                rows={4}
                maxlength={DESCRIPTION_MAX}
                aria-describedby="deck-description-note"
              >
                {description}
              </textarea>
              <p class="field-note" id="deck-description-note">
                {t.descriptionNote}
              </p>
            </div>
            {view.hosted && <p class="field-note">{t.keptNote}</p>}
            <button class="button-primary">{t.save}</button>
          </form>
        </div>
      </details>
    </div>
  )
}
