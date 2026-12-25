import type { Child } from '../../../types'

/**
 * What is wrong with a field and how to put it right, in red. A `PageField`
 * writes it by itself; a row of fields without names of their own takes this.
 */
export function PageFieldError(props: { id?: string; children?: Child }) {
  return (
    <p className="field-error" id={props.id} role="alert">
      {props.children}
    </p>
  )
}

interface PageFieldProps {
  /** The id of the field inside. */
  id: string
  label: Child
  /** What helps before typing, under the field, with the id `<id>-note`. */
  note?: Child
  /** What is wrong and how to put it right, with the id `<id>-error`. */
  error?: Child
  /** The field, and what else belongs to it. */
  children?: Child
}

/**
 * A field with its name above, and what is wrong with it and its note under
 * it, from the BarefootJS registry and drawn as DESIGN.md says. The field
 * inside takes `fieldState(id, { note, error })` (src/site/field.ts), which
 * ties it to the two.
 */
export function PageField(props: PageFieldProps) {
  return (
    <div className="field">
      <label for={props.id}>{props.label}</label>
      {props.children}
      {props.error && (
        <PageFieldError id={props.id + '-error'}>{props.error}</PageFieldError>
      )}
      {props.note && (
        <p className="field-note" id={props.id + '-note'}>
          {props.note}
        </p>
      )}
    </div>
  )
}
