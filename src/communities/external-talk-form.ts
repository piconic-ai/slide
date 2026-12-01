import { speakerDeckSourceUrl } from './external-player'

export function bindExternalTalkForm(root: Pick<ParentNode, 'querySelector'>) {
  const url = root.querySelector<HTMLInputElement>('#talk-url')
  const field = root.querySelector<HTMLElement>('#talk-embed-field')
  const code = field?.querySelector('textarea')
  if (!url || !field || !code) return

  let previous = speakerDeckSourceUrl(url.defaultValue)
  const update = () => {
    const next = speakerDeckSourceUrl(url.value)
    if (next !== previous) code.value = ''
    previous = next
    field.hidden = next === null
    code.disabled = next === null
  }
  url.oninput = url.onchange = update
  update()
}
