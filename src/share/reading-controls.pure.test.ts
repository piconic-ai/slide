import { expect, it, vi } from 'vitest'
import {
  createControlsAutoHide,
  type ControlsTimerPort,
} from './reading-controls'
import { CONTROLS_AUTO_HIDE_MS } from './reading-screen'

function setup(delay?: number) {
  let now = 0
  const pending = new Set<{ due: number; callback: () => void }>()
  const delays: number[] = []
  const cancelled = vi.fn()
  const port: ControlsTimerPort = {
    after(delay, callback) {
      delays.push(delay)
      const task = { due: now + delay, callback }
      pending.add(task)
      return () => {
        cancelled()
        pending.delete(task)
      }
    },
  }
  function advance(ms: number) {
    now += ms
    for (const task of pending) {
      if (task.due <= now) {
        pending.delete(task)
        task.callback()
      }
    }
  }
  const hide = vi.fn()
  return {
    timer: createControlsAutoHide(port, hide, delay),
    hide,
    advance,
    cancelled,
    delays,
  }
}

it('F49-AC23: Given an armed timer When 3000 milliseconds elapse Then it hides controls exactly once', () => {
  const { timer, advance, hide } = setup()
  timer.arm()
  advance(2999)
  expect(hide).not.toHaveBeenCalled()
  advance(1)
  expect(hide).toHaveBeenCalledTimes(1)
  advance(3000)
  expect(hide).toHaveBeenCalledTimes(1)
})

it('F49-AC24: Given an armed timer When it is armed again Then only the new deadline hides controls', () => {
  const { timer, advance, hide, cancelled } = setup(100)
  timer.arm()
  advance(40)
  timer.arm()
  expect(cancelled).toHaveBeenCalledTimes(1)
  advance(99)
  expect(hide).not.toHaveBeenCalled()
  advance(1)
  expect(hide).toHaveBeenCalledTimes(1)
})

it('F49-AC23: Given an armed timer When cancelled Then controls stay visible past the deadline', () => {
  const { timer, advance, hide, cancelled } = setup()
  timer.arm()
  timer.cancel()
  advance(3000)
  expect(cancelled).toHaveBeenCalledTimes(1)
  expect(hide).not.toHaveBeenCalled()
})

it('F49-AC23: Given an idle timer When cancelled Then nothing is scheduled, cancelled or hidden', () => {
  const { timer, advance, hide, cancelled, delays } = setup()
  timer.cancel()
  advance(3000)
  expect(delays).toEqual([])
  expect(cancelled).not.toHaveBeenCalled()
  expect(hide).not.toHaveBeenCalled()
})

it('F49-AC24: Given a timer that already hid controls When cancelled Then no cancellation or second hide occurs', () => {
  const { timer, advance, hide, cancelled } = setup()
  timer.arm()
  advance(3000)
  timer.cancel()
  advance(3000)
  expect(cancelled).not.toHaveBeenCalled()
  expect(hide).toHaveBeenCalledTimes(1)
})

it('F49-AC23: Given no explicit delay When armed Then the timer uses CONTROLS_AUTO_HIDE_MS', () => {
  const { timer, delays } = setup()
  timer.arm()
  expect(delays).toEqual([CONTROLS_AUTO_HIDE_MS])
})
