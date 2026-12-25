import ts from 'typescript'

const TAGS = new Set(['button', 'input', 'textarea', 'select'])

const attribute = (element, name) =>
  element.attributes.properties.find(
    (one) => ts.isJsxAttribute(one) && one.name.getText() === name,
  )?.initializer

/** An input nobody sees has no look to share. */
const isHiddenInput = (element) => {
  const type = attribute(element, 'type')
  return type && ts.isStringLiteral(type) && type.text === 'hidden'
}

/**
 * How many buttons and fields a .tsx file writes itself, instead of taking
 * the parts of components/ui: { button: 2, input: 1 }. An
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
