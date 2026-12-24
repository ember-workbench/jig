import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { snapshot } from '../src/index'

interface Story {
  skip?: boolean
  phase?: string
  error?: string | null
  color?: number[]
}

const state = vi.hoisted(() => ({
  names: [] as string[],
  stories: {} as Record<string, unknown>,
  gone: [] as string[],
  closed: 0,
  serverClosed: 0,
  viewport: undefined as unknown,
  waits: [] as unknown[],
  noBrowser: false,
}))

vi.mock('playwright', () => ({
  chromium: {
    launch: async () => {
      if (state.noBrowser) throw new Error('no browser')
      return {
        newPage: async (options: unknown) => {
          state.viewport = options
          return makePage()
        },
        close: async () => {
          state.closed += 1
        },
      }
    },
  },
}))
vi.mock('../src/server.js', () => ({
  serve: async () => ({
    url: 'http://127.0.0.1:1/',
    server: {
      close: () => {
        state.serverClosed += 1
      },
    },
  }),
}))

const png = (color: number[]): Buffer => {
  const image = new PNG({ width: 4, height: 4 })
  for (let at = 0; at < image.data.length; at += 4) image.data.set([...color, 255], at)
  return PNG.sync.write(image)
}

function makePage() {
  let current: Story = {}
  return {
    goto: async (url: string) => {
      const story = decodeURIComponent(/story=(.*)$/.exec(url)?.[1] ?? '')
      state.gone.push(story)
      current = (state.stories[story] as Story | undefined) ?? {}
    },
    screenshot: async () => png(current.color ?? [255, 0, 0]),
    locator: (selector: string) => ({
      waitFor: async (options?: unknown) => {
        state.waits.push([selector, options])
      },
      getAttribute: async (name: string) =>
        name === 'data-jig-snapshot' ? (current.skip ? 'skip' : null) : (current.phase ?? 'ready'),
      textContent: async () => (current.error === undefined ? 'Boom' : current.error),
      evaluateAll: async (fn: (items: unknown[]) => unknown) =>
        fn(state.names.map(name => ({ getAttribute: () => name }))),
    }),
  }
}

afterEach(() => {
  state.names = []
  state.stories = {}
  state.gone = []
  state.closed = 0
  state.serverClosed = 0
  state.waits = []
  state.noBrowser = false
})

describe('snapshot', () => {
  it('adds, keeps, updates and reports each story, and closes the browser and the server', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jig-shot-'))
    state.names = ['UI/Add', 'UI/Same', 'UI/Change', 'UI/Skip', 'UI/Fail', 'UI/FailQuiet']
    state.stories = {
      'UI/Skip': { skip: true },
      'UI/Fail': { phase: 'failed' },
      'UI/FailQuiet': { phase: 'failed', error: null },
      'UI/Change': { color: [0, 0, 255] },
    }
    writeFileSync(join(dir, 'ui-same.png'), png([255, 0, 0]))
    writeFileSync(join(dir, 'ui-change.png'), png([255, 0, 0]))
    const seen: [string, unknown][] = []
    const report = await snapshot({
      dist: '/nowhere',
      dir,
      viewport: { width: 5, height: 6 },
      onResult: (story, result) => seen.push([story, result]),
    })
    expect(report).toEqual({
      added: ['UI/Add'],
      same: ['UI/Same'],
      updated: [],
      changed: ['UI/Change'],
      skipped: ['UI/Skip'],
      failed: ['UI/Fail', 'UI/FailQuiet'],
    })
    expect(seen).toEqual([
      ['UI/Add', { status: 'added' }],
      ['UI/Same', { status: 'same' }],
      [
        'UI/Change',
        {
          status: 'changed',
          ratio: 1,
          actual: join(dir, '.new', 'ui-change.png'),
          diff: join(dir, '.new', 'ui-change.diff.png'),
        },
      ],
      ['UI/Skip', { status: 'skipped' }],
      ['UI/Fail', { status: 'failed', error: 'Boom' }],
      ['UI/FailQuiet', { status: 'failed' }],
    ])
    expect(existsSync(join(dir, 'ui-add.png'))).toBe(true)
    expect(state.viewport).toEqual({ viewport: { width: 5, height: 6 } })
    expect(state.closed).toBe(1)
    expect(state.serverClosed).toBe(1)
    expect(state.waits).toContainEqual([
      'html[data-jig-phase="ready"], html[data-jig-phase="played"], html[data-jig-phase="failed"]',
      { state: 'attached', timeout: 15_000 },
    ])
  })

  it('takes only the stories that have every word of the filter, and passes the compare options', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jig-shot-'))
    state.names = ['UI/Button/Primary', 'UI/Button/Ghost', 'UI/Card']
    writeFileSync(join(dir, 'ui-button-primary.png'), png([0, 255, 0]))
    const report = await snapshot({
      dist: '/nowhere',
      dir,
      filter: ' button  PRIM ',
      update: true,
    })
    expect(state.gone.filter(Boolean)).toEqual(['UI/Button/Primary'])
    expect(report.updated).toEqual(['UI/Button/Primary'])
    expect(report.added).toEqual([])
  })

  it('closes the server when the browser does not start', async () => {
    state.noBrowser = true
    await expect(snapshot({ dist: '/nowhere' })).rejects.toThrow('no browser')
    expect(state.serverClosed).toBe(1)
  })

  it('writes to __screenshots__ by default, and closes the browser when a story throws', async () => {
    state.names = ['UI/A']
    state.stories = { 'UI/A': { color: [1, 2, 3] } }
    const before = process.cwd()
    const cwd = mkdtempSync(join(tmpdir(), 'jig-cwd-'))
    process.chdir(cwd)
    try {
      const report = await snapshot({ dist: '/nowhere' })
      expect(report.added).toEqual(['UI/A'])
      expect(existsSync(join(cwd, '__screenshots__', 'ui-a.png'))).toBe(true)
      state.names = ['UI/B']
      state.stories = {}
      await expect(
        snapshot({
          dist: '/nowhere',
          onResult: () => {
            throw new Error('stop')
          },
        }),
      ).rejects.toThrow('stop')
      expect(state.closed).toBe(2)
      expect(state.serverClosed).toBe(2)
    } finally {
      process.chdir(before)
    }
  })
})
