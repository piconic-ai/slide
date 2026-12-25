import { messages } from './i18n'

/** The words of the top page. */
export const homeText = messages({
  ja: {
    newSlides: 'あたらしいスライド',
    newPeople: 'あたらしい顔ぶれ',
    communities: 'コミュニティ',
    more: 'もっと見る',
    moreFailed: '続きを読み込めませんでした。',
    retry: 'もう一度読み込む',
    followOf: (name: string) => `${name} をフォローする`,
    followBackOf: (name: string) => `${name} をフォローバックする`,
  },
  en: {
    newSlides: 'New slides',
    newPeople: 'New people',
    communities: 'Communities',
    more: 'Show more',
    moreFailed: 'Could not load more.',
    retry: 'Try again',
    followOf: (name: string) => `Follow ${name}`,
    followBackOf: (name: string) => `Follow ${name} back`,
  },
})
