import ts from 'typescript'

const TAGS = new Set(['button', 'input', 'textarea', 'select', 'progress'])

/**
 * An input nobody sees has no look to share. A spread after its type may give
 * it another one, so it is taken for one that shows. A button of that type is
 * no such thing: it shows, and it sends the form.
 */
const isHiddenInput = (element) => {
  if (element.tagName.getText() !== 'input') return false
  const { properties } = element.attributes
  const at = properties.findIndex(
    (one) => ts.isJsxAttribute(one) && one.name.getText() === 'type',
  )
  if (at < 0 || properties.slice(at).some(ts.isJsxSpreadAttribute)) return false
  const value = properties[at].initializer
  const type = value && ts.isJsxExpression(value) ? value.expression : value
  return (
    type !== undefined && ts.isStringLiteralLike(type) && type.text === 'hidden'
  )
}

/**
 * How many buttons, fields and bars a .tsx file writes itself, instead of
 * taking the parts of components/ui: { button: 2, input: 1 }. An
 * `<input type="hidden">` is not counted.
 */
export function rawElements(path, text) {
  const source = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
  const counts = {}
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source)
      if (TAGS.has(tag) && !isHiddenInput(node))
        counts[tag] = (counts[tag] ?? 0) + 1
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return counts
}
