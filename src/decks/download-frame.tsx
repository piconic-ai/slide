/** @jsxImportSource hono/jsx */
import { messages, type Lang } from '../site/i18n'
import { DownloadLinks } from '@/components/DownloadLinks'
import type { DownloadLink } from '../site/download-links'
import { FrameHelpMark } from '@/components/FrameHelpMark'
import { editItem } from './edit-item'
import type { OpeningItem } from './edit-items'

const text = messages({
  ja: {
    heading: 'ダウンロード',
    note: 'スライドのデータをダウンロードできます。',
  },
  en: {
    heading: 'Download',
    note: 'You can download the data of your slides.',
  },
})

/**
 * The line on one slide's page for downloading it (02-PAGES 08): the
 * published version, the prepared one, the article and the slide's
 * information. Work E decides which links there are and builds them. With
 * none, the page shows nothing here.
 */
export const downloadFrame = (
  links: readonly DownloadLink[],
  open: OpeningItem | null,
  lang: Lang,
) =>
  links.length === 0
    ? ''
    : editItem(
        {
          id: 'downloads',
          name: text[lang].heading,
          open: open === 'downloads',
        },
        <>
          <div class="edit-item-note">
            <p>{text[lang].note}</p>
            <FrameHelpMark mark="deck-download" lang={lang} />
          </div>
          <DownloadLinks links={links} />
        </>,
      )
