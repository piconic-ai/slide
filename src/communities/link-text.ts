import { messages } from '../site/i18n'
import type { LinkListProblem } from './link-fields'
import type { LinkRefusal } from './link-rules'

/** The words of the rows of a community's links, for the browser as well. */
export const linkText = messages({
  ja: {
    field: (n: number) => `紐づけ用リンク ${n}`,
    remove: '外す',
    removeLabel: (n: number) => `紐づけ用リンク ${n} を外す`,
    add: 'リンクを足す',
    refused: {
      invalid: 'https:// で始まる URL を入れてください。',
      not_top:
        'グループやサイトのトップの URL(https://ホスト名/)を入れてください。',
      public_host:
        'だれでも使うサイトのリンクは入れられません。グループのページか、自前のサイトのトップを入れてください。',
      luma_calendar:
        'Luma は、カレンダーの「iCal で購読」の URL を入れてください。',
      github_not_repo:
        'GitHub は、リポジトリの URL(https://github.com/<owner>/<repo>)を入れてください。',
      github_reserved:
        'GitHub のサービスのページの URL は、リポジトリではないので入れられません。',
      github_name:
        'GitHub のリポジトリの名前として使えない形です(<owner> は 39 文字まで、<repo> は 100 文字まで、末尾に .git を付けない)。',
    } satisfies Record<LinkRefusal, string>,
    taken: { before: 'このリンクは ', after: ' がすでに使っています。' },
    list: (most: number) =>
      ({
        none: '紐づけ用リンクを 1 つ以上入れてください。',
        too_many: `紐づけ用リンクは ${most} 個までです。`,
      }) satisfies Record<LinkListProblem, string>,
  },
  en: {
    field: (n: number) => `Link ${n}`,
    remove: 'Remove',
    removeLabel: (n: number) => `Remove link ${n}`,
    add: 'Add a link',
    refused: {
      invalid: 'Enter an address starting with https://.',
      not_top:
        'Enter the top page of the group or the site (https://host-name/).',
      public_host:
        'A site everyone uses cannot be a link. Enter your group’s page or the top of your own site.',
      luma_calendar:
        'For Luma, enter the calendar’s “Subscribe with iCal” address.',
      github_not_repo:
        'For GitHub, enter a repository’s address (https://github.com/<owner>/<repo>).',
      github_reserved:
        'A page of GitHub’s own is not a repository and cannot be a link.',
      github_name:
        'This is not a name a GitHub repository can have (an owner of up to 39 characters, a repository of up to 100, with no .git at the end).',
    } satisfies Record<LinkRefusal, string>,
    taken: { before: '', after: ' already uses this link.' },
    list: (most: number) =>
      ({
        none: 'Enter at least one link.',
        too_many: `A community can have ${most} links at most.`,
      }) satisfies Record<LinkListProblem, string>,
  },
})
