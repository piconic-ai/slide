export const CHUNK_LIMIT_BYTES = 90_000

const quotedKinds = {
  "'": 'string',
  '"': 'double-quoted identifier',
  '`': 'backtick identifier',
  '[': 'bracket identifier',
}

function quotedEnd(sql, start, opener) {
  const closer = opener === '[' ? ']' : opener
  let end = sql.indexOf(closer, start + 1)
  while (end !== -1) {
    if (opener === '[' || sql[end + 1] !== closer) return end + 1
    end = sql.indexOf(closer, end + 2)
  }
  throw new Error(`unterminated ${quotedKinds[opener]}`)
}

function* tokens(sql) {
  const pattern = /\s+|--[^\n]*|\/\*|[\w$\u0080-\uFFFF]+|./gsy
  let match
  while ((match = pattern.exec(sql))) {
    const token = match[0]
    if (token === '/*') {
      const close = sql.indexOf('*/', pattern.lastIndex)
      if (close === -1) throw new Error('unterminated block comment')
      pattern.lastIndex = close + 2
    } else if (Object.hasOwn(quotedKinds, token)) {
      pattern.lastIndex = quotedEnd(sql, match.index, token)
    }
    yield { token, start: match.index, end: pattern.lastIndex }
  }
}

function checkTrigger(prefix) {
  if (/^CREATE (?:TEMP(?:ORARY)? )?TRIGGER$/i.test(prefix.join(' ')))
    throw new Error('CREATE TRIGGER is not supported')
}

export function splitStatements(sql) {
  if (typeof sql !== 'string') throw new TypeError('sql must be a string')
  const statements = []
  let start = 0
  let end = 0
  let prefix = []
  for (const part of tokens(sql)) {
    const { token } = part
    if (token === ';') {
      if (prefix.length) statements.push(sql.slice(start, end).trim())
      prefix = []
      start = part.end
    } else if (token === '/*') {
      end = part.end
    } else if (!token.startsWith('--') && token.trim()) {
      // A trailing line comment would swallow the terminator after trimming.
      end = part.end
      if (prefix.length < 3) {
        prefix.push(token)
        checkTrigger(prefix)
      }
    }
  }
  if (prefix.length) statements.push(sql.slice(start, end).trim())
  return statements
}

export function packStatements(statements, limitBytes) {
  if (!Number.isInteger(limitBytes) || limitBytes <= 0)
    throw new RangeError('limitBytes must be a positive integer')
  const chunks = []
  let batch = []
  let bytes = 0
  for (const [index, statement] of statements.entries()) {
    const size = Buffer.byteLength(statement, 'utf8') + 1
    if (size > limitBytes)
      throw new Error(`statement ${index} requires ${size} bytes`)
    if (batch.length && bytes + 1 + size > limitBytes) {
      chunks.push(batch.join(';\n') + ';')
      batch = []
      bytes = 0
    }
    bytes += size + (batch.length ? 1 : 0)
    batch.push(statement)
  }
  if (batch.length) chunks.push(batch.join(';\n') + ';')
  return chunks
}

export function chunkSql(sql, limitBytes = CHUNK_LIMIT_BYTES) {
  return packStatements(splitStatements(sql), limitBytes)
}
