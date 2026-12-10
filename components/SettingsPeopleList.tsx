export function SettingsPeopleList(props: {
  rows: readonly Readonly<{ handle: string; releaseName: string }>[]
  action: '/mutes' | '/blocks'
  releaseLabel: string
}) {
  return (
    <ul className="settings-rows" role="list">
      {props.rows.map((row) => (
        <li key={row.handle}>
          <form method="post" action={`${props.action}/${row.handle}/release`}>
            <a href={`/@${row.handle}`}>@{row.handle}</a>
            <button
              className="button-secondary"
              type="submit"
              aria-label={row.releaseName}
            >
              {props.releaseLabel}
            </button>
          </form>
        </li>
      ))}
    </ul>
  )
}
