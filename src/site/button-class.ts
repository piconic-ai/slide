/**
 * What pressing a button does (DESIGN.md, "部品"): `default` is the one thing
 * a screen most wants done, in black; `outline` is anything else, in white;
 * `destructive` cannot be taken back, and is red.
 */
export type ButtonVariant = 'default' | 'outline' | 'destructive'

const CLASSES: Readonly<Record<ButtonVariant, string>> = {
  default: 'button-primary',
  outline: 'button-secondary',
  destructive: 'button-danger',
}

/** The classes of a button. A link that looks like one writes them itself. */
export const buttonClass = (
  variant: ButtonVariant = 'default',
  className = '',
) => CLASSES[variant] + (className && ' ' + className)
