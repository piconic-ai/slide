/** What the preview site starts with. It is made with the build (preview-site/sample/build.ts). */
export type Sample = Readonly<{
  /** When it was made, in milliseconds: a later sample replaces an earlier one. */
  madeAt: number
  /** The schema and the rows, in the order to run them. */
  statements: readonly string[]
  files: readonly (Readonly<{ key: string; type: string }> &
    (Readonly<{ text: string }> | Readonly<{ base64: string }>))[]
}>
