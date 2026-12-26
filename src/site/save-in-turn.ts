/**
 * Saves choices one at a time, each when the one before is answered, so that
 * the last one made is the one that stays. What was chosen and changed again in
 * between is never sent.
 */
export function savingInTurn<Choice>(
  first: Choice,
  save: (choice: Choice) => Promise<boolean>,
  /** The last choice did not get through: this is what is still kept. */
  refused: (kept: Choice) => void,
) {
  let kept = first
  let wanted = first
  let sent = first
  let saving = false
  return {
    async choose(choice: Choice) {
      wanted = choice
      if (saving) return
      saving = true
      while (wanted !== kept) {
        sent = wanted
        if (await save(sent)) kept = sent
        else if (wanted === sent) {
          wanted = kept
          refused(kept)
        }
      }
      saving = false
    },
    /** The page is being left, so what waits for its turn goes now. */
    leave() {
      if (saving && wanted !== sent) void save(wanted)
    },
  }
}
