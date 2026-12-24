// The QUnit side of Jig, with a QUnit that only records: a failing story must fail its test,
// and a real QUnit run cannot show that. The stage machine and the network guard are real.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Canvas } from '@jig-ts/core'
import type { CanvasMessage, Registry, StoryModule } from '@jig-ts/core'
import type { StoryTestsOptions } from '../src/index'

type Body = (this: { owner: object }, assert: object) => Promise<void>

const seen = vi.hoisted(() => ({
  log: [] as string[],
  modules: [] as string[],
  tests: [] as { name: string; skipped: boolean; body: unknown }[],
  runners: [] as { options: Record<string, unknown>; stopped: () => boolean }[],
  renderError: undefined as Error | undefined,
}))

vi.mock('ember-qunit', () => ({ setupRenderingTest: () => seen.log.push('setup rendering') }))
vi.mock('@ember/test-helpers', () => ({
  render: async (view: unknown) => {
    seen.log.push(`render ${String(view)}`)
    if (seen.renderError) throw seen.renderError
  },
}))
vi.mock('qunit', () => {
  const add = (skipped: boolean) => (name: string, body: unknown) =>
    void seen.tests.push({ name, skipped, body })
  return {
    module: (name: string, body: (hooks: object) => void) => {
      seen.modules.push(name)
      body({})
    },
    test: Object.assign(add(false), { skip: add(true) }),
  }
})
vi.mock('@jig-ts/ember', () => ({ StoryRunner: FakeRunner, storyViewFor: () => 'the view' }))

interface FakeOptions {
  owner: object
  registry: Registry
  report?: (message: CanvasMessage) => void
}

/** The runner without Ember: it runs the setup and the play function of a story. */
class FakeRunner {
  readonly machine: Canvas
  #name = ''

  constructor(options: FakeOptions) {
    const story = () => options.registry.get(this.#name)!.module.story
    this.machine = new Canvas({
      load: name => void (this.#name = name),
      mock: async () => {
        for (const setup of [story().setup ?? []].flat()) await setup({} as never)
      },
      render: () => {},
      play: async () => void (await story().play!({} as never)),
      hasPlay: () => Boolean(story().play),
      report: message => options.report?.(message),
    }).start()
    seen.runners.push({
      options: options as never,
      stopped: () => this.machine.status === 'stopped',
    })
  }

  show(name: string): void {
    this.machine.show(name)
  }

  async clear(): Promise<void> {
    seen.log.push('clear')
  }
}

// After the class: the mock of `@jig-ts/ember` gives it.
const { jigStoryTests, runStory } = await import('../src/index')

const story = (name: string, more: object = {}): StoryModule =>
  ({ story: { name, ...more }, template: {} }) as unknown as StoryModule

const define = (stories: StoryModule[], options: Partial<StoryTestsOptions> = {}) =>
  jigStoryTests({ stories: Object.fromEntries(stories.map((s, i) => [`${i}.gts`, s])), ...options })

/** Runs the only test, and gives what it asserted. */
async function run(owner: object = {}) {
  const asserted: { ok: boolean; blocked: string[]; message: string } = {
    ok: false,
    blocked: [],
    message: '',
  }
  const assert = {
    true: (ok: boolean, message: string) => Object.assign(asserted, { ok, message }),
    deepEqual: (blocked: string[]) => Object.assign(asserted, { blocked }),
  }
  await (seen.tests[0]!.body as Body).call({ owner }, assert)
  return asserted
}

beforeEach(() => {
  seen.log.length = 0
  seen.modules.length = 0
  seen.tests.length = 0
  seen.runners.length = 0
  seen.renderError = undefined
})

describe('jigStoryTests', () => {
  it('makes one test for each story, and skips a story that opts out', () => {
    define([
      story('A/One'),
      story('A/Three', { parameters: {} }),
      story('A/Two', { parameters: { test: { skip: true } } }),
    ])
    expect(seen.modules).toEqual(['Jig stories'])
    expect(seen.log).toEqual(['setup rendering'])
    expect(seen.tests.map(({ name, skipped }) => [name, skipped])).toEqual([
      ['A/One', false],
      ['A/Three', false],
      ['A/Two', true],
    ])
    define([story('A/One')], { module: 'My stories' })
    expect(seen.modules).toEqual(['Jig stories', 'My stories'])
  })

  it('passes a story that renders and plays, then clears it and stops the machine', async () => {
    const play = vi.fn()
    define([story('A', { play })])
    expect(await run()).toEqual({
      ok: true,
      blocked: [],
      message: 'the story rendered, and its play function passed',
    })
    expect(play).toHaveBeenCalledOnce()
    expect(seen.log).toEqual(['setup rendering', 'render the view', 'clear'])
    expect(seen.runners[0]!.stopped()).toBe(true)
  })

  it('gives the runner the owner of the test and the options of the Jig page', async () => {
    const owner = {}
    const page = { plugins: [{}], setup: [() => {}], decorators: [{}], mocks: [{}] } as never
    define([story('A')], page)
    await run(owner)
    expect(seen.runners[0]!.options['owner']).toBe(owner)
    expect(seen.runners[0]!.options).toMatchObject(page)
    seen.tests.length = 0
    define([story('A')])
    await run()
    expect(seen.runners[1]!.options).toMatchObject({
      plugins: [],
      setup: [],
      decorators: [],
      mocks: [],
    })
  })

  it('fails a story that throws, with its reason', async () => {
    const play = () => {
      throw new Error('expected 5, saw 1')
    }
    define([story('A', { play })])
    expect(await run()).toMatchObject({ ok: false, message: 'expected 5, saw 1' })
    expect(seen.log.at(-1)).toBe('clear')
  })

  it('fails a story that takes longer than the timeout', async () => {
    define([story('A', { play: () => new Promise(() => {}) })], { timeout: 20 })
    expect(await run()).toMatchObject({
      ok: false,
      message: 'The story did not finish in 20 ms.',
    })
  })

  it('reports the requests that `block` matches, and puts the native fetch back', async () => {
    const native = globalThis.fetch
    const play = async () => void (await fetch('http://api.test/things', { method: 'post' }))
    define([story('A', { play })], { block: ['http://api.test'] })
    expect((await run()).blocked).toEqual(['POST http://api.test/things'])
    expect(globalThis.fetch).toBe(native)
  })

  it('reports the requests that the runner blocks, and no other message', async () => {
    const during: unknown[] = []
    const play = () => {
      const report = seen.runners[0]!.options['report'] as (message: CanvasMessage) => void
      report({ type: 'blocked', method: 'GET', url: '/api/x' })
      during.push(globalThis.fetch)
    }
    const native = globalThis.fetch
    define([story('A', { play })], { block: [] })
    expect((await run()).blocked).toEqual(['GET /api/x'])
    expect(during).toEqual([native])
  })

  it('stops the machine and puts fetch back when the render throws', async () => {
    const native = globalThis.fetch
    seen.renderError = new Error('no template')
    define([story('A')], { block: ['http://api.test'] })
    await expect(run()).rejects.toThrow('no template')
    expect(seen.runners[0]!.stopped()).toBe(true)
    expect(globalThis.fetch).toBe(native)
  })
})

describe('runStory', () => {
  const runner = (module: StoryModule) =>
    new FakeRunner({
      owner: {},
      registry: { names: ['A'], get: () => ({ name: 'A', file: 'a', module }), all: () => [] },
    }) as never

  it('gives a reason for a story that fails with an empty message', async () => {
    const play = () => {
      throw new Error()
    }
    expect(await runStory(runner(story('A', { play })), 'A')).toEqual({
      name: 'A',
      ok: false,
      error: 'The story failed.',
    })
  })

  it('waits for the end of the play function', async () => {
    let done = false
    const play = async () => {
      await new Promise(resolve => setTimeout(resolve, 20))
      done = true
    }
    expect(await runStory(runner(story('A', { play })), 'A')).toEqual({ name: 'A', ok: true })
    expect(done).toBe(true)
  })
})
