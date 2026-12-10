import {
  OPERATOR_PAGES,
  type OperatorPagePath,
} from '../src/operator/operator-nav'

export function OperatorNav(props: { current: OperatorPagePath }) {
  return (
    <nav className="operator-nav" aria-label="運営の画面">
      <ul>
        {OPERATOR_PAGES.map((page) => (
          <li key={page.path}>
            <a
              href={page.path}
              aria-current={page.path === props.current ? 'page' : undefined}
            >
              {page.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
