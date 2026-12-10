import type { Lang } from '../src/site/i18n'

export function FooterLanguageChoice(props: {
  lang: Lang
  name: string
  current: boolean
  href: string
  first: boolean
}) {
  return (
    <>
      {!props.first && ' / '}
      {props.current ? (
        <strong lang={props.lang} aria-current="true">
          {props.name}
        </strong>
      ) : (
        <a href={props.href} lang={props.lang} hreflang={props.lang}>
          {props.name}
        </a>
      )}
    </>
  )
}
