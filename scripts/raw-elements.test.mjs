import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { rawElements } from './raw-elements.mjs'
import { filesBelow } from './route-table.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Buttons and fields that files still write themselves. The numbers only go
 * down: take the part from `components/ui` (docs/dev/redesign.md, "registry
 * の部品を取り込む"), lower the count, and delete the entry at zero. On a
 * rename or a split, move the entry. A new file has no entry.
 */
const KNOWN = {
  'components/AccountMenu.tsx': { button: 1 },
  'components/AccountPicker.tsx': { button: 1, input: 1 },
  'components/CommunityAppearance.tsx': { input: 1 },
  'components/CommunityDeleteForm.tsx': { button: 1, input: 1 },
  'components/CommunityPictureField.tsx': { button: 1, input: 1 },
  'components/CopyField.tsx': { button: 1, input: 1 },
  'components/DropZone.tsx': { button: 3, input: 1 },
  'components/ExternalPlayerControls.tsx': { button: 3 },
  'components/ExternalSlideForm.tsx': { button: 1, input: 1 },
  'components/HomeCarousel.tsx': { button: 4 },
  'components/HomeTabs.tsx': { button: 1 },
  'components/HomeTimeline.tsx': { button: 5 },
  'components/LinkCheckPrompt.tsx': { button: 1 },
  'components/ListTitleTranslation.tsx': { button: 1 },
  'components/LoginPrompt.tsx': { button: 1 },
  'components/ModeratorPanel.tsx': { button: 1 },
  'components/NoteCard.tsx': { button: 5, input: 1, textarea: 1 },
  'components/NoteUndoToast.tsx': { button: 1 },
  'components/NotificationPreference.tsx': { button: 1 },
  'components/ProfilePictureField.tsx': { button: 1, input: 2 },
  'components/PublicationSubmit.tsx': { button: 1 },
  'components/SignupConsent.tsx': { button: 1, input: 1 },
  'components/StickyListControls.tsx': { button: 2, input: 1 },
  'components/StickyListNote.tsx': { button: 1 },
  'components/TranslationPreference.tsx': { button: 1 },
  'components/UploadReceipt.tsx': { button: 2, input: 3 },
  'components/ViewerFullscreen.tsx': { button: 1 },
  'components/ViewerPageNav.tsx': { button: 3 },
  'components/ViewerReading.tsx': { button: 11 },
  'components/ViewerShareMenu.tsx': { button: 4, input: 3 },
  'components/ViewerStickyNote.tsx': { button: 1 },
  'components/ViewerTranslation.tsx': { button: 1 },
  'src/articles/edit-page.tsx': { textarea: 1 },
  'src/auth/login-pages.tsx': { button: 1, input: 2 },
  'src/auth/welcome-pages.tsx': { button: 1, input: 2 },
  'src/communities/admin-page.tsx': { input: 1 },
  'src/communities/edit-page.tsx': { input: 2, textarea: 1 },
  'src/communities/external-talk-form-page.tsx': { input: 1 },
  'src/communities/link-fields.tsx': { input: 1 },
  'src/communities/new-page.tsx': { button: 1, input: 2 },
  'src/communities/operator-page.tsx': { input: 1 },
  'src/decks/account-forms.tsx': { input: 1 },
  'src/decks/deletion-frame.tsx': { input: 1 },
  'src/decks/links-frame.tsx': { input: 2 },
  'src/decks/metadata-frame.tsx': { input: 1, textarea: 1 },
  'src/decks/share-url-frame.tsx': { input: 1 },
  'src/help/pages.tsx': { input: 1 },
  'src/operator/home-body.tsx': { input: 5, textarea: 3 },
  'src/operator/operations-maintenance-frame.tsx': { input: 2, select: 1 },
  'src/reports/pages.tsx': { input: 1, textarea: 1 },
  'src/share/pages.tsx': { button: 1 },
  'src/site/settings-profile-frame.tsx': { input: 5, textarea: 1 },
}

it('Given the markup of the service, when the buttons and fields it writes itself are counted, then only the recorded ones are found, and the rest come from components/ui', () => {
  const found = {}
  for (const path of ['src', 'components'].flatMap((dir) =>
    filesBelow(dir).map((file) => `${dir}/${file}`),
  )) {
    if (!path.endsWith('.tsx') || path.includes('.test.')) continue
    if (path.startsWith('components/ui/')) continue
    const counts = rawElements(path, readFileSync(join(ROOT, path), 'utf8'))
    if (Object.keys(counts).length > 0) found[path] = counts
  }
  expect(found).toEqual(KNOWN)
})

describe('rawElements', () => {
  const count = (text) => rawElements('page.tsx', text)

  it('Given buttons and fields of a page, when counted, then each tag has its number', () => {
    expect(
      count(
        'const a = <p><button>x</button><input/><input type="email"/><textarea></textarea><select></select></p>',
      ),
    ).toEqual({ button: 1, input: 2, textarea: 1, select: 1 })
  })

  it('Given a hidden input, a part, a string or a comment, when counted, then none is one', () => {
    expect(
      count(
        'const a = <p><input type="hidden" name="id"/><Button/>{"<button>"}{/* <input/> */}</p>',
      ),
    ).toEqual({})
  })

  it.each([
    ['its type is not known', '<input type={kind}/>'],
    ['a spread may change its type', '<input type="hidden" {...props}/>'],
    ['it has no type', '<input {...props}/>'],
  ])('Given an input of which %s, when counted, then it is one', (_, text) => {
    expect(count('const a = ' + text)).toEqual({ input: 1 })
  })

  it('Given a hidden input written with braces or after a spread, when counted, then it is none', () => {
    for (const text of [
      "<input type={'hidden'}/>",
      '<input type={`hidden`}/>',
      '<input {...props} type="hidden"/>',
    ])
      expect(count('const a = ' + text)).toEqual({})
  })

  it('Given a button of the type "hidden", which a browser shows and which sends the form, when counted, then it is one', () => {
    expect(count('const a = <button type="hidden">Send</button>')).toEqual({
      button: 1,
    })
  })
})
