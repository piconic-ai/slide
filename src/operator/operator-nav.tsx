/** The operator pages, in the order the navigation lists them. */
export const OPERATOR_PAGES = [
  { path: '/', label: '運営' },
  { path: '/metrics', label: '計測' },
  { path: '/operations', label: '運用' },
] as const
export type OperatorPagePath = (typeof OPERATOR_PAGES)[number]['path']
