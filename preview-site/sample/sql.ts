/** In characters. D1 takes a statement of 100,000 bytes, and one may be three of them. */
const LONGEST = 30_000

/** A value as SQL writes it. */
export function literal(value: unknown): string {
  if (value === null) return 'NULL'
  if (typeof value === 'number' || typeof value === 'bigint')
    return String(value)
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`
  throw new Error(`The sample holds a value of a kind it cannot write`)
}

/** Statements that insert the rows of a table, as few as their length allows. */
export function rowsSql(
  table: string,
  rows: readonly Readonly<Record<string, unknown>>[],
): string[] {
  const [first] = rows
  if (!first) return []
  const names = Object.keys(first)
  const head = `INSERT INTO "${table}" (${names.map((name) => `"${name}"`).join(',')}) VALUES `
  const statements: string[] = []
  let current = ''
  for (const row of rows) {
    const values = `(${names.map((name) => literal(row[name])).join(',')})`
    if (current && head.length + current.length + values.length > LONGEST) {
      statements.push(head + current)
      current = ''
    }
    current += (current && ',') + values
  }
  return [...statements, head + current]
}

/**
 * All statements in an order that lets them run: tables, rows, indexes, and the triggers
 * last, which have done their work on the rows already.
 */
export function runningOrder(
  objects: readonly Readonly<{ type: string; sql: string }>[],
  rows: readonly string[],
): string[] {
  const of = (type: string) =>
    objects.filter((object) => object.type === type).map(({ sql }) => sql)
  return [...of('table'), ...rows, ...of('index'), ...of('trigger')]
}
