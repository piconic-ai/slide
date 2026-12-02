// Only public profile fields are drawn. Pictures use the service's avatar route.
function validAccount(account) {
  return (
    account &&
    typeof account.userId === 'string' &&
    typeof account.handle === 'string' &&
    /^[a-z0-9][a-z0-9-]{0,38}$/.test(account.handle) &&
    (account.name === null || typeof account.name === 'string') &&
    (account.avatarUrl === null ||
      (typeof account.avatarUrl === 'string' &&
        /^\/avatars\/[a-zA-Z0-9_-]+(?:\?v=[a-z0-9]+)?$/.test(
          account.avatarUrl,
        )))
  )
}

function span(className, text) {
  const node = document.createElement('span')
  node.className = className
  node.textContent = text
  return node
}

function accountRow(account) {
  const row = document.createElement('div')
  const name = account.name || account.handle
  const face = span(
    'person-face',
    (Array.from(name.trim())[0] ?? '?').toUpperCase(),
  )
  face.setAttribute('aria-hidden', 'true')
  if (account.avatarUrl) {
    const image = new Image()
    image.alt = ''
    image.dataset.cover = ''
    image.src = account.avatarUrl
    face.append(image)
  }
  const names = span('person-names', '')
  const handle = '@' + account.handle
  const title = document.createElement('strong')
  title.textContent = account.name || handle
  names.append(title)
  if (account.name) names.append(span('person-handle', handle))
  row.append(face, names)
  return row
}

class AccountPicker extends HTMLElement {
  connectedCallback() {
    this.input = this.querySelector('[role=combobox]')
    this.list = this.querySelector('[role=listbox]')
    this.status = this.querySelector('[role=status]')
    this.userId = this.querySelector('[name=userId]')
    this.handle = this.querySelector('[name=handle]')
    this.submit = this.querySelector('button[type=submit]')
    this.input.oninput = (event) => this.search(event.isComposing)
    this.input.oncompositionstart = () => this.search(true)
    this.input.oncompositionend = () => this.search(false)
    this.input.onkeydown = (event) => this.navigate(event)
    this.input.onblur = () => this.close()
    this.input.onfocus = () => {
      if (!this.userId.value) this.search(false)
    }
    this.search(false)
  }

  disconnectedCallback() {
    this.close()
  }

  close() {
    clearTimeout(this.timer)
    this.lookup?.abort()
    this.list.replaceChildren()
    this.list.hidden = true
    this.input.setAttribute('aria-expanded', 'false')
    this.input.removeAttribute('aria-activedescendant')
  }

  search(composing) {
    this.close()
    this.status.replaceChildren()
    this.handle.value = this.userId.value = ''
    this.submit.disabled = true
    const q = this.input.value.trim()
    if (!q || q === '@' || composing) return
    this.timer = setTimeout(() => this.find(q), 300)
  }

  async find(q) {
    const url = new URL(this.dataset.search, location.origin)
    url.searchParams.set('q', q)
    this.lookup = new AbortController()
    const { signal } = this.lookup
    try {
      const response = await fetch(url, { signal })
      if (!response.ok) throw new Error('Account search failed')
      const accounts = await response.json()
      if (!Array.isArray(accounts) || !accounts.every(validAccount))
        throw new Error('Invalid account search response')
      if (signal.aborted) return
      if (!accounts.length) {
        this.status.textContent = this.dataset.empty
        return
      }
      this.show(accounts)
    } catch {
      if (!signal.aborted) this.status.textContent = this.dataset.failed
    }
  }

  show(accounts) {
    const rows = accounts.map((account) => {
      const row = accountRow(account)
      row.setAttribute('role', 'option')
      row.id = this.list.id + '-' + account.handle
      row.onmousedown = (event) => event.preventDefault()
      row.onclick = () => this.choose(account)
      return row
    })
    this.list.replaceChildren(...rows)
    this.list.hidden = false
    this.input.setAttribute('aria-expanded', 'true')
    this.highlight(0)
  }

  highlight(index) {
    this.active = index
    Array.from(this.list.children).forEach((row, i) => {
      row.setAttribute('aria-selected', String(i === index))
    })
    this.input.setAttribute(
      'aria-activedescendant',
      this.list.children[index].id,
    )
  }

  navigate(event) {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      this.close()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!this.list.hidden) this.list.children[this.active].click()
      return
    }
    if (this.list.hidden) return
    switch (event.key) {
      case 'ArrowDown':
        this.highlight(
          Math.min(this.active + 1, this.list.childElementCount - 1),
        )
        break
      case 'ArrowUp':
        this.highlight(Math.max(this.active - 1, 0))
        break
      default:
        return
    }
    this.list.children[this.active].scrollIntoView({ block: 'nearest' })
    event.preventDefault()
  }

  choose(account) {
    this.close()
    this.handle.value = account.handle
    this.userId.value = account.userId
    this.input.value = '@' + account.handle
    const card = accountRow(account)
    card.className = 'account-card'
    const link =
      this.querySelector('template').content.firstElementChild.cloneNode(true)
    link.href = '/@' + account.handle
    card.append(link)
    this.status.replaceChildren(card)
    this.submit.disabled = false
    this.input.focus()
  }
}

customElements.define('slide-account-picker', AccountPicker)
