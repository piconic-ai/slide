/** @jsxImportSource hono/jsx */
import { HEADER_MARKER } from '../maintenance/notice-band'
import { expect, test } from 'vitest'
import { SiteHeader } from '@/components/SiteHeader'
import { serviceHeader } from './service-header'
import { withoutBfMarks } from './test-bf-marks'

const brand =
  '<header class="site-header"><a class="brand" href="/" aria-label="slide.community α"><svg class="wordmark" xmlns="http://www.w3.org/2000/svg" viewBox="0 -880 8602 1100" aria-hidden="true" focusable="false"><path fill="currentColor" d="M252 -200Q144 -220 98 -262Q51 -304 51 -373Q51 -447 106 -488Q162 -530 274 -530Q340 -530 409 -519Q433 -515 448 -496Q464 -477 464 -452V-447Q464 -426 448 -413Q431 -400 410 -404Q345 -417 290 -417Q249 -417 232 -407Q216 -397 216 -377Q216 -339 276 -327Q390 -308 436 -267Q481 -226 481 -148Q481 -73 425 -32Q369 10 262 10Q184 10 114 -5Q90 -10 74 -30Q59 -51 59 -77V-85Q59 -106 76 -118Q93 -129 114 -124Q179 -107 242 -107Q316 -107 316 -150Q316 -170 302 -181Q289 -192 252 -200Z M680 0Q657 0 640 -17Q623 -34 623 -57V-693Q623 -716 640 -733Q657 -750 680 -750H736Q759 -750 776 -733Q793 -716 793 -693V-57Q793 -34 776 -17Q759 0 736 0Z M1032 0Q1009 0 992 -17Q975 -34 975 -57V-463Q975 -486 992 -503Q1009 -520 1032 -520H1088Q1111 -520 1128 -503Q1145 -486 1145 -463V-57Q1145 -34 1128 -17Q1111 0 1088 0ZM1032 -620Q1009 -620 992 -637Q975 -654 975 -677V-693Q975 -716 992 -733Q1009 -750 1032 -750H1088Q1111 -750 1128 -733Q1145 -716 1145 -693V-677Q1145 -654 1128 -637Q1111 -620 1088 -620Z M1530 -410Q1430 -410 1430 -260Q1430 -184 1457 -147Q1484 -110 1530 -110Q1570 -110 1600 -137Q1630 -164 1630 -198V-322Q1630 -356 1600 -383Q1570 -410 1530 -410ZM1475 10Q1386 10 1329 -62Q1272 -133 1272 -260Q1272 -390 1327 -460Q1382 -530 1475 -530Q1557 -530 1624 -469Q1625 -468 1626 -468Q1627 -468 1627 -469V-693Q1627 -716 1644 -733Q1660 -750 1683 -750H1732Q1755 -750 1772 -733Q1788 -716 1788 -693V-57Q1788 -34 1772 -17Q1755 0 1732 0H1694Q1670 0 1654 -16Q1637 -33 1636 -57V-65Q1636 -66 1635 -66L1633 -64Q1570 10 1475 10Z M2148 -421Q2103 -421 2080 -398Q2057 -374 2051 -317Q2051 -309 2058 -309H2227Q2236 -309 2236 -318Q2232 -421 2148 -421ZM2173 10Q2037 10 1964 -59Q1890 -128 1890 -260Q1890 -391 1956 -460Q2021 -530 2145 -530Q2383 -530 2387 -270Q2387 -246 2368 -230Q2350 -213 2326 -213H2059Q2049 -213 2051 -204Q2059 -149 2094 -126Q2128 -102 2197 -102Q2242 -102 2294 -115Q2315 -120 2332 -107Q2348 -94 2348 -73V-71Q2348 -46 2332 -26Q2317 -5 2293 -1Q2235 10 2173 10Z M3001 10Q2872 10 2803 -58Q2734 -126 2734 -260Q2734 -391 2800 -460Q2867 -530 2991 -530Q3032 -530 3100 -521Q3125 -517 3140 -498Q3156 -480 3156 -455V-445Q3156 -424 3139 -411Q3122 -398 3101 -402Q3060 -409 3016 -409Q2959 -409 2932 -374Q2904 -338 2904 -260Q2904 -180 2934 -146Q2963 -111 3026 -111Q3073 -111 3110 -119Q3131 -124 3148 -111Q3164 -98 3164 -77V-67Q3164 -42 3148 -22Q3132 -3 3108 1Q3053 10 3001 10Z M3592 -380Q3568 -417 3518 -417Q3468 -417 3444 -380Q3419 -343 3419 -260Q3419 -177 3444 -140Q3468 -103 3518 -103Q3568 -103 3592 -140Q3617 -177 3617 -260Q3617 -343 3592 -380ZM3711 -61Q3642 10 3518 10Q3394 10 3325 -61Q3256 -132 3256 -260Q3256 -388 3325 -459Q3394 -530 3518 -530Q3642 -530 3711 -459Q3780 -388 3780 -260Q3780 -132 3711 -61Z M3934 0Q3911 0 3894 -17Q3877 -34 3877 -57V-463Q3877 -486 3894 -503Q3911 -520 3934 -520H3971Q3995 -520 4012 -504Q4028 -487 4030 -463L4031 -454Q4031 -453 4032 -453Q4034 -453 4034 -454Q4093 -530 4169 -530Q4215 -530 4242 -514Q4269 -497 4292 -455Q4292 -453 4294 -453L4296 -455Q4365 -530 4440 -530Q4525 -530 4563 -484Q4601 -439 4601 -330V-57Q4601 -34 4584 -17Q4567 0 4544 0H4500Q4477 0 4460 -17Q4443 -34 4443 -57V-320Q4443 -374 4431 -392Q4419 -409 4386 -409Q4363 -409 4342 -390Q4320 -371 4320 -353V-57Q4320 -34 4303 -17Q4286 0 4263 0H4219Q4196 0 4179 -17Q4162 -34 4162 -57V-320Q4162 -374 4150 -392Q4139 -409 4106 -409Q4083 -409 4061 -390Q4039 -371 4039 -353V-57Q4039 -34 4022 -17Q4005 0 3982 0Z M4785 0Q4762 0 4745 -17Q4728 -34 4728 -57V-463Q4728 -486 4745 -503Q4762 -520 4785 -520H4822Q4846 -520 4862 -504Q4879 -487 4881 -463L4882 -454Q4882 -453 4883 -453Q4885 -453 4885 -454Q4944 -530 5020 -530Q5066 -530 5093 -514Q5120 -497 5143 -455Q5143 -453 5145 -453L5147 -455Q5216 -530 5291 -530Q5376 -530 5414 -484Q5452 -439 5452 -330V-57Q5452 -34 5435 -17Q5418 0 5395 0H5351Q5328 0 5311 -17Q5294 -34 5294 -57V-320Q5294 -374 5282 -392Q5270 -409 5237 -409Q5214 -409 5192 -390Q5171 -371 5171 -353V-57Q5171 -34 5154 -17Q5137 0 5114 0H5070Q5047 0 5030 -17Q5013 -34 5013 -57V-320Q5013 -374 5002 -392Q4990 -409 4957 -409Q4934 -409 4912 -390Q4890 -371 4890 -353V-57Q4890 -34 4873 -17Q4856 0 4833 0Z M5741 10Q5653 10 5614 -39Q5574 -88 5574 -207V-463Q5574 -486 5591 -503Q5608 -520 5631 -520H5675Q5698 -520 5715 -503Q5732 -486 5732 -463V-218Q5732 -160 5748 -138Q5763 -117 5801 -117Q5836 -117 5865 -146Q5894 -174 5894 -207V-463Q5894 -486 5911 -503Q5928 -520 5951 -520H5999Q6022 -520 6039 -503Q6056 -486 6056 -463V-57Q6056 -34 6039 -17Q6022 0 5999 0H5958Q5934 0 5918 -16Q5901 -33 5900 -57V-65Q5900 -66 5899 -66L5897 -64Q5832 10 5741 10Z M6244 0Q6221 0 6204 -17Q6188 -34 6188 -57V-463Q6188 -486 6204 -503Q6221 -520 6244 -520H6285Q6309 -520 6326 -504Q6342 -487 6343 -463L6344 -455Q6344 -454 6345 -454L6347 -456Q6412 -530 6503 -530Q6594 -530 6634 -478Q6674 -427 6674 -303V-57Q6674 -34 6658 -17Q6641 0 6618 0H6574Q6551 0 6534 -17Q6517 -34 6517 -57V-298Q6517 -358 6501 -380Q6485 -403 6443 -403Q6408 -403 6378 -374Q6349 -346 6349 -313V-57Q6349 -34 6332 -17Q6316 0 6293 0Z M6883 0Q6860 0 6843 -17Q6826 -34 6826 -57V-463Q6826 -486 6843 -503Q6860 -520 6883 -520H6939Q6962 -520 6979 -503Q6996 -486 6996 -463V-57Q6996 -34 6979 -17Q6962 0 6939 0ZM6883 -620Q6860 -620 6843 -637Q6826 -654 6826 -677V-693Q6826 -716 6843 -733Q6860 -750 6883 -750H6939Q6962 -750 6979 -733Q6996 -716 6996 -693V-677Q6996 -654 6979 -637Q6962 -620 6939 -620Z M7185 -387Q7162 -387 7145 -404Q7128 -420 7128 -443Q7128 -466 7145 -483Q7162 -500 7185 -500H7225Q7233 -500 7233 -509V-633Q7233 -656 7250 -673Q7267 -690 7290 -690H7338Q7361 -690 7378 -673Q7395 -656 7395 -633V-509Q7395 -500 7404 -500H7502Q7525 -500 7542 -483Q7558 -466 7558 -443Q7558 -420 7542 -404Q7525 -387 7502 -387H7404Q7395 -387 7395 -378V-207Q7395 -144 7406 -127Q7418 -110 7458 -110Q7479 -110 7491 -112Q7513 -115 7530 -102Q7547 -89 7547 -68V-60Q7547 -35 7531 -16Q7515 3 7490 6Q7459 10 7418 10Q7316 10 7274 -34Q7233 -77 7233 -190V-378Q7233 -387 7225 -387Z M7829 -8 7660 -467Q7652 -486 7664 -503Q7676 -520 7697 -520H7760Q7784 -520 7804 -504Q7824 -489 7830 -465L7906 -154Q7906 -153 7907 -153Q7908 -153 7908 -154L7999 -466Q8005 -490 8026 -505Q8046 -520 8072 -520H8127Q8147 -520 8159 -503Q8171 -486 8164 -467L7928 167Q7919 191 7898 206Q7877 220 7852 220H7797Q7776 220 7765 204Q7754 187 7762 168L7829 8Q7830 4 7830 0Q7830 -4 7829 -8Z"/><rect x="2463" y="-180" width="200" height="200" rx="36" fill="var(--community-red)"/><path fill="var(--community-red)" transform="translate(0 -539)" d="M8396 -227Q8376 -227 8364 -206Q8352 -185 8352 -143Q8352 -101 8365 -80Q8378 -59 8398 -59Q8418 -59 8433 -75Q8448 -90 8463 -131Q8464 -135 8463 -140Q8445 -191 8431 -209Q8416 -227 8396 -227ZM8389 6Q8332 6 8299 -34Q8265 -73 8265 -143Q8265 -213 8299 -252Q8332 -292 8389 -292Q8420 -292 8442 -280Q8463 -268 8486 -231Q8489 -228 8490 -232L8495 -255Q8497 -268 8508 -277Q8518 -286 8532 -286H8552Q8563 -286 8571 -277Q8578 -267 8574 -256Q8555 -188 8536 -141Q8534 -137 8536 -133Q8552 -94 8578 -29Q8582 -18 8575 -9Q8568 0 8557 0H8533Q8519 0 8508 -9Q8497 -17 8494 -30Q8494 -33 8492 -38Q8490 -44 8490 -47Q8489 -48 8488 -48Q8487 -48 8486 -47Q8446 6 8389 6Z"/></svg></a>'

const upload = (word: string) =>
  `<a class="button-primary to-upload" href="/upload"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 18.5V4.5M8.5 10l5.5-5.5 5.5 5.5M4 17v6.5h20v-6.5"></path></svg><span>${word}</span></a>`

const cases = [
  [
    'Japanese fallback',
    <SiteHeader lang="ja" />,
    upload('アップロード') +
      '<span class="account" data-account="" data-sign-in="ログイン" data-decks="スライドの管理" data-communities="コミュニティの管理" data-notifications="お知らせ" data-unread="お知らせ({count})" data-menu="メニュー" data-profile="プロフィール" data-settings="設定" data-logout="ログアウト"></span><noscript><a href="/login">ログイン</a></noscript></header>',
  ],
  [
    'English fallback',
    <SiteHeader lang="en" account="shown" />,
    upload('Upload') +
      '<span class="account" data-account="" data-sign-in="Sign in" data-decks="Your slides" data-communities="Your communities" data-notifications="Notifications" data-unread="Notifications ({count})" data-menu="Menu" data-profile="Profile" data-settings="Settings" data-logout="Sign out"></span><noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'hidden account with child',
    <SiteHeader lang="ja" account="none">
      {'ignored'}
    </SiteHeader>,
    '</header>',
  ],
  [
    'escaped text',
    <SiteHeader lang="en" account="shown">
      {'<&"'}
    </SiteHeader>,
    upload('Upload') +
      '&lt;&amp;&quot;<noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'empty text',
    <SiteHeader lang="ja" account="shown">
      {''}
    </SiteHeader>,
    upload('アップロード') +
      '<noscript><a href="/login">ログイン</a></noscript></header>',
  ],
  [
    'zero',
    <SiteHeader lang="en" account="shown">
      {0}
    </SiteHeader>,
    upload('Upload') +
      '0<noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'element',
    <SiteHeader lang="en" account="shown">
      {<b>{'<&"'}</b>}
    </SiteHeader>,
    upload('Upload') +
      '<b>&lt;&amp;&quot;</b><noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'Japanese menu',
    serviceHeader('ja'),
    upload('アップロード') +
      '<span class="account" data-account-menu="" data-service-menus="" data-cover-fallbacks="" bf-r="" bf-p="{&quot;lang&quot;:&quot;ja&quot;}"></span><noscript><a href="/login">ログイン</a></noscript></header>',
  ],
  [
    'English menu',
    serviceHeader('en', 'shown'),
    upload('Upload') +
      '<span class="account" data-account-menu="" data-service-menus="" data-cover-fallbacks="" bf-r="" bf-p="{&quot;lang&quot;:&quot;en&quot;}"></span><noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  ['hidden menu', serviceHeader('en', 'none'), '</header>'],
  [
    'menu without the way to upload',
    serviceHeader('ja', 'shown', 'none'),
    '<span class="account" data-account-menu="" data-service-menus="" data-cover-fallbacks="" bf-r="" bf-p="{&quot;lang&quot;:&quot;ja&quot;}"></span><noscript><a href="/login">ログイン</a></noscript></header>',
  ],
] as const
test.each(cases)(
  'Given %s, When rendered, Then the header markup is preserved',
  (_, node, tail) => {
    expect(withoutBfMarks(String(node))).toBe(brand + tail)
  },
)

test.each(['ja', 'en'] as const)(
  'Given the %s header, When rendered, Then the brand links to the top, is named with the alpha mark, and draws the wordmark',
  async (lang) => {
    const page = withoutBfMarks(String(<SiteHeader lang={lang} />))
    expect(page).toMatch(
      /<a class="brand" href="\/" aria-label="slide.community α"\s*>/,
    )
    expect(page).toContain('<svg class="wordmark"')
    // The alpha is drawn in the community red, like the dot.
    expect(page.match(/fill="var\(--community-red/g)).toHaveLength(2)
  },
)

test('Given a header without an account area, When rendered, Then it still draws the same brand', async () => {
  const page = withoutBfMarks(String(<SiteHeader lang="en" account="none" />))
  expect(page).toContain('aria-label="slide.community α"')
  expect(page).not.toContain('data-account')
})

test('Given the marker, When compared with the header of the pages, Then it is the header that every page draws', async () => {
  expect(String(<SiteHeader lang="ja" />)).toContain(HEADER_MARKER)
  expect(String(<SiteHeader lang="en" account="none" />)).toContain(
    HEADER_MARKER,
  )
  for (const account of ['shown', 'none'] as const) {
    expect(String(serviceHeader('en', account))).toContain(HEADER_MARKER)
  }
})
