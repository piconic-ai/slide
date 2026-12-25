import { PageButton } from './ui/button/server'
export function SettingsPeopleList(props: {
  rows: readonly Readonly<{
    handle: string
    releaseName: string
    releaseAction: string
  }>[]
  releaseLabel: string
}) {
  return (
    <ul className="settings-rows" role="list">
      {props.rows.map((row) => (
        <li key={row.handle}>
          <form method="post" action={row.releaseAction}>
            <a href={`/@${row.handle}`}>@{row.handle}</a>
            <PageButton
              variant="outline"
              type="submit"
              aria-label={row.releaseName}
            >
              {props.releaseLabel}
            </PageButton>
          </form>
        </li>
      ))}
    </ul>
  )
}
