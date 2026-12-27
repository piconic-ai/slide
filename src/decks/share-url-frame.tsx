/** @jsxImportSource hono/jsx */
import { PageInputGroup } from '@/components/ui/input-group/server'
import { fieldState } from '../site/field'
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { messages, type Lang } from '../site/i18n'
import { editItem } from './edit-item'
import type { OpeningItem } from './edit-items'
import type { SlugNotice } from './slug-name'

const text = messages({
  ja: {
    urlName: 'URL',
    end: 'URL の末尾',
    change: '変更する',
    renamableNote:
      '末尾だけ変えられます。公開する前だけ、英小文字、数字、ハイフンで、64 文字まで。',
    notices: {
      renamed: 'URL の末尾を変えました。',
      invalid:
        'その名前は使えません。英小文字、数字、ハイフンで、64 文字までにしてください。先頭と末尾は、英小文字か数字にします。',
      reserved: 'その名前は、サービスが使っているので選べません。',
      taken: '同じ名前のスライドが、もうあります。',
      published: '公開したスライドの URL は変えられません。',
    } satisfies Record<SlugNotice, string>,
  },
  en: {
    urlName: 'URL',
    end: 'End of the URL',
    change: 'Change',
    renamableNote:
      'Only the end can be changed, and only before you publish. Lowercase letters, digits and hyphens, up to 64 characters.',
    notices: {
      renamed: 'The end of the URL was changed.',
      invalid:
        'That name cannot be used. Use lowercase letters, digits and hyphens, up to 64 characters, starting and ending with a letter or a digit.',
      reserved: 'That name is used by the service and cannot be chosen.',
      taken: 'You already have slides of that name.',
      published: 'The URL of published slides cannot be changed.',
    },
  },
})

/** The name a slide's URL may end in, as the input's own check. */
const SLUG_PATTERN = '[a-z0-9]([a-z0-9\\-]{0,62}[a-z0-9])?'

/**
 * What the share URL says before the slide's own name: `host/@handle/`.
 * Null when there is no share URL, or it does not end in the name.
 */
export function urlPrefixOf(shareUrl: string | null, slug: string) {
  if (!shareUrl) return null
  const url = new URL(shareUrl)
  return url.pathname.endsWith(`/${slug}`)
    ? `${url.host}${url.pathname.slice(0, -slug.length)}`
    : null
}

export type UrlName = Readonly<{
  /** Whether the URL name may still be changed: never published. */
  renamable: boolean
  /** What the last change of the name came to, if this page follows one. */
  notice: SlugNotice | null
}>

/** A change that was refused is told by its field, which is open again. */
const refusedByField = ({ renamable, notice }: UrlName) =>
  renamable && notice !== null && notice !== 'renamed'

const slugNotice = (notice: SlugNotice, lang: Lang) => (
  <Notice
    tone={notice === 'renamed' ? 'success' : 'danger'}
    role={notice === 'renamed' ? 'status' : 'alert'}
  >
    {text[lang].notices[notice]}
  </Notice>
)

/** What the last change of the name came to, where no field is left to say it. */
export const urlNameNotice = (view: UrlName, lang: Lang) =>
  view.notice && !refusedByField(view) ? slugNotice(view.notice, lang) : ''

/**
 * The end of the URL, before the slides are public: a line with its name, which
 * opens into the field. After they were published there is no line at all (the
 * viewer's share menu copies the URL; the end cannot be changed any more). It
 * shows neither the whole URL nor a copy button: before publication readers
 * cannot open it.
 */
export const shareUrlFrame = (
  view: Readonly<{
    slug: string
    /** Missing while no content origin is set, or before a handle exists. */
    shareUrl: string | null
  }> &
    UrlName,
  open: OpeningItem | null,
  lang: Lang,
) => {
  const t = text[lang]
  if (!view.renamable) return ''
  const refused = refusedByField(view)
  return editItem(
    {
      id: 'url',
      name: t.urlName,
      value: `…/${view.slug}`,
      open: refused || open === 'url',
    },
    <>
      {refused && view.notice ? slugNotice(view.notice, lang) : null}
      <form
        method="post"
        action={routeOf('POST /my/slides/:deck/slug', {
          params: { deck: view.slug },
        })}
        data-url-name-form
      >
        <PageInputGroup prefix={urlPrefixOf(view.shareUrl, view.slug) ?? ''}>
          <PageInput
            {...fieldState('url-name', { note: true })}
            name="slug"
            aria-label={t.end}
            required
            maxlength={64}
            pattern={SLUG_PATTERN}
            autocapitalize="none"
            autocomplete="off"
            spellcheck={false}
            value={view.slug}
          />
        </PageInputGroup>
        <p class="field-note" id="url-name-note">
          {t.renamableNote}
        </p>
        <PageButton>{t.change}</PageButton>
      </form>
    </>,
  )
}
