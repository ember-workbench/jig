import type { TOC } from '@ember/component/template-only'
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { waitFor } from '@switchyard-ts/core'
import { buildRegistry, Stage } from '@jig-ts/core'
import type { CanvasMessage, StoryModule } from '@jig-ts/core'
import { StoryRunner, StoryView } from '@jig-ts/ember'
import type { PlayContext } from '@jig-ts/ember'
import { harnessed } from '@jig-ts/harnessed'
import { CounterHarness } from 'test-app/components/counter.harness'
import { DemoButtonHarness } from 'test-app/components/demo-button.harness'
import { DisclosureHarness } from 'test-app/components/disclosure.harness'
import { GreetingHarness } from 'test-app/components/greeting.harness'
import { StoryErrorHarness } from 'test-app/harnesses/story-view.harness'
import { GlobalFrameHarness } from 'test-app/stories/decorated.harness'

const registry = buildRegistry(
  import.meta.glob<StoryModule>('../../app/stories/*.story.gts', { eager: true }),
)

module('Integration | StoryRunner', function (hooks) {
  setupRenderingTest(hooks)

  async function stage(owner: object) {
    const reports: CanvasMessage[] = []
    const runner = new StoryRunner({
      owner,
      registry,
      report: m => reports.push(m),
      plugins: [harnessed()],
    })
    await render(<template><StoryView @runner={{runner}} /></template>)
    const show = async (name: string, args = {}) => {
      runner.show(name, args)
      await waitFor(
        runner.machine,
        m =>
          (m.matches(Stage.Ready) && !m.shouldPlay) || m.matches(Stage.Played) || m.matches(Stage.Failed),
      )
      await settled()
    }
    return { runner, reports, show }
  }

  test('it renders a story with its default args', async function (assert) {
    const { show, reports } = await stage(this.owner)
    await show('UI/Button')
    const button = new DemoButtonHarness(ember())
    await button.label.should.equal('Save')
    await button.isEnabled.should.be.true()
    for (const name of ['demo-button', 'jn-button', 'jn-button-variant-default', 'jn-button-size-default'])
      await button.classNames.should.include(name)
    await button.joinery.should.eql({ slot: 'button', variant: 'default', size: 'default' })
    assert.deepEqual(
      reports.map(r => (r.type === 'phase' ? r.phase : r.type)),
      ['loading', 'mocking', 'rendering', 'ready'],
    )
  })

  test('it applies the args it is given, normalized', async function (assert) {
    const { show } = await stage(this.owner)
    await show('UI/Button', { label: 'Go', size: 'huge', disabled: 'true' })
    const button = new DemoButtonHarness(ember())
    await button.label.should.equal('Go')
    await button.isEnabled.should.be.false()
    await button.joinery().should.include({ size: 'default' })
  })

  test('an arg change updates the story and keeps its state', async function (assert) {
    const { show, runner } = await stage(this.owner)
    await show('UI/Counter')
    const counter = new CounterHarness(ember())
    await counter.add()
    await counter.count.should.equal(1)
    runner.setArgs({ step: 5 })
    await settled()
    // The component is the same one: it keeps its count.
    await counter.count.should.equal(1)
    await counter.add()
    await counter.count.should.equal(6)
  })

  test('a story that is shown again starts new, with default args', async function (assert) {
    const { show } = await stage(this.owner)
    await show('UI/Counter', { step: 4 })
    const counter = new CounterHarness(ember())
    await counter.add()
    await show('UI/Counter')
    await counter.count.should.equal(0)
    await counter.buttonLabel.should.equal('Add 1')
  })

  test('it reports action calls', async function (assert) {
    const { show, reports } = await stage(this.owner)
    await show('UI/Counter')
    await new CounterHarness(ember()).add()
    const action = reports.find(r => r.type === 'action')
    assert.strictEqual(action?.type === 'action' && action.entry.name, 'onChange')
    assert.strictEqual(action?.type === 'action' && action.entry.message, 'count is 1')
  })

  test('it mocks services for one story only', async function (assert) {
    const { show } = await stage(this.owner)
    const greeting = new GreetingHarness(ember())
    await show('App/Greeting/Signed in')
    await greeting.text.should.equal('Hello, Ada.')
    await show('App/Greeting/Signed out')
    await greeting.text.should.equal('You are signed out.')
  })

  test('it wraps a story in its decorators and the global ones', async function (assert) {
    const Frame: TOC<{ Blocks: { default: [] } }> = <template>
      <section data-testid="global">{{yield}}</section>
    </template>
    const runner = new StoryRunner({ owner: this.owner, registry, decorators: [Frame] })
    await render(<template><StoryView @runner={{runner}} /></template>)
    runner.show('Examples/Decorated')
    await waitFor(runner.machine, m => m.matches(Stage.Ready))
    await settled()
    await new GlobalFrameHarness(ember()).card.buttonLabels.should.eql(['Inside a decorator'])
  })

  test('it shows why a story failed', async function (assert) {
    const { show, reports, runner } = await stage(this.owner)
    await show('Examples/Broken')
    const error = new StoryErrorHarness(ember())
    assert.true(runner.machine.matches(Stage.Failed))
    await error.text.should.include('fails in its setup')
    assert.strictEqual(reports.at(-1)?.type, 'failed')

    await show('No/Such story')
    await error.text.should.include('There is no story named "No/Such story"')

    await show('UI/Button')
    await error.should.be.absent()
  })

  test('it sets the layout of the story', async function (assert) {
    const { show } = await stage(this.owner)
    await show('Examples/Layout/Centered')
    // The layout is a style on the wrapper of the story, which has no role: no harness reaches it.
    assert.dom('[data-jig-story]').hasAttribute('style', /place-items: center/)
  })

  test('a play function drives the story through its harness, one step for each call', async function (assert) {
    const { show, reports, runner } = await stage(this.owner)
    await show('UI/Counter/Adds twice')
    assert.true(runner.machine.matches(Stage.Played))
    await new CounterHarness(ember()).count.should.equal(4)
    const steps = reports.flatMap(r => (r.type === 'step' ? [`${r.step.status}: ${r.step.label}`] : []))
    assert.strictEqual(steps[0], 'pending: counter.add(2)')
    assert.true(steps.includes('passed: counter.add(2)'))
    assert.true(steps.includes('passed: the count is two steps'))
    const end = reports.at(-1)
    assert.strictEqual(end?.type === 'phase' && end.phase, 'played')
  })

  test('a play function runs again on replay, on the same story', async function (assert) {
    const { show, runner } = await stage(this.owner)
    await show('UI/Counter/Adds twice')
    runner.machine.replay()
    await waitFor(runner.machine, m => m.matches(Stage.Playing))
    await waitFor(runner.machine, m => m.matches(Stage.Played) || m.matches(Stage.Failed))
    await settled()
    // The component kept its state.
    await new CounterHarness(ember()).count.should.equal(8)
    assert.true(runner.machine.matches(Stage.Failed), 'and the check of the story now fails')
  })

  test('a failed step fails the story with its reason', async function (assert) {
    const { show, reports, runner } = await stage(this.owner)
    await show('Examples/Failing play')
    assert.true(runner.machine.matches(Stage.Failed))
    const failed = reports.find(r => r.type === 'step' && r.step.status === 'failed')
    assert.strictEqual(failed?.type === 'step' && failed.step.error, 'expected 5, saw 1')
    await new StoryErrorHarness(ember()).text.should.equal('expected 5, saw 1')
  })

  /** A runner with stories of its own, that this file writes. */
  async function stageOf(owner: object, stories: Record<string, object>) {
    const reports: CanvasMessage[] = []
    const own = buildRegistry(
      Object.fromEntries(
        Object.entries(stories).map(([name, story]) => [
          name,
          { story: { name, ...story }, template: <template>{{name}}</template> } as StoryModule,
        ]),
      ),
    )
    const runner = new StoryRunner({ owner, registry: own, report: m => reports.push(m) })
    await render(<template><StoryView @runner={{runner}} /></template>)
    const end = (name: string) =>
      waitFor(
        runner.machine,
        m =>
          m.story === name &&
          ((m.matches(Stage.Ready) && !m.shouldPlay) || m.matches(Stage.Played) || m.matches(Stage.Failed)),
      )
    return { runner, reports, end }
  }

  /** A promise that a test resolves. */
  function gate() {
    let open = () => {}
    const passed = new Promise<void>(resolve => (open = resolve))
    return { open, passed }
  }

  test('each cleanup runs, also when one before it throws', async function (assert) {
    const log: string[] = []
    const { runner, end } = await stageOf(this.owner, {
      A: {
        setup: [
          () => () => log.push('first'),
          () => () => {
            log.push('second')
            throw new Error('the cleanup failed')
          },
        ],
      },
    })
    runner.show('A')
    await end('A')
    await assert.rejects(runner.clear(), /the cleanup failed/)
    assert.deepEqual(log, ['second', 'first'], 'the last setup is cleaned up first')
    await runner.clear()
    assert.deepEqual(log, ['second', 'first'], 'and one time only')
  })

  test('a story that is replaced during its setup leaves nothing behind', async function (assert) {
    const log: string[] = []
    const { open, passed } = gate()
    const { runner, end } = await stageOf(this.owner, {
      A: {
        setup: [
          async () => {
            await passed
            log.push('A is set up')
            return () => log.push('A is cleaned up')
          },
          () => void log.push('A goes on'),
        ],
      },
      B: { setup: () => void log.push('B is set up') },
    })
    runner.show('A')
    await waitFor(runner.machine, m => m.matches(Stage.Mocking))
    runner.show('B')
    await end('B')
    open()
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepEqual(log, ['B is set up', 'A is set up', 'A is cleaned up'])
    assert.true(runner.machine.matches(Stage.Ready), 'B is still on the stage')
  })

  test('the last story shows, also when the cleanup before an earlier one ends late', async function (assert) {
    const cleanup = gate()
    const setup = gate()
    const { runner, end } = await stageOf(this.owner, {
      First: { setup: () => () => cleanup.passed },
      Skipped: {},
      Last: { setup: () => setup.passed },
    })
    runner.show('First')
    await end('First')
    runner.show('Skipped')
    // The cleanup of the first story is in progress now.
    await new Promise(resolve => setTimeout(resolve, 20))
    runner.show('Last')
    await waitFor(runner.machine, m => m.matches(Stage.Mocking))
    cleanup.open()
    await new Promise(resolve => setTimeout(resolve, 20))
    setup.open()
    await end('Last')
    assert.strictEqual(runner.current?.name, 'Last')
  })

  test('a play function that is replaced stops at its next step, and reports nothing', async function (assert) {
    const log: string[] = []
    const { open, passed } = gate()
    const { runner, reports, end } = await stageOf(this.owner, {
      A: {
        play: async ({ step }: PlayContext) => {
          await step('one', () => passed)
          log.push('after one')
          await step('two', () => void log.push('two'))
        },
      },
      B: {},
    })
    runner.show('A')
    await waitFor(runner.machine, m => m.matches(Stage.Playing))
    runner.show('B')
    await end('B')
    reports.length = 0
    open()
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.deepEqual(reports, [])
    assert.deepEqual(log, [])
    assert.true(runner.machine.matches(Stage.Ready), 'B is still on the stage')
  })

  // QUnit gives an error that nothing handles to the test that runs, so each test waits for the end
  // of the step.
  for (const [ending, work] of [
    ['passes', () => {}],
    [
      'fails',
      () => {
        throw new Error('There is no button "Save".')
      },
    ],
  ] as const) {
    test(`a step with no await that ${ending} late does nothing to the next story`, async function (assert) {
      const log: string[] = []
      const { open, passed } = gate()
      const { runner, reports, end } = await stageOf(this.owner, {
        A: {
          play: ({ step }: PlayContext) => {
            const late = async () => {
              await passed
              work()
            }
            void step('one', late)
            void step('two', late).then(() => log.push('after two'))
            void (async () => {
              await step('three', late)
              await step('four', () => void log.push('four'))
            })()
          },
        },
        B: {},
      })
      runner.show('A')
      await end('A')
      assert.true(runner.machine.matches(Stage.Played))
      runner.show('B')
      await end('B')
      reports.length = 0
      open()
      await new Promise(resolve => setTimeout(resolve, 50))
      assert.deepEqual(reports, [])
      assert.deepEqual(log, [])
      assert.true(runner.machine.matches(Stage.Ready), 'B is still on the stage')
    })
  }

  test('a step with no await ends with no error after the stage is cleared', async function (assert) {
    const { open, passed } = gate()
    const { runner, end } = await stageOf(this.owner, {
      A: { play: ({ step }: PlayContext) => void step('one', () => passed) },
    })
    runner.show('A')
    await end('A')
    await runner.clear()
    runner.machine.stop()
    open()
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.strictEqual(runner.current, null)
  })

  test('a step with no await that fails on its own stage is an error of the story', async function (assert) {
    const failure = new Error('There is no button "Save".')
    const { open, passed } = gate()
    let ended: Promise<unknown> | undefined
    const { runner, end } = await stageOf(this.owner, {
      A: {
        play: ({ step }: PlayContext) => {
          ended = step('one', async () => {
            await passed
            throw failure
          })
          ended.catch(() => {})
        },
      },
    })
    runner.show('A')
    await end('A')
    open()
    await assert.rejects(ended!, failure)
  })

  test('a harness state from a control puts the component in that state', async function (assert) {
    const { show, runner } = await stage(this.owner)
    await show('UI/Disclosure')
    const disclosure = new DisclosureHarness(ember())
    await disclosure.content.should.be.null()
    runner.setArgs({ harnessState: 'open' })
    await settled()
    await disclosure.content.should.equal('Arrives in two days.')

    runner.setArgs({ harnessState: 'open', title: 'Delivery' })
    await settled()
    // Another arg does not apply the state again: the disclosure stays open.
    await disclosure.content.should.not.be.null()
    await disclosure.title.should.equal('Delivery')

    runner.setArgs({ harnessState: 'closed', title: 'Delivery' })
    await disclosure.content.should.be.null()
  })

  test('a link with a harness state opens the story in that state', async function (assert) {
    const { show } = await stage(this.owner)
    await show('UI/Disclosure', { harnessState: 'open' })
    await new DisclosureHarness(ember()).content.should.not.be.null()
  })
})
