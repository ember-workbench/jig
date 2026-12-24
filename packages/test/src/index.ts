import { render, type TestContext } from '@ember/test-helpers'
import { setupRenderingTest } from 'ember-qunit'
import { module, test } from 'qunit'
import { waitFor } from '@switchyard-ts/core'
import { buildRegistry, installNetworkGuard, Stage } from '@jig-ts/core'
import type { RegisteredStory, Registry, StoryModule, StorySetup } from '@jig-ts/core'
import { StoryRunner, storyViewFor } from '@jig-ts/ember'
import type { JigPlugin } from '@jig-ts/ember'

const plainClock = {
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export interface StoryResult {
  name: string
  /** The story rendered, and its play function (if it has one) passed. */
  ok: boolean
  /** Why it failed. */
  error?: string
}

/** Whether the story is at its end: it is ready with nothing to play, or it played, or it failed. */
const atEnd = (m: StoryRunner['machine']) =>
  (m.matches(Stage.Ready) && !m.shouldPlay) || m.matches(Stage.Played) || m.matches(Stage.Failed)

/**
 * Puts one story on the stage and waits for its end: ready (played, if it has a play
 * function) or failed. The runner's view must be rendered: `render(storyViewFor(runner))`.
 */
export async function runStory(
  runner: StoryRunner,
  name: string,
  { timeout = 10_000 }: { timeout?: number } = {},
): Promise<StoryResult> {
  runner.show(name)
  const { machine } = runner
  try {
    // A plain clock: the Ember one holds a test waiter until the timeout, and the story's
    // own settle step would wait for it.
    await waitFor(machine, atEnd, { timeout, clock: plainClock })
  } catch {
    return { name, ok: false, error: `The story did not finish in ${timeout} ms.` }
  }
  return machine.matches(Stage.Failed)
    ? { name, ok: false, error: machine.error || 'The story failed.' }
    : { name, ok: true }
}

export interface StoryTestsOptions {
  /** `import.meta.glob('../app/**\/*.story.{gts,md}', { eager: true })`. */
  stories: Record<string, unknown>
  /** The same plugins as on the Jig page, for example `harnessed()`. */
  plugins?: JigPlugin[]
  /** Setup functions that run before each story, as on the Jig page. */
  setup?: StorySetup[]
  /** Components that wrap every story, as on the Jig page. */
  decorators?: unknown[]
  /** Mocks for every story, as on the Jig page (`harnessedMocks()`). */
  mocks?: readonly unknown[]
  /** What a story must not reach. A request that matches fails the story's test. */
  block?: (string | RegExp)[]
  /** The name of the QUnit module. */
  module?: string
  /** Milliseconds that one story can take. */
  timeout?: number
}

const isSkipped = (story: RegisteredStory) =>
  (story.module.story.parameters?.['test'] as { skip?: boolean } | undefined)?.skip

/** Fills `blocked` with each request that `block` matches. Returns the function that stops it. */
function guardNetwork(block: StoryTestsOptions['block'], blocked: string[]) {
  if (!block?.length) return undefined
  return installNetworkGuard({
    block,
    onBlocked: (method, url) => blocked.push(`${method} ${url}`),
  })
}

/** The runner of one story test. It fills `blocked` too. */
function makeRunner(
  { owner }: TestContext,
  registry: Registry,
  options: StoryTestsOptions,
  blocked: string[],
): StoryRunner {
  return new StoryRunner({
    owner,
    registry,
    // A request that no mock answers (`harnessedMocks()`) is blocked, as for the guard.
    report: message => {
      if (message.type === 'blocked') blocked.push(`${message.method} ${message.url}`)
    },
    plugins: options.plugins ?? [],
    setup: options.setup ?? [],
    decorators: options.decorators ?? [],
    mocks: options.mocks ?? [],
  })
}

/**
 * Makes one QUnit test for each story: it renders the story and runs its play function. The
 * test fails when the story fails, or when it sends a request that `block` matches.
 */
export function jigStoryTests(options: StoryTestsOptions): void {
  const registry = buildRegistry(options.stories as Record<string, StoryModule>)

  module(options.module ?? 'Jig stories', function (hooks) {
    setupRenderingTest(hooks)

    for (const story of registry.all()) {
      const define = isSkipped(story) ? test.skip : test

      define(story.name, async function (this: TestContext, assert) {
        const blocked: string[] = []
        const restore = guardNetwork(options.block, blocked)
        const runner = makeRunner(this, registry, options, blocked)
        try {
          await render(storyViewFor(runner))
          const result = await runStory(runner, story.name, { timeout: options.timeout })
          assert.true(result.ok, result.error ?? 'the story rendered, and its play function passed')
          assert.deepEqual(blocked, [], 'the story mocks every request it sends')
          await runner.clear()
        } finally {
          runner.machine.stop()
          restore?.()
        }
      })
    }
  })
}
