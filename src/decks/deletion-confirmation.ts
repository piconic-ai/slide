import { externalShareSuffix } from '../external-slides/share-path'

/**
 * What the author types to confirm deleting a slide: the URL name of an
 * uploaded slide, or the share URL after `/@handle/` of an external one.
 */
export type DeletionConfirmation = Readonly<
  { kind: 'url-name'; shown: string } | { kind: 'external'; shown: string }
>

/** `normalizedUrl` is the registered address of an external slide, or null. */
export const deletionConfirmationOf = (
  slug: string,
  normalizedUrl: string | null,
): DeletionConfirmation =>
  normalizedUrl === null
    ? { kind: 'url-name', shown: slug }
    : { kind: 'external', shown: externalShareSuffix(normalizedUrl) }

/** The values the field accepts: an external one may be typed with its scheme. */
const acceptedOf = (confirmation: DeletionConfirmation): readonly string[] => {
  switch (confirmation.kind) {
    case 'url-name':
      return [confirmation.shown]
    case 'external':
      return [confirmation.shown, `https://${confirmation.shown}`]
  }
}

export const confirmsDeletion = (
  confirmation: DeletionConfirmation,
  typed: string,
): boolean => acceptedOf(confirmation).includes(typed.trim())
