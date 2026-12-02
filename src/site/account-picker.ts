import { html } from 'hono/html'
import { messages, type Lang } from './i18n'

const words = messages({
  ja: {
    options: 'アカウント候補',
    empty: '該当するアカウントが見つかりません。',
    failed: '候補を取得できませんでした。もう一度入力してください。',
    profile: 'プロフィールを見る ↗',
    newTab: '別のタブでプロフィールを見る',
  },
  en: {
    options: 'Matching accounts',
    empty: 'No matching accounts.',
    failed: 'Could not load accounts. Try entering the handle again.',
    profile: 'View profile ↗',
    newTab: 'View profile in a new tab',
  },
})

/** A form field that submits the ID and handle of the account explicitly chosen. */
export function accountPicker(
  options: Readonly<{
    id: string
    searchPath: string
    label: string
    submitLabel: string
  }>,
  lang: Lang,
) {
  const { id, searchPath, label, submitLabel } = options
  const t = words[lang]
  return html`<style>
      slide-account-picker {
        display: grid;
        gap: 8px;
      }
      slide-account-picker input[role='combobox'] {
        width: 100%;
        max-width: none;
        box-sizing: border-box;
      }
      slide-account-picker [role='listbox'],
      slide-account-picker .account-card {
        border: 1px solid var(--control-border, var(--muted-foreground));
        border-radius: 8px;
        overflow: hidden;
      }
      slide-account-picker [role='listbox'] {
        max-height: min(18rem, 40vh);
        overflow-y: auto;
      }
      slide-account-picker [role='option'],
      slide-account-picker .account-card {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
        padding: 8px 12px;
      }
      slide-account-picker [role='option'] {
        cursor: pointer;
        border-inline-start: 3px solid transparent;
      }
      slide-account-picker [role='option'] + [role='option'] {
        border-top: 1px solid var(--border);
      }
      slide-account-picker [role='option']:hover,
      slide-account-picker [aria-selected='true'] {
        background: var(--muted);
        border-inline-start-color: var(--foreground);
      }
      slide-account-picker button {
        justify-self: start;
      }
      slide-account-picker .account-card a {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
      }
      slide-account-picker [hidden],
      slide-account-picker [role='status']:empty {
        display: none;
      }
    </style>
    <slide-account-picker
      data-search="${searchPath}"
      data-empty="${t.empty}"
      data-failed="${t.failed}"
    >
      <label for="${id}">${label}</label>
      <input
        id="${id}"
        type="text"
        role="combobox"
        aria-expanded="false"
        aria-autocomplete="list"
        aria-controls="${id}-options"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        maxlength="40"
        placeholder="@handle"
        required
      />
      <div
        id="${id}-options"
        role="listbox"
        aria-label="${t.options}"
        hidden
      ></div>
      <div role="status"></div>
      <template
        ><a target="_blank" rel="noopener" aria-label="${t.newTab}"
          >${t.profile}</a
        ></template
      >
      <input type="hidden" name="userId" />
      <input type="hidden" name="handle" />
      <button type="submit" class="button-primary" disabled>
        ${submitLabel}
      </button>
    </slide-account-picker>`
}
