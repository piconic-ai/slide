import { defineHandler } from '../../operator/handler-shared-routes'
import { css as operatorCss } from '../../../dist/operator-css.json'

export default defineHandler((c) =>
  c.body(operatorCss, 200, { 'Content-Type': 'text/css; charset=utf-8' }),
)
