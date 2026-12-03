import { messages } from '../site/i18n'

export const talkText = messages({
  ja: {
    edit: '編集',
    editTitle: '外部のスライドを編集',
    save: '保存する',
    remove: '取り外す',
    add: 'スライドを足す',
    localHelp:
      '公開中の slide.community の資料を紐づけます。題名と発表者は資料から取得します。',
    meetingUrl: '回の URL',
    url: 'スライドの URL',
    title: '題名',
    presenter: '発表者名（任意）',
    presenterPostUrl: '発表者本人の告知投稿の URL（任意）',
    stale:
      '最新の掲載内容を表示しました。スライドの URL を確認してから、もう一度編集してください。',
    saved: '外部のスライドを追加しました。',
    problems: {
      meetingUrl:
        'コミュニティの紐づけ用リンクに合う回の URL を入れてください。',
      url: '利用者名やパスワードを含まない HTTP または HTTPS の URL を入れてください。',
      title: '題名は必須です。100 文字以内で入れてください。',
      presenter: '発表者名は 50 文字以内で入れてください。',
      presenterPostUrl:
        '告知投稿には、利用者名やパスワードを含まない HTTP または HTTPS の URL を入れてください。',
      unavailable: '公開中のスライドの URL を入れてください。',
      duplicate: 'このスライドはこの回にすでにあります。',
      full: '外部のスライドは 1 回に 100 本までです。',
    },
  },
  en: {
    edit: 'Edit',
    editTitle: 'Edit external slide',
    save: 'Save',
    remove: 'Remove',
    add: 'Add a slide',
    localHelp:
      'Link a public slide.community deck. Its title and author come from the deck.',
    meetingUrl: 'Gathering URL',
    url: 'Slide URL',
    title: 'Title',
    presenter: 'Presenter (optional)',
    presenterPostUrl: 'Presenter’s announcement URL (optional)',
    stale:
      'Review the slide URL in the latest listing below before editing again.',
    saved: 'External slide added.',
    problems: {
      meetingUrl:
        'Enter a gathering URL that matches a link for this community.',
      url: 'Enter an HTTP or HTTPS URL without a username or password.',
      title: 'Enter a title of up to 100 characters.',
      presenter: 'Use up to 50 characters for the presenter.',
      presenterPostUrl:
        'Enter an HTTP or HTTPS post URL without a username or password.',
      unavailable: 'Enter the URL of a public slide.',
      duplicate: 'This slide is already in this gathering.',
      full: 'A gathering can have up to 100 external slides.',
    },
  },
})
