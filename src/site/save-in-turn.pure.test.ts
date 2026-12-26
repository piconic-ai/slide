import { expect, test } from 'vitest'
import { savingInTurn } from './save-in-turn'

/** A place to save to that answers when it is told to. */
function slowly(first = 'a') {
  const sent: string[] = []
  const refused: string[] = []
  const answers: ((ok: boolean) => void)[] = []
  const { choose, leave } = savingInTurn(
    first,
    (choice) => {
      sent.push(choice)
      return new Promise<boolean>((resolve) => answers.push(resolve))
    },
    (kept) => refused.push(kept),
  )
  const answer = async (ok: boolean) => {
    answers.shift()!(ok)
    // The next one is sent once the answer has been read.
    for (let n = 0; n < 5; n++) await Promise.resolve()
  }
  return { sent, refused, choose, leave, answer }
}

test('Given a choice, When it is made, Then it is saved once', async () => {
  const { sent, refused, choose, answer } = slowly()
  void choose('b')
  await answer(true)
  void choose('b')
  expect(sent).toEqual(['b'])
  expect(refused).toEqual([])
})

test('Given a save on its way, When three more choices are made, Then only the last of them is saved after it', async () => {
  const { sent, choose, answer } = slowly()
  for (const choice of ['b', 'c', 'd', 'e']) void choose(choice)
  expect(sent).toEqual(['b'])
  await answer(true)
  expect(sent).toEqual(['b', 'e'])
  await answer(true)
  expect(sent).toEqual(['b', 'e'])
})

test('Given a save on its way, When the choice goes back to what was kept before, Then that is saved after it', async () => {
  const { sent, choose, answer } = slowly()
  void choose('b')
  void choose('a')
  await answer(true)
  expect(sent).toEqual(['b', 'a'])
})

test('Given a choice that is refused, When the answer comes, Then what is still kept is told, and the same choice can be made again', async () => {
  const { sent, refused, choose, answer } = slowly()
  void choose('b')
  await answer(false)
  expect(refused).toEqual(['a'])
  void choose('b')
  expect(sent).toEqual(['b', 'b'])
  await answer(true)
  void choose('c')
  await answer(false)
  expect(refused).toEqual(['a', 'b'])
})

test('Given a refused choice, When another was made before the answer, Then that one is tried, and nothing is told', async () => {
  const { sent, refused, choose, answer } = slowly()
  void choose('b')
  void choose('c')
  await answer(false)
  expect(sent).toEqual(['b', 'c'])
  await answer(true)
  expect(refused).toEqual([])
})

test('Given a save on its way, When the page is left with another choice waiting, Then that one goes at once', () => {
  const { sent, choose, leave } = slowly()
  void choose('b')
  void choose('c')
  leave()
  expect(sent).toEqual(['b', 'c'])
})

test('Given nothing that waits, When the page is left, Then nothing more goes', async () => {
  const { sent, choose, leave, answer } = slowly()
  leave()
  void choose('b')
  leave()
  await answer(true)
  leave()
  expect(sent).toEqual(['b'])
})
