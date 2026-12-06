import { registeredTitleOf } from '../external-slides/registration'

export const TITLE_MAX = 200
export const DESCRIPTION_MAX = 300

/** What the last save of the title and description came to. */
export const METADATA_NOTICES = ['saved', 'unchanged', 'invalid'] as const
export type MetadataNotice = (typeof METADATA_NOTICES)[number]

export const parseMetadataNotice = (value: unknown): MetadataNotice | null =>
  typeof value === 'string' &&
  (METADATA_NOTICES as readonly string[]).includes(value)
    ? (value as MetadataNotice)
    : null

/** The fields the author changed; a field left as shown stays unsaved. */
export type MetadataChanges = Readonly<{
  title?: string
  description?: string
}>

const textOf = (value: unknown) =>
  typeof value === 'string' ? value.trim() : null

const lengthOf = (value: string) => [...value].length

/**
 * Reads the one form that holds both fields. Each field is compared with the
 * value the page showed (`*_before`), so saving after editing only the title
 * does not pin the description the HTML gave, and the other way around.
 * Lengths are checked on the changed fields only.
 */
export function parseMetadataForm(
  body: Readonly<Record<string, unknown>>,
):
  | { kind: 'changes'; changes: MetadataChanges }
  | { kind: 'unchanged' }
  | { kind: 'invalid' } {
  const title = textOf(body.title)
  const description = textOf(body.description)
  if (title === null || description === null || !title)
    return { kind: 'invalid' }
  const changes: { title?: string; description?: string } = {}
  if (title !== textOf(body.title_before)) changes.title = title
  if (description !== textOf(body.description_before))
    changes.description = description
  // 長さは変えた項目だけで見る。登録時の題名は URL から作るので 200 文字を
  // 超えることがあり、そのままにした題名が説明の保存を妨げないようにする。
  if (changes.title !== undefined && lengthOf(changes.title) > TITLE_MAX)
    return { kind: 'invalid' }
  if (
    changes.description !== undefined &&
    lengthOf(changes.description) > DESCRIPTION_MAX
  )
    return { kind: 'invalid' }
  return Object.keys(changes).length > 0
    ? { kind: 'changes', changes }
    : { kind: 'unchanged' }
}

/**
 * Whether an external slide still carries the title registration gave it,
 * the address without its scheme, which readers should not see as a title.
 */
export function isRegisteredTitle(title: string, source: string | null) {
  if (source === null || !URL.canParse(source)) return false
  return title === registeredTitleOf(new URL(source))
}

/** What the editing page shows of the saved metadata. */
export function metadataViewOf(
  row: Readonly<{
    manual_title: string | null
    description: string | null
    source: string | null
  }> | null,
  name: string,
  notice: MetadataNotice | null,
) {
  return {
    description: row?.description ?? '',
    notice,
    registeredTitle:
      row?.manual_title == null && isRegisteredTitle(name, row?.source ?? null),
  }
}
