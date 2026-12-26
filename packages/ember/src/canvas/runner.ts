import { tracked } from '@glimmer/tracking'
import '@switchyard-ts/ember'
import { Canvas, normalizeArg, Stage } from '@jig-ts/core'
import type {
  Args,
  CanvasMessage,
  Globals,
  RegisteredStory,
  Registry,
  StageHooks,
  StoryContext,
  StorySetup,
} from '@jig-ts/core'
import { setActionSink } from '../actions.ts'
import { holding, settled } from '../settled.ts'
import type { JigPlugin, PlayContext } from '../plugin.ts'

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** What a step gives when another run replaced its play function. The new story is not broken. */
export class ReplacedError extends Error {}

/** One run of a play function. */
interface Play {
  /** The turn of the stage when it started: a different turn is another run. */
  readonly turn: number
  /** The function ended. A step that goes on has no `await`, so nothing reads its error. */
  ended: boolean
}

export interface RunnerOptions {
  owner: object
  registry: Registry
  /** Receives every report: the shell, or a test. */
  report?: (message: CanvasMessage) => void
  /** Setup functions that run before the setup of each story. */
  setup?: StorySetup[]
  /** Components that wrap every story, outermost first. */
  decorators?: unknown[]
  plugins?: JigPlugin[]
  /** Mocks for every story, for `harnessedMocks()` from `@jig-ts/harnessed/mock`. */
  mocks?: readonly unknown[]
}

/**
 * Puts stories on the stage, one at a time: it does the work of each phase of the `Canvas`
 * machine. `<StoryView @runner={{runner}} />` shows what it holds. The canvas iframe has one,
 * and each story test has one.
 */
export class StoryRunner implements StageHooks {
  /** The story that the view shows. */
  @tracked current: RegisteredStory | null = null
  /** Changes with each render, so that a story that is selected again starts new. */
  @tracked run = 0
  @tracked globals: Globals = {}
  /** Milliseconds to wait before each step of a play function: the showcase sets it. */
  pace = 0
  /** The element the story renders into. `<StoryView>` sets it. */
  element: HTMLElement | null = null

  readonly machine: Canvas
  readonly owner: object
  readonly registry: Registry
  readonly decorators: unknown[]
  readonly plugins: JigPlugin[]
  readonly mocks: readonly unknown[]

  #next: RegisteredStory | null = null
  #args: Args = {}
  #cleanups: (() => void | Promise<void>)[] = []
  #steps = 0
  /** Changes when the work on the stage is replaced: a setup or a play function sees that it is old. */
  #turn = 0
  readonly #setup: StorySetup[]
  readonly #report: (message: CanvasMessage) => void

  constructor({
    owner,
    registry,
    report,
    setup = [],
    decorators = [],
    plugins = [],
    mocks = [],
  }: RunnerOptions) {
    this.owner = owner
    this.registry = registry
    this.decorators = decorators
    this.plugins = plugins
    this.mocks = mocks
    this.#setup = setup
    this.#report = report ?? (() => {})
    this.machine = new Canvas(this).start()
  }

  /** The machine, read in a way that a template tracks. */
  get stage(): Canvas {
    void this.machine.state
    return this.machine
  }

  get failed(): boolean {
    return this.stage.matches(Stage.Failed)
  }

  /** The decorators of the current story: the global ones outside its own. */
  get wrappers(): unknown[] {
    return [...this.decorators, ...(this.current?.module.story.decorators ?? [])]
  }

  get context(): StoryContext {
    return {
      name: this.machine.story ?? '',
      args: this.#args,
      owner: this.owner,
      element: this.element ?? document.body,
    }
  }

  // ---- What the shell (or a test) asks for ---------------------------------------------------

  show(name: string, args: Args = {}): void {
    this.#args = args
    this.machine.show(name)
  }

  /** Writes new values to the props of the story on the stage. */
  setArgs(args: Args): void {
    this.#args = args
    const story = this.current ?? this.#next
    if (!story) return
    this.#apply(story)
    if (this.current)
      void this.#pluginArgs(story).catch(error => this.machine.crash(reasonOf(error)))
  }

  /** Removes the story, and runs the cleanup of its setup functions. */
  async clear(): Promise<void> {
    this.#turn++
    this.current = null
    await settled()
    setActionSink(undefined)
    const cleanups = this.#cleanups.reverse()
    this.#cleanups = []
    // Each one runs, so that no mock stays for the next story. The first error is the reason.
    const errors: unknown[] = []
    for (const cleanup of cleanups) {
      try {
        await cleanup()
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length) throw errors[0]
  }

  report(message: CanvasMessage): void {
    this.#report(message)
  }

  // ---- StageHooks ----------------------------------------------------------------------------

  load(name: string): Promise<void> {
    return holding(async () => {
      const cleared = this.clear()
      const turn = this.#turn
      await cleared
      // Another story came during the cleanup: it is the next one.
      if (turn !== this.#turn) return
      const story = this.registry.get(name)
      if (!story) throw new Error(`There is no story named "${name}".`)
      this.#next = story
    })
  }

  mock(): Promise<void> {
    return holding(() => this.#mock())
  }

  render(): Promise<void> {
    return holding(async () => {
      this.current = this.#next
      this.run++
      await settled()
      await this.#pluginArgs(this.current!)
    })
  }

  play(): Promise<void> {
    return holding(() => this.#play())
  }

  async #mock(): Promise<void> {
    const story = this.#next!
    this.#apply(story)
    story.module.story.actions?.__log.splice(0)
    setActionSink(entry => this.#report({ type: 'action', entry }))
    const own = story.module.story.setup
    const setups: StorySetup[] = [
      ...this.plugins.flatMap(plugin => (plugin.setup ? [() => plugin.setup!(story, this)] : [])),
      ...this.#setup,
      ...(own === undefined ? [] : Array.isArray(own) ? own : [own]),
    ]
    const turn = this.#turn
    for (const setup of setups) {
      const cleanup = await setup(this.context)
      if (turn !== this.#turn) {
        // Another story came while this setup ran: undo it, and do not run the others.
        await cleanup?.()
        return
      }
      if (cleanup) this.#cleanups.push(cleanup)
    }
  }

  hasPlay(): boolean {
    return Boolean((this.current ?? this.#next)?.module.story.play)
  }

  async #play(): Promise<void> {
    const story = this.current!
    const play: Play = { turn: ++this.#turn, ended: false }
    const step: PlayContext['step'] = (label, work) => this.#step(play, label, work)
    const base = { ...this.context, step }
    let context: object = base
    try {
      for (const plugin of this.plugins) {
        context = { ...context, ...(await plugin.playContext?.(base, story, this)) }
      }
      await story.module.story.play!(context as never)
    } finally {
      play.ended = true
    }
    await settled()
  }

  /**
   * One named part of a play function. The Interactions panel shows it while it runs, and
   * shows if it passed. A step that throws stops the play function.
   */
  step = <T>(label: string, work: () => T | Promise<T>): Promise<T> =>
    this.#step({ turn: this.#turn, ended: false }, label, work)

  /** A step of a play function. When another run replaces the function, it stops here. */
  async #step<T>(play: Play, label: string, work: () => T | Promise<T>): Promise<T> {
    const isReplaced = () => play.turn !== this.#turn
    if (isReplaced()) return this.#stop(play)
    const id = ++this.#steps
    this.#report({ type: 'step', step: { id, label, status: 'pending' } })
    if (this.pace) await new Promise(resolve => setTimeout(resolve, this.pace))
    if (isReplaced()) return this.#stop(play)
    try {
      const result = await work()
      await settled()
      if (isReplaced()) return this.#stop(play)
      this.#report({ type: 'step', step: { id, label, status: 'passed' } })
      return result
    } catch (error) {
      if (isReplaced()) return this.#stop(play)
      const reason = reasonOf(error)
      this.#report({ type: 'step', step: { id, label, status: 'failed', error: reason } })
      throw error
    }
  }

  /**
   * The end of a step whose play function another run replaced. The function that waits for the
   * step gets an error. With no function to wait, the step never ends: the browser would give its
   * error to the new story, or to the next test.
   */
  #stop(play: Play): Promise<never> {
    if (play.ended) return new Promise<never>(() => {})
    return Promise.reject(new ReplacedError('Another run replaced this play function.'))
  }

  /** The plugins apply the args that are theirs: the ones for controls they added. */
  async #pluginArgs(story: RegisteredStory): Promise<void> {
    for (const plugin of this.plugins) await plugin.args?.(this.#args, story, this)
    await settled()
  }

  /** Every control gets a value: the given one, normalized, or its default. */
  #apply(story: RegisteredStory): void {
    const props = story.module.story.props as Record<string, unknown> | undefined
    if (!props) return
    for (const [name, control] of Object.entries(story.module.story.props!.__controls)) {
      props[name] =
        name in this.#args ? normalizeArg(control, this.#args[name]) : control.defaultValue
    }
  }
}
