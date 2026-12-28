/**
 * Says on the page of slides that its reader chose to see their notes, where these have
 * no place beside the slides (F48-AC159), and with "scroll" that they are moved by
 * themselves under the title. The stylesheet goes by it.
 */
export const NOTES_TAB = 'data-notes-tab'
/**
 * At the end of an address of slides, it asks for the notes on them (F54-AC5), in
 * whatever tab of the browser they are opened. It is read before the page is drawn, and
 * goes from the address (src/share/opened-slide-client.ts).
 */
export const TO_NOTES = '#notes'
