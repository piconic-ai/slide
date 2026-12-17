import { execFile } from 'node:child_process'
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { loadWorkerConfig } from './release-config.mjs'
import { workerOf } from './worker-output.mjs'

// The release runs as a real process with cf and vite stubs and a fake fetch.
// Nothing reaches Cloudflare, Discord or the site. A stub passing is not
// evidence that production passes.

const WEBHOOK =
  'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123'
const TOKEN = 'cf-token-0123456789'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const DATABASE_ID = '8461532c-0fca-4eea-9513-d0ff800c0385'
const BUILD_ASSETS = 'build -c vite.worker.config.ts --mode service-assets'
const DEPLOY = 'deploy --prebuilt --no-provision --force'
const DRY_RUN = DEPLOY + ' --dry-run'
const BUILD_MAIN = 'build -c vite.worker.config.ts'
const PREPARE = [BUILD_ASSETS, DRY_RUN, BUILD_MAIN, DRY_RUN]
const RECORD = `d1 time-travel get-bookmark ${DATABASE_ID}`
const MIGRATE = `d1 migrations apply ${DATABASE_ID}`
const ASSETS_DIR = 'dist/service-assets/components/assets'
const ASSETS = ['app-abcdefgh.js', 'app.0123456789abcdef0123.css']
const BUCKET = '--bucket-name slide-service-asset-archive'
const LIST = `r2 objects list ${BUCKET} --per-page 1000`
function expectDeployCalls(calls, remaining) {
  expect(calls.slice(0, 7)).toEqual([...PREPARE, RECORD, MIGRATE, LIST])
  // The two uploads run concurrently between the initial and verification lists.
  expect(calls.slice(7, 9).sort()).toEqual(
    ASSETS.map(
      (name) => `r2 objects put ${name} ${BUCKET} --file ${ASSETS_DIR}/${name}`,
    ),
  )
  expect(calls.slice(9)).toEqual([LIST, DEPLOY, ...remaining])
}

let cwd
let viteStub
let cfStub
let dir
let accountId
let gitStub
let preload

const STUB = `#!/bin/sh
echo "$*" >> "$STUB_LOG"
echo "webhook-in-env=\${DISCORD_WEBHOOK_URL:+yes}" >> "$STUB_LOG"
echo "account-in-env=$CLOUDFLARE_ACCOUNT_ID" >> "$STUB_LOG"
echo "bin=$(basename "$0")" >> "$STUB_LOG"
echo "ci-env=$WRANGLER_CI_OVERRIDE_NAME/$WRANGLER_CI_MATCH_TAG/$CLOUDFLARE_CI_OVERRIDE_WORKER_NAME/$CLOUDFLARE_CI_MATCH_WORKER_TAG" >> "$STUB_LOG"
echo "token $CLOUDFLARE_API_TOKEN" >&2
key="$1 $2"
if [ "$key" = "deploy --prebuilt" ]; then
  case "$*" in
    *--dry-run) action=dry-run ;;
    *) action=deploy ;;
  esac
  grep -o '^{"name":"[^"]*"' .cloudflare/output/v1/workers/default/worker.config.json | sed 's/^{"name":"//;s/"$//;s/^/built=/' >> "$STUB_LOG"
  counter="$STUB_LOG.$action"
  count=0
  if [ -f "$counter" ]; then read -r count < "$counter"; fi
  echo "$((count + 1))" > "$counter"
  if [ "$count" -eq 0 ]; then
    key="$action-assets"
    if [ "$CHECK_BUILD_TARGET" = yes ]; then
      [ -z "\${WRANGLER_CI_OVERRIDE_NAME+x}\${WRANGLER_CI_MATCH_TAG+x}\${CLOUDFLARE_CI_OVERRIDE_WORKER_NAME+x}\${CLOUDFLARE_CI_MATCH_WORKER_TAG+x}" ] || exit 1
    fi
  else
    key="$action-main"
    if [ "$CHECK_BUILD_TARGET" = yes ]; then
      [ "$WRANGLER_CI_OVERRIDE_NAME/$WRANGLER_CI_MATCH_TAG" = slide/app-tag ] || exit 1
    fi
  fi
fi
[ "$STUB_FAIL" != "$key" ] || exit 1
if [ "$1 $2 $3" = "d1 time-travel get-bookmark" ]; then echo '{"bookmark":"bk-test-1"}'; fi
# A bucket that remembers what was put, for the listing the script reads back.
if [ "$1 $2 $3" = "r2 objects put" ] && [ "$STUB_PUT_FAILS" = yes ]; then
  echo '{"error":"put-failure-answer"}'
  exit 1
fi
if [ "$1 $2 $3" = "r2 objects put" ]; then
  printf '{"key":"%s","size":%s}\\n' "$4" "$(wc -c < "$8" | tr -d ' ')" >> "$STUB_LOG.bucket"
  # What the real cf answers to a put: a document the build log must not carry.
  printf '{"key":"%s","etag":"put-answer-not-for-the-log"}\\n' "$4"
fi
if [ "$1 $2 $3" = "r2 objects list" ]; then
  printf '['; paste -sd, "$STUB_LOG.bucket" 2>/dev/null; printf ']\\n'
fi
`

const VITE_STUB = `#!/bin/sh
set -e
echo "$*" >> "$STUB_LOG"
echo "webhook-in-env=\${DISCORD_WEBHOOK_URL:+yes}" >> "$STUB_LOG"
echo "bin=$(basename "$0")" >> "$STUB_LOG"
echo "ci-env=$WRANGLER_CI_OVERRIDE_NAME/$WRANGLER_CI_MATCH_TAG/$CLOUDFLARE_CI_OVERRIDE_WORKER_NAME/$CLOUDFLARE_CI_MATCH_WORKER_TAG" >> "$STUB_LOG"
[ "$VITE_FAIL" != yes ] || exit 1
[ "$VITE_NO_OUTPUT" != yes ] || exit 0
output=.cloudflare/output/v1/workers/default
mkdir -p "$output/assets"
node --input-type=module - "$@" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const mode = args.includes('--mode') ? args[args.indexOf('--mode') + 1] : 'production'
const config = JSON.parse(readFileSync('workers.json', 'utf8'))[mode]
if (process.env.VITE_NAME) config.name = process.env.VITE_NAME
if (process.env.VITE_ENV_OVERRIDE === mode) {
  if (mode === 'production') config.env.PUBLIC_ORIGIN.value = 'https://local.invalid'
  else config.env.ARCHIVE.name = 'local-archive'
}
if (process.env.VITE_EXTRA_BINDING === mode) {
  config.env.LOCAL_ONLY = { type: 'text', value: 'local-only-value' }
}
writeFileSync('.cloudflare/output/v1/workers/default/worker.config.json', JSON.stringify(config))
NODE
[ "$VITE_NO_ASSETS" = yes ] || echo '1' > "$output/assets/a.js"
mkdir -p "$output/bundle"
echo '1' > "$output/bundle/index.js"
[ "$VITE_NO_MAPS" = yes ] || echo '{}' > "$output/bundle/index.js.map"
`

const GIT_STUB = `#!/bin/sh
echo "$*" >> "$GIT_LOG"
case "$1" in
  rev-parse) echo "$GIT_HEAD" ;;
  status) printf '%s' "$GIT_STATUS" ;;
  ls-remote) printf '%s\\trefs/heads/release\\n' "$GIT_REMOTE" ;;
esac
`

const COMMIT = '0123456789abcdef0123456789abcdef01234567'

const PRELOAD = `
import { appendFileSync } from 'node:fs'
const html = (body, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html' } })
globalThis.fetch = async (url, init) => {
  const u = String(url)
  if (u.startsWith('https://discord.com/')) {
    appendFileSync(process.env.FAKE_POSTS, init.body + '\\n')
    return new Response(null, { status: 204 })
  }
  if (u.startsWith('https://api.github.com/')) {
    appendFileSync(process.env.FAKE_GITHUB, u + '\\n')
    if (process.env.FAKE_GITHUB_DOWN) throw new Error('offline')
    if (u.endsWith('/git/ref/heads/release'))
      return Response.json({ object: { sha: process.env.FAKE_RELEASE_HEAD } })
    return Response.json({ status: process.env.FAKE_COMPARE ?? 'behind' })
  }
  appendFileSync(process.env.FAKE_ASKED, u + '\\n')
  const { host, pathname } = new URL(u)
  if (process.env.FAKE_BAD && pathname === process.env.FAKE_BAD) return html('x', 500)
  if (host === 'admin.slide.community')
    return new Response(null, {
      status: 302,
      headers: { location: 'https://piconic-ai.cloudflareaccess.com/login' },
    })
  if (host === 'www.slideusercontent.com') return html('', 404)
  if (host.startsWith('d-00000000')) return html('', 404)
  if (host.startsWith('d-')) return html('slide')
  if (pathname === '/robots.txt')
    return new Response('User-agent: *', { headers: { 'content-type': 'text/plain' } })
  if (pathname === '/api/slides') return new Response('{}', { status: 401 })
  if (pathname === '/api/public/slides') return Response.json([{ href: '/@a/b' }])
  if (pathname === '/@a/b') return html('<iframe src="https://d-1.slideusercontent.com/"></iframe>')
  return html('<p>ok</p>')
}
`

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'release-deploy-'))
  cwd = join(dir, 'cwd')
  await mkdir(join(cwd, ASSETS_DIR), { recursive: true })
  await symlink(join(ROOT, 'node_modules'), join(cwd, 'node_modules'), 'dir')
  await copyFile(
    join(ROOT, 'cloudflare.config.ts'),
    join(cwd, 'cloudflare.config.ts'),
  )
  const workers = {}
  for (const mode of ['service-assets', 'production']) {
    const config = await loadWorkerConfig(mode, cwd)
    workers[mode] = { name: workerOf(mode).name, env: config.worker.env }
    if (mode === 'production') accountId = config.accountId
  }
  await writeFile(join(cwd, 'workers.json'), JSON.stringify(workers))
  for (const name of ASSETS)
    await writeFile(join(cwd, ASSETS_DIR, name), 'test')
  viteStub = join(dir, 'vite-stub')
  await writeFile(viteStub, VITE_STUB, { mode: 0o755 })
  cfStub = join(dir, 'cf-stub')
  preload = join(dir, 'fake-fetch.mjs')
  gitStub = join(dir, 'git-stub')
  await writeFile(cfStub, STUB, { mode: 0o755 })
  await writeFile(gitStub, GIT_STUB)
  await chmod(gitStub, 0o755)
  await writeFile(preload, PRELOAD)
})

afterAll(() => rm(dir, { recursive: true, force: true }))

/** Runs the script; resolves to its exit code, its output and what the fakes saw. */
async function release({ env = {}, args = [], workingDir = cwd } = {}) {
  const files = {
    STUB_LOG: join(dir, `calls-${Math.random()}.log`),
    FAKE_POSTS: join(dir, `posts-${Math.random()}.log`),
    FAKE_ASKED: join(dir, `asked-${Math.random()}.log`),
    FAKE_GITHUB: join(dir, `github-${Math.random()}.log`),
    GIT_LOG: join(dir, `git-${Math.random()}.log`),
  }
  const read = (path) => readFile(path, 'utf8').catch(() => '')
  // The Build Output of an earlier run must not satisfy this one.
  await rm(join(workingDir, '.cloudflare'), { recursive: true, force: true })
  const result = await new Promise((resolve) =>
    execFile(
      process.execPath,
      [
        '--import',
        preload,
        join(ROOT, 'scripts/release-deploy.mjs'),
        '--vite',
        viteStub,
        '--cf',
        cfStub,
        '--git',
        gitStub,
        ...args,
      ],
      {
        cwd: workingDir,
        env: {
          PATH: process.env.PATH,
          WORKERS_CI: '1',
          WORKERS_CI_BRANCH: 'release',
          WORKERS_CI_COMMIT_SHA: COMMIT,
          FAKE_RELEASE_HEAD: COMMIT,
          GIT_HEAD: COMMIT,
          GIT_REMOTE: COMMIT,
          GIT_STATUS: '',
          CLOUDFLARE_API_TOKEN: TOKEN,
          DISCORD_WEBHOOK_URL: WEBHOOK,
          ...files,
          ...env,
        },
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, stdout, stderr }),
    ),
  )
  return {
    ...result,
    output: result.stdout + result.stderr,
    calls: (await read(files.STUB_LOG))
      .split('\n')
      .filter(
        (line) =>
          line &&
          !/^((webhook|account)-in-env|bin=|ci-env=|built=)/u.test(line),
      ),
    bins: (await read(files.STUB_LOG))
      .split('\n')
      .filter((line) => line.startsWith('bin='))
      .map((line) => line.slice(4)),
    builtNames: (await read(files.STUB_LOG))
      .split('\n')
      .filter((line) => line.startsWith('built='))
      .map((line) => line.slice(6)),
    ciEnvLines: (await read(files.STUB_LOG))
      .split('\n')
      .filter((line) => line.startsWith('ci-env='))
      .map((line) => line.slice(7)),
    accountLines: (await read(files.STUB_LOG))
      .split('\n')
      .filter((line) => line.startsWith('account-in-env')),
    stubEnvLines: (await read(files.STUB_LOG))
      .split('\n')
      .filter((line) => line.startsWith('webhook-in-env')),
    posts: (await read(files.FAKE_POSTS))
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
    asked: (await read(files.FAKE_ASKED)).split('\n').filter(Boolean),
    github: (await read(files.FAKE_GITHUB)).split('\n').filter(Boolean),
    git: (await read(files.GIT_LOG)).split('\n').filter(Boolean),
  }
}

test('REL-AC14: Given Workers Builds building the release branch with a healthy site, When the script runs, Then the release tools are called in order, the checks run, nothing is told and it exits 0', async () => {
  const run = await release()
  expect(run.code).toBe(0)
  expectDeployCalls(run.calls, [DEPLOY])
  expect(run.calls.join(' ')).not.toMatch(
    /--config|wrangler|--remote|time-travel info/u,
  )
  expect(run.output).toContain('archive: 2 of 2 files to upload')
  for (const name of ASSETS)
    expect(run.output).toContain(`archive: uploaded ${name}`)
  expect(run.output).not.toContain('put-answer-not-for-the-log')
  expect(run.accountLines).toEqual(
    Array(10).fill(`account-in-env=${accountId}`),
  )
  expect(run.stubEnvLines).toEqual(Array(12).fill('webhook-in-env='))
  expect(run.asked.length).toBeGreaterThan(10)
  expect(run.posts).toEqual([])
  expect(run.output).toContain('the release is checked')
})

test.each([
  ['vite fails', { VITE_FAIL: 'yes' }, [BUILD_ASSETS]],
  [
    'the built Worker has the wrong name',
    { VITE_NAME: 'slide' },
    [BUILD_ASSETS],
  ],
  [
    'the assets dry run fails',
    { STUB_FAIL: 'dry-run-assets' },
    [BUILD_ASSETS, DRY_RUN],
  ],
  ['the main dry run fails', { STUB_FAIL: 'dry-run-main' }, PREPARE],
  ['vite writes no Build Output', { VITE_NO_OUTPUT: 'yes' }, [BUILD_ASSETS]],
  [
    'the Build Output holds no assets',
    { VITE_NO_ASSETS: 'yes' },
    [BUILD_ASSETS],
  ],
  [
    'the Worker bundle has no source maps',
    { VITE_NO_MAPS: 'yes' },
    [BUILD_ASSETS],
  ],
])(
  'REL-AC7: Given %s, When the script runs, Then prepare stops before D1 and posts one notice',
  async (_name, env, calls) => {
    const run = await release({ env })
    expect(run.code).toBe(1)
    expect(run.calls).toEqual(calls)
    expect(run.output).toContain('stopped at: prepare')
    expect(run.posts).toHaveLength(1)
    expect(run.posts[0].content).toContain(
      'Worker の build と deploy の dry-run',
    )
  },
)

test.each([
  [
    'production',
    'PUBLIC_ORIGIN',
    [BUILD_ASSETS, DRY_RUN, BUILD_MAIN],
    'https://slide.community',
    'https://local.invalid',
  ],
  [
    'service-assets',
    'ARCHIVE',
    [BUILD_ASSETS],
    'slide-service-asset-archive',
    'local-archive',
  ],
])(
  'REL-AC14: Given a local %s binding override, When the script runs, Then prepare stops and reports only the binding name',
  async (mode, binding, calls, original, override) => {
    const run = await release({ env: { VITE_ENV_OVERRIDE: mode } })
    expect(run.code).toBe(1)
    expect(run.calls).toEqual(calls)
    expect(run.output).toContain('stopped at: prepare')
    expect(run.output).toContain(
      `built env ${binding} differs from cloudflare.config.ts`,
    )
    expect(run.posts).toHaveLength(1)
    for (const value of [original, override]) {
      expect(run.output).not.toContain(value)
      expect(JSON.stringify(run.posts)).not.toContain(value)
    }
  },
)

test('REL-AC14: Given an extra built binding, When the script runs, Then prepare stops and names the unexpected binding', async () => {
  const run = await release({ env: { VITE_EXTRA_BINDING: 'service-assets' } })
  expect(run.code).toBe(1)
  expect(run.calls).toEqual([BUILD_ASSETS])
  expect(run.output).toContain('stopped at: prepare')
  expect(run.output).toContain(
    'built env has LOCAL_ONLY, which cloudflare.config.ts does not',
  )
  expect(run.output).not.toContain('local-only-value')
  expect(run.posts).toHaveLength(1)
})

test('REL-AC7: Given every put to the archive fails with an answer on its standard output, When the script runs, Then the answer is in the log next to the name of the file and the release stops at deploy', async () => {
  const run = await release({ env: { STUB_PUT_FAILS: 'yes' } })
  expect(run.code).toBe(1)
  expect(run.output).toContain('put-failure-answer')
  expect(run.output).toContain('archive: could not upload ')
  expect(run.output).not.toContain('archive: uploaded ')
  expect(run.output).toContain('stopped at: deploy')
  expect(run.posts).toHaveLength(1)
}, 60_000)

test('REL-AC7: Given get-bookmark fails, When the script runs, Then it stops at record before migrations', async () => {
  const run = await release({ env: { STUB_FAIL: 'd1 time-travel' } })
  expect(run.code).toBe(1)
  expect(run.calls).toEqual([...PREPARE, RECORD])
  expect(run.output).toContain('stopped at: record')
  expect(run.posts).toHaveLength(1)
  expect(run.posts[0].content).toContain('Time Travel の位置の記録')
})

test.each([
  ['deploy-assets', []],
  ['deploy-main', [DEPLOY]],
])(
  'REL-AC7: Given %s fails, When the script runs, Then it stops at deploy before checks',
  async (failure, remaining) => {
    const run = await release({ env: { STUB_FAIL: failure } })
    expect(run.code).toBe(1)
    expectDeployCalls(run.calls, remaining)
    expect(run.asked).toEqual([])
    expect(run.output).toContain('stopped at: deploy')
    expect(run.posts).toHaveLength(1)
    expect(run.posts[0].content).toContain('Worker の deploy')
  },
)

test('REL-AC7: Given the migrations fail, When the script runs, Then neither Worker is deployed, one notice is posted and it exits 1', async () => {
  const run = await release({ env: { STUB_FAIL: 'd1 migrations' } })
  expect(run.code).toBe(1)
  expect(run.calls).toEqual([...PREPARE, RECORD, MIGRATE])
  expect(run.output).toContain('stopped at: migrate')
  expect(run.asked).toEqual([])
  expect(run.posts).toHaveLength(1)
  expect(run.posts[0].content).toContain('反映が途中で止まりました')
  expect(run.posts[0].content).toContain('migration の適用')
})

test('REL-AC8: Given a page fails after the deploy, When the script runs, Then it exits 1 and the notice names that check', async () => {
  const run = await release({ env: { FAKE_BAD: '/help' } })
  expect(run.code).toBe(1)
  expectDeployCalls(run.calls, [DEPLOY])
  expect(run.posts).toHaveLength(1)
  expect(run.posts[0].content).toContain('反映の後の確認に失敗しました')
  expect(run.posts[0].content).toContain('確認: help')
  expect(run.output).toContain('failed  help: status 500')
})

test('REL-AC7: Given no webhook is set, When a step fails, Then nothing is posted, the log says so and the exit code is still 1', async () => {
  const run = await release({
    env: { DISCORD_WEBHOOK_URL: '', STUB_FAIL: 'deploy-main' },
  })
  expect(run.code).toBe(1)
  expect(run.posts).toEqual([])
  expect(run.output).toContain('no usable Discord webhook')
})

test('REL-AC7: Given a webhook and a token, When the script runs and fails, Then neither appears in the output and no release tool receives the webhook', async () => {
  const run = await release({ env: { STUB_FAIL: 'deploy-main' } })
  expect(run.output).not.toContain(WEBHOOK)
  expect(run.output).not.toContain('abcdefghijklmnopqrstuvwxyz0123')
  expect(run.output).not.toContain(TOKEN)
  expect(run.output).toContain('token [redacted]')
  expect(run.calls[0]).toBe(BUILD_ASSETS)
  expect(run.calls.at(-1)).toBe(DEPLOY)
  expect(run.stubEnvLines).toHaveLength(run.calls.length)
  expect(run.stubEnvLines.every((line) => line === 'webhook-in-env=')).toBe(
    true,
  )
  expect(JSON.stringify(run.posts)).not.toContain(TOKEN)
})

test('REL-AC14: Given the vite binary is missing, When the script runs, Then it stops at the first step with exit 1 and tells Discord', async () => {
  const run = await release({ args: ['--vite', join(dir, 'absent')] })
  expect(run.code).toBe(1)
  expect(run.posts).toHaveLength(1)
  expect(run.calls).toEqual([])
  expect(run.output).toContain('stopped at: prepare')
  expect(run.posts[0].content).toContain('Worker の build と deploy の dry-run')
})

test.each([
  ['outside Workers Builds', { WORKERS_CI: '' }],
  ['a build of the main branch', { WORKERS_CI_BRANCH: 'main' }],
  ['a build of a preview branch', { WORKERS_CI_BRANCH: 'feat/x' }],
])(
  'REL-AC10: Given %s, When the script runs, Then it refuses with exit 2 before running any release tool, checking or posting',
  async (_name, env) => {
    const run = await release({ env })
    expect(run.code).toBe(2)
    expect(run.calls).toEqual([])
    expect(run.asked).toEqual([])
    expect(run.posts).toEqual([])
    expect(run.output).toContain('refused')
  },
)

test('REL-AC12: Given the flag and a clean checkout that is the pushed release, When the script runs outside Workers Builds, Then it goes on with HEAD as the commit', async () => {
  const run = await release({
    env: { WORKERS_CI: '', WORKERS_CI_BRANCH: '', WORKERS_CI_COMMIT_SHA: '' },
    args: ['--allow-outside-ci'],
  })
  expect(run.code).toBe(0)
  expect(run.git).toEqual([
    'rev-parse HEAD',
    'status --porcelain',
    'ls-remote origin refs/heads/release',
  ])
  expect(run.github).toEqual([])
})

test.each([
  ['changes are not committed', { GIT_STATUS: ' M src/a.ts\n' }],
  ['HEAD is not the pushed release', { GIT_REMOTE: 'b'.repeat(40) }],
])(
  'REL-AC12: Given the flag and %s, When the script runs outside Workers Builds, Then it refuses with exit 2 before running any release tool',
  async (_name, env) => {
    const run = await release({
      env: { WORKERS_CI: '', WORKERS_CI_COMMIT_SHA: '', ...env },
      args: ['--allow-outside-ci'],
    })
    expect(run.code).toBe(2)
    expect(run.calls).toEqual([])
    expect(run.asked).toEqual([])
    expect(run.output).toContain('refused')
  },
)

test('REL-AC10: Given the flag in a Workers Builds build of another branch, When the script runs, Then it still refuses', async () => {
  const run = await release({
    env: { WORKERS_CI_BRANCH: 'main' },
    args: ['--allow-outside-ci'],
  })
  expect(run.code).toBe(2)
  expect(run.calls).toEqual([])
})

test('REL-AC11: Given a retried build of an old commit, When the script runs, Then it refuses with exit 2 before running any release tool', async () => {
  const run = await release({ env: { FAKE_RELEASE_HEAD: 'b'.repeat(40) } })
  expect(run.code).toBe(2)
  expect(run.calls).toEqual([])
  expect(run.output).toContain('latest commit of release')
})

test('REL-AC11: Given the commit is not on main, When the script runs, Then it refuses with exit 2 before running any release tool', async () => {
  const run = await release({ env: { FAKE_COMPARE: 'diverged' } })
  expect(run.code).toBe(2)
  expect(run.calls).toEqual([])
})

test('REL-AC11: Given GitHub cannot be reached from the build, When the script runs, Then it goes on and says what it did not check', async () => {
  const run = await release({ env: { FAKE_GITHUB_DOWN: '1' } })
  expect(run.code).toBe(0)
  expect(run.output).toContain('note: the head of release was not checked')
})

test.each([['not-a-sha'], ['']])(
  'REL-AC11: Given the commit built is %j, When the script runs, Then it refuses',
  async (sha) => {
    const run = await release({ env: { WORKERS_CI_COMMIT_SHA: sha } })
    expect(run.code).toBe(2)
    expect(run.calls).toEqual([])
  },
)

test.each([
  ['an unknown argument', ['stray']],
  ['an origin that is not an origin', ['--site', 'https://slide.community/x']],
  ['an http origin', ['--admin-origin', 'http://admin.slide.community']],
])(
  'REL-AC9: Given %s, When the script runs, Then it exits 2 and runs nothing',
  async (_name, args) => {
    const run = await release({ args })
    expect(run.code).toBe(2)
    expect(run.calls).toEqual([])
  },
)

test.each([
  [
    'no DB binding',
    'cloudflare.config.ts has no D1 database id for the DB binding',
  ],
  ['no config file', 'could not read cloudflare.config.ts'],
])(
  'REL-AC9: Given %s, When the script runs, Then it refuses before any tool or request',
  async (scenario, message) => {
    const workingDir = await mkdtemp(join(dir, 'config-'))
    await symlink(
      join(ROOT, 'node_modules'),
      join(workingDir, 'node_modules'),
      'dir',
    )
    if (scenario === 'no DB binding') {
      const config = await readFile(join(cwd, 'cloudflare.config.ts'), 'utf8')
      await writeFile(
        join(workingDir, 'cloudflare.config.ts'),
        config.replace(/DB: bindings\.d1\(\{[^}]*\}\),/u, ''),
      )
    }
    const run = await release({ workingDir })
    expect(run.code).toBe(2)
    expect(run.output).toContain(`refused: ${message}`)
    expect(run.calls).toEqual([])
    expect(run.git).toEqual([])
    expect(run.github).toEqual([])
    expect(run.asked).toEqual([])
    expect(run.posts).toEqual([])
  },
)

test('REL-AC9: Given origins are passed, When the script runs, Then the checks ask those origins and not the ones of cloudflare.config.ts', async () => {
  const run = await release({
    args: [
      '--site',
      'https://slide.example',
      '--admin-origin',
      'https://admin.slide.example',
    ],
  })
  const hosts = new Set(run.asked.map((url) => new URL(url).host))
  expect(hosts.has('slide.example')).toBe(true)
  expect(hosts.has('admin.slide.example')).toBe(true)
  expect(hosts.has('slide.community')).toBe(false)
})

test('REL-AC8: Given the checks are run by hand against healthy origins, When the script runs, Then it prints every check and exits 0', async () => {
  const run = await handCheck([])
  expect(run.code).toBe(0)
  expect(run.output).toContain('ok      top page: status 200')
  expect(run.output).not.toContain('failed')
})

test('REL-AC8: Given a page fails, When the checks are run by hand, Then the failed item is named and the exit code is 1', async () => {
  const run = await handCheck([], { FAKE_BAD: '/login' })
  expect(run.code).toBe(1)
  expect(run.output).toContain('failed: login')
})

test.each([
  ['an origin that is not an origin', ['--site', 'slide.community']],
  ['an unknown argument', ['stray']],
  ['the deploy script flag', ['--allow-outside-ci']],
])(
  'REL-AC9: Given %s, When the checks are run by hand, Then it exits 2 and asks nothing',
  async (_name, args) => {
    const run = await handCheck(args)
    expect(run.code).toBe(2)
    expect(run.asked).toEqual([])
  },
)

/** Runs the hand-run check with the same fake fetch as the deploy tests. */
async function handCheck(args, env = {}) {
  const asked = join(dir, `hand-asked-${Math.random()}.log`)
  const result = await new Promise((resolve) =>
    execFile(
      process.execPath,
      [
        '--import',
        preload,
        join(ROOT, 'scripts/post-deploy-check.mjs'),
        ...args,
      ],
      {
        cwd,
        env: {
          PATH: process.env.PATH,
          FAKE_POSTS: join(dir, 'unused.log'),
          FAKE_ASKED: asked,
          ...env,
        },
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? error.code : 0, output: stdout + stderr }),
    ),
  )
  const seen = await readFile(asked, 'utf8').catch(() => '')
  return { ...result, asked: seen.split('\n').filter(Boolean) }
}

test('REL-AC14: Given Workers Builds target overrides, When the script runs, Then only assets Worker children omit them', async () => {
  const result = await release({
    env: {
      CHECK_BUILD_TARGET: 'yes',
      WRANGLER_CI_OVERRIDE_NAME: 'slide',
      WRANGLER_CI_MATCH_TAG: 'app-tag',
      CLOUDFLARE_CI_OVERRIDE_WORKER_NAME: 'slide',
      CLOUDFLARE_CI_MATCH_WORKER_TAG: 'app-tag',
    },
  })
  expect(result.code).toBe(0)
  // Both Workers are built and dry-run first; the deploys put back what was
  // checked, so no vite call comes after the database is touched.
  expect(result.bins).toEqual([
    'vite-stub',
    'cf-stub',
    'vite-stub',
    ...Array(9).fill('cf-stub'),
  ])
  const main = 'slide/app-tag/slide/app-tag'
  expect(result.ciEnvLines).toEqual([
    '///',
    '///',
    main,
    main,
    ...Array(6).fill(main),
    '///',
    main,
  ])
  // Each cf deploy and dry run saw the Build Output of the Worker it is for.
  expect(result.builtNames).toEqual([
    'slide-service-assets',
    'slide',
    'slide-service-assets',
    'slide',
  ])
  expect(result.accountLines).toEqual(
    Array(10).fill(`account-in-env=${accountId}`),
  )
})
