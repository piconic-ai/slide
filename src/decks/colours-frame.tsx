/** @jsxImportSource hono/jsx */
import { SlideColourChoice } from '@/components/SlideColourChoice'
import { routeOf } from '@/zero/shared'
import { messages, type Lang } from '../site/i18n'
import { SLIDE_COLOURS, type SlideColours } from './slide-colours'
import { slideColourNames } from './slide-colour-names'

const text = messages({
  ja: {
    heading: 'スライドの色',
    save: '保存する',
    failed: '色を保存できませんでした。もう一度選んでください。',
  },
  en: {
    heading: 'Slide colors',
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

/** The part of a slide's page where its author chooses its colours (F52-AC12). */
export const coloursFrame = (view: ColoursView, lang: Lang) => {
  const t = text[lang]
  const names = slideColourNames[lang]
  return (
    <section class="panel" data-deck-frame="colours" id="colours">
      <h2>{t.heading}</h2>
      <SlideColourChoice
        __instanceId="SlideColourChoice_deck"
        action={routeOf('POST /my/slides/:deck/colours', {
          params: { deck: view.slug },
        })}
        legend={t.heading}
        pairs={SLIDE_COLOURS.map((colours) => ({
          colours,
          name: names[colours],
        }))}
        chosen={view.colours}
        title={view.title}
        coverUrl={view.coverUrl}
        save={t.save}
        failed={t.failed}
      />
    </section>
  )
}
