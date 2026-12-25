import { z } from 'zod'
import { HANDLE_NAME } from './handle-name'

/**
 * A handle as share URLs spell it: lowercase letters, digits and hyphens.
 * The person chooses it at their first sign-in (see src/auth/handle-rules.ts).
 */
export const handleSchema = z
  .string()
  .regex(HANDLE_NAME, 'Invalid handle')
  .brand<'Handle'>()
export type Handle = z.infer<typeof handleSchema>
