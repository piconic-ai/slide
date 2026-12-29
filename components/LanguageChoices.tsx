import type { Lang } from '../src/site/i18n'
import { langChoices, langChoiceText } from '../src/site/lang-choices'

/** Every language of the service by the name its own readers have for it (F03-AC251). */
export function LanguageChoices(props: {
  lang: Lang
  url: URL
  className: string
}) {
  const t = langChoiceText[props.lang]
  return (
    <ul className={props.className} aria-label={t.choices}>
      {langChoices(props.lang, props.url).map((choice) => (
        <li key={choice.lang}>
          {choice.current ? (
            <span lang={choice.lang} aria-current="true">
              {choice.name}
            </span>
          ) : (
            <a href={choice.href} lang={choice.lang} hreflang={choice.lang}>
              {choice.name}
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}
