'use client'

const SHAPES = {
  edit: 'M5 23l1.5-6L18.5 5l4.5 4.5L11 21.5z',
  marker: 'M9 17.5 18.5 5l5 4L14 21.5zM9 17.5l-3.5 6H12l2-2',
  copy: 'M10 9h13v14H10zM18 9V5H5v14h5',
  remove: 'M5 8h18M11 8V5h6v3M8 8l1 15h10l1-15',
}

/** What an item of a menu does, drawn in line before its word. */
export function MenuMark(props: { kind: keyof typeof SHAPES }) {
  return (
    <svg className="menu-mark" viewBox="0 0 28 28" aria-hidden="true">
      <path d={SHAPES[props.kind]} />
    </svg>
  )
}
