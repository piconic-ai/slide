import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkOutput, writeCopy } from './db-export-remote-write.mjs'

// These write real files in a folder of their own; nothing is sent anywhere.

const leave = ['auth_user', 'mail_outbox']
const clean = "CREATE TABLE decks (id TEXT);\nINSERT INTO decks VALUES ('a');\n"
let dir

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'slide-remote-write-'))
})
afterAll(() => rm(dir, { recursive: true, force: true }))

describe('writeCopy', () => {
  it('Given a clean copy, When written, Then the file holds it and only its owner may read it', async () => {
    const output = join(dir, 'clean.sql')
    writeCopy(output, clean, leave)
    expect(await readFile(output, 'utf8')).toBe(clean)
    expect((await stat(output)).mode & 0o777).toBe(0o600)
  })

  it('Given a copy that holds a table to leave out, When written, Then it throws, names the table and no file is made', () => {
    const output = join(dir, 'dirty.sql')
    const sql = `${clean}INSERT INTO auth_user VALUES ('x');\n`
    expect(() => writeCopy(output, sql, leave)).toThrow(/auth_user/)
    expect(existsSync(output)).toBe(false)
  })

  it('Given an empty export, When written, Then it throws and no file is made', () => {
    const output = join(dir, 'empty.sql')
    expect(() => writeCopy(output, ' \n', leave)).toThrow(/empty/)
    expect(existsSync(output)).toBe(false)
  })

  it('Given a file that is there already, When written, Then it throws and the file is untouched', async () => {
    const output = join(dir, 'there.sql')
    await writeFile(output, 'mine')
    expect(() => writeCopy(output, clean, leave)).toThrow(/EEXIST/)
    expect(await readFile(output, 'utf8')).toBe('mine')
  })

  it('Given a folder that is not there, When written, Then it throws and nothing is left behind', () => {
    const output = join(dir, 'missing', 'copy.sql')
    expect(() => writeCopy(output, clean, leave)).toThrow(/ENOENT/)
    expect(existsSync(output)).toBe(false)
  })
})

describe('checkOutput', () => {
  it('Given a new file in a folder that is there, When checked, Then it passes', () => {
    expect(() => checkOutput(join(dir, 'new.sql'))).not.toThrow()
  })

  it('Given a file that is there already, When checked, Then it throws before anything is asked of production', async () => {
    const output = join(dir, 'taken.sql')
    await writeFile(output, 'mine')
    expect(() => checkOutput(output)).toThrow(/exists already/)
  })

  it('Given a folder that is not there, When checked, Then it throws naming the folder', () => {
    expect(() => checkOutput(join(dir, 'nope', 'copy.sql'))).toThrow(/nope/)
  })
})
