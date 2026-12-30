import { messages } from '../site/i18n'
import type { SlideColours } from './slide-colours'

/** What the colours are called, after sweets and drinks (DESIGN.md, "色"). */
export const slideColourNames = messages({
  ja: {
    'lemon-soda': 'レモンソーダ',
    'sakura-mochi': 'さくらもち',
    mikan: 'みかん',
    'cream-soda': 'クリームソーダ',
    grape: 'ぶどう',
    'strawberry-milk': 'いちごミルク',
    'choco-mint': 'チョコミント',
    ramune: 'ラムネ',
    'black-sesame': 'くろごま',
    hojicha: 'ほうじ茶',
    matcha: '抹茶',
    blueberry: 'ブルーベリー',
  } satisfies Record<SlideColours, string>,
  en: {
    'lemon-soda': 'Lemon soda',
    'sakura-mochi': 'Sakura mochi',
    mikan: 'Mikan',
    'cream-soda': 'Cream soda',
    grape: 'Grape',
    'strawberry-milk': 'Strawberry milk',
    'choco-mint': 'Choco mint',
    ramune: 'Ramune',
    'black-sesame': 'Black sesame',
    hojicha: 'Hojicha',
    matcha: 'Matcha',
    blueberry: 'Blueberry',
  },
})
