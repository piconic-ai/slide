/** @jsxImportSource hono/jsx */
import { deadEnd } from './dead-end'
import { messages, type Lang } from './i18n'

/**
 * The path as an error log may name it. The address that returns an agent a
 * stored file carries its credential in the path, so a log names the route
 * (`/mcp/files/:value`) and never the value. The route catches its own
 * errors; this holds for anything thrown before it is reached.
 */
export const loggedPath = (path: string): string =>
  path.startsWith('/mcp/files/') ? '/mcp/files/:value' : path

export type ErrorKind = 'not_found' | 'server_error'

const statuses: Readonly<Record<ErrorKind, 404 | 500>> = {
  not_found: 404,
  server_error: 500,
}

/** API clients read English, whatever the screen language. */
const apiMessages: Readonly<Record<ErrorKind, string>> = {
  not_found: 'Not found',
  server_error: 'Internal error; retry later',
}

type ErrorText = Readonly<{ title: string; note: string }>

const text = messages<Readonly<Record<ErrorKind, ErrorText>>>({
  ja: {
    not_found: {
      title: 'ページが見つかりません',
      note: 'URL が正しいか確かめてください。',
    },
    server_error: {
      title: 'エラーが発生しました',
      note: '時間をおいて、もう一度お試しください。',
    },
  },
  en: {
    not_found: {
      title: 'Page not found',
      note: 'Check that the URL is correct.',
    },
    server_error: {
      title: 'Something went wrong',
      note: 'Please wait a moment and try again.',
    },
  },
})

export const errorStatus = (kind: ErrorKind) => statuses[kind]

export const errorJson = (kind: ErrorKind) => ({
  error: apiMessages[kind],
  code: kind,
})

export function errorContent(kind: ErrorKind, lang: Lang) {
  const page = text[lang][kind]
  return { title: page.title, body: deadEnd(page, lang) }
}
