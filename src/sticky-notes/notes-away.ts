/**
 * Whether the reader has put their notes away on this device (F48-AC157). It is read
 * before the page is drawn, too, by a script that loads no other file
 * (src/share/opened-slide-client.ts).
 */
export const NOTES_AWAY = 'notes-away'
/** What the page of slides says where nobody can put them away: it has no ⋯. */
export const NOTES_STAY = 'stay'
