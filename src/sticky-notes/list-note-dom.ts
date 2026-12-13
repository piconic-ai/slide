export function focusListMemo(
  field: HTMLTextAreaElement | null | undefined,
  memo: string,
) {
  if (!field) return
  field.value = memo
  field.focus()
  field.setSelectionRange(memo.length, memo.length)
}
