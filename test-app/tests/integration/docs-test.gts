import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { getRootElement, render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { waitFor } from '@switchyard-ts/core'
import { buildRegistry, Stage } from '@jig-ts/core'
import type { StoryModule } from '@jig-ts/core'
import { checkA11y, StoryRunner, StoryView, withDocs } from '@jig-ts/ember'
import { DocsPageHarness } from '@jig-ts/harnessed'
import { DemoButtonHarness } from 'test-app/components/demo-button.harness'
import { BadgeHarness } from 'test-app/stories/badge.harness'
import { GreetingHarness } from 'test-app/components/greeting.harness'

const stories = import.meta.glob('../../app/stories/*.story.{gts,md}', { eager: true })
const docs = import.meta.glob('../../app/stories/*.docs.md', { eager: true })

module('Integration | docs pages', function (hooks) {
  setupRenderingTest(hooks)

  test('each folder with stories gets a Docs entry', function (assert) {
    const names = buildRegistry(withDocs(stories, docs) as Record<string, StoryModule>).names
    assert.true(names.includes('UI/Docs'))
    assert.true(names.includes('UI/Counter/Docs'))
    assert.true(names.includes('App/Greeting/Docs'))
    assert.true(names.includes('Markdown/Docs'))
    assert.false(names.includes('Docs'), 'not for stories at the top level')
  })

  test('a file that is not a story does not hide its error', function (assert) {
    const registry = () =>
      buildRegistry(withDocs({ './bad.story.gts': {}, ...stories }) as Record<string, StoryModule>)
    assert.throws(registry, /bad\.story\.gts is not a story/)
  })

  test('autodocs off keeps only the folders with a docs file', function (assert) {
    const names = buildRegistry(
      withDocs(stories, docs, { autodocs: false }) as Record<string, StoryModule>,
    ).names
    assert.deepEqual(
      names.filter(name => name.endsWith('/Docs')),
      ['Markdown/Docs', 'UI/Docs'],
    )
  })

  test('a docs page shows the prose, each story, and its controls', async function (assert) {
    const registry = buildRegistry(withDocs(stories, docs) as Record<string, StoryModule>)
    const runner = new StoryRunner({ owner: this.owner, registry })
    await render(<template><StoryView @runner={{runner}} /></template>)
    runner.show('UI/Docs')
    await waitFor(runner.machine, m => m.matches(Stage.Ready))
    await settled()

    const page = new DocsPageHarness(ember())
    await page.title.should.equal('UI')
    await page.strongWords.should.eql(['UI'])
    await page.stories.should.eql(['Button', 'Counter', 'Disclosure', 'Link'])
    // Button is the first story: the first preview, link and table are its own.
    await new DemoButtonHarness(ember()).first().label.should.equal('Save')
    const [link] = await page.storyLinks()
    assert.deepEqual(link, { href: './#/story/UI/Button', target: '_top' })
    const [controls] = await page.tables()
    assert.strictEqual(controls?.caption, 'Controls')
    assert.strictEqual(controls?.rows.length, 3)
    assert.deepEqual(controls?.rows[0]?.slice(0, 3), ['label', 'string', '"Save"'])
    await page.code.should.include("name: 'UI/Button'")
  })

  test('a docs page highlights the source of each story, and the code of its prose', async function (assert) {
    await show(this.owner, 'UI/Docs')
    const page = new DocsPageHarness(ember())
    await page.tokens('keyword').should.include('export')
    await page.code.should.include("name: 'UI/Button'")
    await show(this.owner, 'Markdown/Docs')
    await page.codeLanguages.should.include('gts')
    await page.tokens('keyword').should.not.have.length(0)
    await page.code.should.include('<DemoButton @size="sm">Live button</DemoButton>')
  })

  test('the code of a docs page has enough contrast', async function (assert) {
    await show(this.owner, 'Markdown/Docs')
    const page = new DocsPageHarness(ember())
    await page.openSources()
    const contrast = (await checkA11y(getRootElement() as HTMLElement)).filter(v => v.id === 'color-contrast')
    assert.deepEqual(contrast, [])
    await page.tokens('keyword').should.not.have.length(0)
  })

  test('a story source without highlight from the Vite plugin shows as text', async function (assert) {
    const old = {
      story: { name: 'Old/Plain' },
      template: <template>Plain</template>,
      __jigSource: "export const story = { name: 'Old/Plain' } // <b>",
    }
    const registry = buildRegistry(withDocs({ old }) as Record<string, StoryModule>)
    const runner = new StoryRunner({ owner: this.owner, registry })
    await render(<template><StoryView @runner={{runner}} /></template>)
    runner.show('Old/Docs')
    await waitFor(runner.machine, m => m.matches(Stage.Ready))
    await settled()
    const page = new DocsPageHarness(ember())
    // Text, not markup: the `<b>` shows as it is, and no token is highlighted.
    await page.code.should.equal(old.__jigSource)
    await page.tokens('keyword').should.eql([])
  })

  test('a docs page lists the actions of each story, with their descriptions', async function (assert) {
    await show(this.owner, 'UI/Docs')
    const page = new DocsPageHarness(ember())
    await page.stories.should.eql(['Button', 'Counter', 'Disclosure', 'Link'])
    // The tables in the order of the stories: Button and Counter have actions, Disclosure has
    // controls only, and Link has no table.
    const tables = await page.tables()
    assert.deepEqual(
      tables.map(table => table.caption),
      ['Controls', 'Actions', 'Controls', 'Actions', 'Controls'],
    )
    assert.deepEqual(tables[1]?.rows, [['onClick', 'Called when the button is clicked.']])
    assert.deepEqual(tables[3]?.rows, [['onChange', '']])
    // A story without actions says so too: the page marks each story as one with its actions listed.
    await page.storiesWithActionsListed.should.equal(4)
  })

  test('a story with setup is not shown inline: the page links to it', async function (assert) {
    const registry = buildRegistry(withDocs(stories, docs) as Record<string, StoryModule>)
    const runner = new StoryRunner({ owner: this.owner, registry })
    await render(<template><StoryView @runner={{runner}} /></template>)
    runner.show('App/Greeting/Docs')
    await waitFor(runner.machine, m => m.matches(Stage.Ready))
    await settled()
    const page = new DocsPageHarness(ember())
    await page.stories.should.eql(['Signed in', 'Signed out'])
    await page.text.should.include('This story has a setup')
    // Only the story without setup is inline.
    await new GreetingHarness(ember()).count.should.equal(1)
  })

  test('a docs file for a folder with no stories is a page of its own, in its order', function (assert) {
    const guide = {
      a: { title: 'Guide/Testing', order: 2, default: '<p>Tests</p>' },
      b: { title: 'Guide/Install', order: 1, default: '<p>Install</p>' },
    }
    const names = buildRegistry(withDocs(stories, guide) as Record<string, StoryModule>).names
    assert.deepEqual(
      names.filter(name => name.startsWith('Guide')),
      ['Guide/Install', 'Guide/Testing'],
    )
  })

  test('withDocs keeps the stories, and gives each page its parameters', function (assert) {
    const guide = {
      a: { title: 'Guide/Testing', order: 0, default: '<p>Tests</p>' },
      b: { title: 'Guide/Install', default: '<p>Install</p>' },
      c: { title: 'UI', order: 3, default: '<p>UI</p>' },
    }
    const parameters = (pages: Record<string, unknown>) =>
      Object.entries(pages)
        .filter(([key]) => !(key in stories))
        .map(([key, page]) => [key, (page as StoryModule).story.name, (page as StoryModule).story.parameters])
    const pages = withDocs(stories, guide, { autodocs: false })
    assert.deepEqual(Object.keys(pages).slice(0, Object.keys(stories).length), Object.keys(stories))
    assert.deepEqual(parameters(pages), [
      ['jig:docs/UI', 'UI/Docs', { docs: true, test: { skip: true } }],
      ['jig:docs/Guide/Testing', 'Guide/Testing', { docs: true, test: { skip: true }, order: 0 }],
      ['jig:docs/Guide/Install', 'Guide/Install', { docs: true, test: { skip: true } }],
    ])
    assert.deepEqual(
      parameters(withDocs(stories)).map(([key]) => key).sort(),
      parameters(withDocs(stories, {}, {})).map(([key]) => key).sort(),
    )
    assert.true(parameters(withDocs(stories)).some(([key]) => key === 'jig:docs/UI/Counter'))
    assert.deepEqual(withDocs({}), {})
  })

  async function show(owner: object, name: string) {
    const registry = buildRegistry(withDocs(stories, docs) as Record<string, StoryModule>)
    const runner = new StoryRunner({ owner, registry })
    await render(<template><StoryView @runner={{runner}} /></template>)
    runner.show(name)
    await waitFor(runner.machine, m => m.matches(Stage.Ready))
    await settled()
    return registry
  }

  test('a *.story.md story renders with its controls, actions and source', async function (assert) {
    const registry = await show(this.owner, 'Markdown/Badge')
    const module = registry.get('Markdown/Badge')!.module
    assert.deepEqual(Object.keys(module.story.props!.__controls), ['label', 'tone', 'count'])
    const badge = new BadgeHarness(ember())
    await badge.text.should.include('New (3)')
    await badge.tone.should.equal('info')
    await badge.dismiss()
    assert.deepEqual(
      (module.story.actions!.__log as { name: string }[]).map(entry => entry.name),
      ['onDismiss'],
    )
    assert.true(module.__jigSource!.startsWith('---\nname: Markdown/Badge'))
  })

  test('a Kolay-style docs page embeds a story, renders a live block, and shows its code', async function (assert) {
    await show(this.owner, 'Markdown/Docs')
    const page = new DocsPageHarness(ember())
    await new BadgeHarness(ember()).first().text.should.include('New (3)')
    await new DemoButtonHarness(ember()).map(button => button.label()).should.include('Live button')
    await page.code.should.include('<DemoButton @size="sm">Live button</DemoButton>')
    // Code is text, not a template.
    await page.code.should.include('{{story.props.label}}')
    // The prose of the story file.
    await page.strongWords.should.include('badge')
  })
})
