/** @jsxImportSource hono/jsx */
import { SlideColourChoice } from '@/components/SlideColourChoice'
import { SlideColoursValue } from '@/components/SlideColoursValue'
import { routeOf } from '@/zero/shared'
import { messages, type Lang } from '../site/i18n'
import { editItem } from './edit-item'
import type { OpeningItem } from './edit-items'
import { SLIDE_COLOURS, type SlideColours } from './slide-colours'
import { slideColourNames } from './slide-colour-names'

const text = messages({
  ja: {
    heading: '色',
    save: '保存する',
    failed: '色を保存できませんでした。もう一度選んでください。',
  },
  en: {
    heading: 'Colors',
    save: 'Save',
    failed: 'The colors were not saved. Choose them again.',
  },
})

export type ColoursView = Readonly<{
  slug: string
  /** What the slide has now, whether its author chose it or not. */
  colours: SlideColours
  title: string
  coverUrl: string | null
}>

/** The line of a slide's page where its author chooses its colours (F52-AC16). */
export const coloursFrame = (
  view: ColoursView,
  open: OpeningItem | null,
  lang: Lang,
) => {
  const t = text[lang]
  const names = slideColourNames[lang]
  return editItem(
    {
      id: 'colours',
      name: t.heading,
      value: <SlideColoursValue chosen={view.colours} names={names} />,
      open: open === 'colours',
    },
    <SlideColourChoice
      __instanceId="SlideColourChoice_deck"
      action={routeOf('POST /my/slides/:deck/colours', {
        params: { deck: view.slug },
      })}
      legend={t.heading}
      choices={SLIDE_COLOURS.map((colours) => ({
        colours,
        name: names[colours],
      }))}
      chosen={view.colours}
      title={view.title}
      coverUrl={view.coverUrl}
      save={t.save}
      failed={t.failed}
    />,
  )
}
