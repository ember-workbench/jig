import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled, waitUntil } from '@ember/test-helpers'
import { waitFor } from '@switchyard-ts/core'
import { buildRegistry, Stage } from '@jig-ts/core'
import type { CanvasMessage, MachineView, StoryModule } from '@jig-ts/core'
import { StoryRunner, StoryView, machinesPlugin } from '@jig-ts/ember'
import { ember } from '@harnessed-ts/ember'
import { TrafficLightHarness } from 'test-app/components/traffic-light.harness'

const registry = buildRegistry(
  import.meta.glob<StoryModule>('../../app/stories/*.story.gts', { eager: true }),
)

module('Integration | machines', function (hooks) {
  setupRenderingTest(hooks)

  async function stage(owner: object) {
    const reports: CanvasMessage[] = []
    const plugin = machinesPlugin()
    const runner = new StoryRunner({ owner, registry, report: m => reports.push(m), plugins: [plugin] })
    const handle = plugin.canvas!(runner)!
    await render(<template><StoryView @runner={{runner}} /></template>)
    runner.show('Examples/Machine')
    await waitFor(runner.machine, m => m.matches(Stage.Ready))
    const latest = async (): Promise<MachineView[]> => {
      await waitUntil(() => reports.some(r => r.type === 'machines'))
      const last = reports.filter(r => r.type === 'machines').at(-1)
      return last?.type === 'machines' ? last.machines : []
    }
    return { runner, reports, handle, latest }
  }

  test('it reports the machines of a story, with their state, events and chart', async function (assert) {
    const { latest } = await stage(this.owner)
    const [view] = await latest()
    assert.strictEqual(view?.name, 'light')
    assert.deepEqual(view?.configuration, ['red'])
    assert.deepEqual(view?.events, ['next'])
    assert.true(view?.svg.includes('<svg'))
    assert.true(view?.svg.includes('data-state="green"'))
  })

  test('a change in the story reports the new state', async function (assert) {
    const { latest, reports } = await stage(this.owner)
    await latest()
    reports.length = 0
    const light = new TrafficLightHarness(ember())
    await light.next()
    const [view] = await latest()
    assert.deepEqual(view?.configuration, ['green'])
    assert.deepEqual(view?.events.sort(), ['halt', 'next'])
    await light.status.should.equal('The light is green.')
  })

  test('the shell can send an event to a machine', async function (assert) {
    const { latest, handle, reports } = await stage(this.owner)
    await latest()
    reports.length = 0
    handle({ type: 'machine:send', machine: 'light', event: 'next' })
    await settled()
    const [view] = await latest()
    assert.deepEqual(view?.configuration, ['green'])
    await new TrafficLightHarness(ember()).status.should.equal('The light is green.')
  })

  test('a story that is shown again shows and drives its new machine', async function (assert) {
    const { runner, latest, handle, reports } = await stage(this.owner)
    await latest()
    const light = new TrafficLightHarness(ember())
    await light.next()
    await light.status.should.equal('The light is green.')

    reports.length = 0
    runner.show('Examples/Machine')
    await waitUntil(() => reports.some(r => r.type === 'phase' && r.phase === 'ready'))
    await settled()
    await light.status.should.equal('The light is red.')
    handle({ type: 'machine:send', machine: 'light', event: 'next' })
    await settled()
    assert.deepEqual((await latest())[0]?.configuration, ['green'])
    await light.status.should.equal('The light is green.')
  })
})
