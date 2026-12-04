import { DropZone } from '@/components/DropZone'
import type { Lang } from './i18n'
import { homeText } from './home-text'

export const HomeDropFrame = ({ lang }: { lang: Lang }) => (
  <DropZone
    lang={lang}
    placement="home"
    title={homeText[lang].dropTitle}
    note={homeText[lang].dropNote}
  />
)
