/** @jsxImportSource hono/jsx */
import { html } from 'hono/html'
import type { Child } from 'hono/jsx'
import { SERVICE_NAME } from '../site/service'

export const OPERATOR_STYLESHEET = '/operator.css'

/** The operator host serves this stylesheet and these documents behind Access. */
export const operatorDocument = (title: string, body: Child) =>
  html`<!doctype html>${(
      <html lang="ja">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex, nofollow" />
          <title>
            {title} - {SERVICE_NAME}
          </title>
          <link rel="stylesheet" href={OPERATOR_STYLESHEET} />
        </head>
        <body>{body}</body>
      </html>
    )}`
