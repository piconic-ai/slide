import { registeredTitleOf } from '../external-slides/registration'

export const TITLE_MAX = 200
export const DESCRIPTION_MAX = 300

/** What the last save of the title and description came to. */
export const METADATA_NOTICES = [
  'saved',
  'reverted',
  'unchanged',
  'invalid',
] as const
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
 * Lengths are checked on the changed fields only. One field that cannot be saved
 * does not take the other with it.
 */
export const METADATA_FIELDS = ['title', 'description'] as const
export type MetadataField = (typeof METADATA_FIELDS)[number]

const fieldOf = (value: unknown) =>
  (METADATA_FIELDS as readonly unknown[]).includes(value)
    ? (value as MetadataField)
    : null

export function parseMetadataForm(body: Readonly<Record<string, unknown>>):
  | { kind: 'changes'; changes: MetadataChanges }
  | { kind: 'revert'; field: MetadataField }
  | { kind: 'unchanged' }
  /** `field` is the one to put right; the other is saved if it was changed. */
  | { kind: 'invalid'; field: MetadataField; changes: MetadataChanges } {
  // "Back to the source's value" drops the author's value of one field.
  if (body.revert !== undefined) {
    const field = fieldOf(body.revert)
    return field
      ? { kind: 'revert', field }
      : { kind: 'invalid', field: 'title', changes: {} }
  }
  const title = textOf(body.title)
  const description = textOf(body.description)
  // 長さは変えた項目だけで見る。登録時の題名は URL から作るので 200 文字を
  // 超えることがあり、そのままにした題名が説明の保存を妨げないようにする。
  const isNewTitle = title !== textOf(body.title_before)
  const isNewDescription = description !== textOf(body.description_before)
  const refused: Record<MetadataField, boolean> = {
    title: !title || (isNewTitle && lengthOf(title) > TITLE_MAX),
    description:
      description === null ||
      (isNewDescription && lengthOf(description) > DESCRIPTION_MAX),
  }
  const changes: MetadataChanges = {
    ...(title && isNewTitle && !refused.title && { title }),
    ...(description !== null &&
      isNewDescription &&
      !refused.description && { description }),
  }
  const field = METADATA_FIELDS.find((name) => refused[name])
  if (field) return { kind: 'invalid', field, changes }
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
    manual_description: string | null
    original_title: string | null
    original_description: string | null
    source: string | null
  }> | null,
  name: string,
  notice: MetadataNotice | null,
) {
  const manualDescription = row?.manual_description ?? null
  return {
    description: manualDescription ?? row?.original_description ?? '',
    notice,
    registeredTitle:
      row?.manual_title == null && isRegisteredTitle(name, row?.source ?? null),
    /** What the source says, shown beside the fields; null when it says nothing. */
    original: {
      title: row?.original_title ?? null,
      description: row?.original_description ?? null,
    },
    /** Which fields hold the author's value rather than the source's. */
    manual: {
      title: row?.manual_title != null,
      description: manualDescription !== null,
    },
  }
}
