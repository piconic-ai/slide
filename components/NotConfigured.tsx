function MissingName(props: { name: string; first: boolean }) {
  return (
    <>
      {props.first ? '' : '、'}
      <code>{props.name}</code>
    </>
  )
}

export function NotConfigured(props: {
  missing: readonly string[]
  doc: string
}) {
  return (
    <p className="not-configured" role="status">
      未設定:{' '}
      {props.missing.map((name, index) => (
        <MissingName key={index} name={name} first={index === 0} />
      ))}{' '}
      が設定されていません。設定の手順は <code>{props.doc}</code>{' '}
      を見てください。
    </p>
  )
}
