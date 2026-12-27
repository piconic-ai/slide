/**
 * The round button of the note goes away once the slides have left the window
 * (F48-AC135): a note is for the page in view, and further down it would only lie
 * over the article. The stylesheet hides it, but not while a note is being written.
 */
export function mountNoteButton(doc: Document) {
  const place = doc.querySelector<HTMLElement>('.viewer-note')
  const slides = doc.querySelector('.slide-page > .stage')
  if (!place || !slides) return () => {}
  const observer = new IntersectionObserver((entries) => {
    place.toggleAttribute('data-away', !entries.at(-1)?.isIntersecting)
  })
  observer.observe(slides)
  return () => observer.disconnect()
}
