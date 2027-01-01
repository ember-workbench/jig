import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, settled, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import Application from 'test-app/app'
import config from 'test-app/config/environment'
import { buildRegistry, Shell } from '@jig-ts/core'
import type { CanvasMessage, ControlDefinitions, ShellMessage, StoryModule } from '@jig-ts/core'
import { ShellController, type JigOptions, type JigPlugin } from '@jig-ts/ember'
import { ShellView, builtInPlugins } from '@jig-ts/ember/shell'
import { harnessed, JigHarness } from '@jig-ts/harnessed'

const registry = buildRegistry(
  import.meta.glob<StoryModule>('../../app/stories/*.story.gts', { eager: true }),
)

module('Integration | Shell', function (hooks) {
  setupRenderingTest(hooks)

  let jig: ShellController
  let shell: JigHarness
  let posted: ShellMessage[]

  // The handshake timeout is a test waiter: without this, each render waits for it.
  hooks.before(() => {
    Shell.clock = { setTimeout: () => 0, clearTimeout: () => {} }
  })
  hooks.after(() => {
    delete Shell.clock
  })

  hooks.beforeEach(function () {
    localStorage.clear()
    history.replaceState(null, '', location.pathname + location.search)
  })
  hooks.afterEach(function () {
    jig?.destroy()
    window.removeEventListener('message', spy)
    history.replaceState(null, '', location.pathname + location.search)
  })

  const spy = (event: MessageEvent) => {
    if (event.data?.jig === 1) posted.push(event.data.message as ShellMessage)
  }

  /** A message as the canvas sends it. The iframe is plumbing: the message must come from its window. */
  async function fromCanvas(message: CanvasMessage) {
    const frame = find('iframe') as HTMLIFrameElement
    window.dispatchEvent(
      new MessageEvent('message', { data: { jig: 1, message }, source: frame.contentWindow }),
    )
    await settled()
  }

  async function open(options: Partial<JigOptions> = {}, stories = registry) {
    posted = []
    jig = new ShellController(
      stories,
      {
        App: Application,
        config,
        modules: {},
        stories: {},
        canvasUrl: 'about:blank',
        title: 'Test Jig',
        ...options,
      },
      builtInPlugins(options),
    )
    await render(<template><ShellView @jig={{jig}} /></template>)
    await fromCanvas({ type: 'ready' })
    shell = new JigHarness(ember())
  }

  /**
   * What the shell sends arrives in the iframe. The blank page replaces the first window of
   * the iframe a moment after the render, so the spy goes on the window that is there now.
   */
  function listen() {
    ;(find('iframe') as HTMLIFrameElement).contentWindow!.addEventListener('message', spy)
  }

  /** The last message, as an object of this page: the iframe's copy has its own prototypes. */
  const last = () => JSON.parse(JSON.stringify(posted.at(-1))) as ShellMessage

  async function select(name: string) {
    listen()
    await shell.selectStory(name)
    // The link changes the hash; the shell follows the URL.
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    await settled()
  }

  test('it lists the stories as a tree and filters them', async function (assert) {
    await open()
    await shell.title.should.equal('Test Jig')
    await shell.listedStories.should.have.length(registry.names.length)
    await shell.folderCount.should.be.above(0)
    await shell.filterStories('greeting signed')
    await shell.listedStories.should.have.length(2)
    await shell.filterStories('zzz')
    await shell.sidebarText.should.include('No stories match “zzz”.')
  })

  test('a selected story goes to the canvas, and the URL names it', async function (assert) {
    await open()
    await shell.showsWelcome.should.be.true()
    await select('UI/Button')
    await shell.isCurrent('UI/Button').should.be.true()
    await shell.selectedStory.should.equal('UI/Button')
    assert.strictEqual(location.hash, '#/story/UI/Button')
    await shell.showsWelcome.should.be.false()
    await waitUntil(() => posted.some(message => message.type === 'select'))
    assert.deepEqual(last(), {
      type: 'select',
      story: 'UI/Button',
      args: { label: 'Save', size: 'md', disabled: false },
      globals: jig.machine.globals,
    })
  })

  test('the phase badge follows the canvas, and a failure shows', async function (assert) {
    await open()
    await select('UI/Button')
    await shell.phase.should.equal('Loading')
    await fromCanvas({ type: 'phase', story: 'UI/Button', phase: 'rendering' })
    await fromCanvas({ type: 'phase', story: 'UI/Button', phase: 'ready' })
    await shell.phase.should.equal('Ready')
    await fromCanvas({ type: 'failed', story: 'UI/Button', message: 'x is not defined' })
    await shell.phase.should.equal('Failed')
    await shell.storyError.should.include('x is not defined')
  })

  test('the Controls panel edits args through Formwright fields', async function (assert) {
    await open()
    await select('UI/Button')
    await shell.controls.shownValue('Label').should.equal('Save')
    await shell.controls.shownValue('Size').should.equal('md')
    await shell.controls.shownValue('Disabled').should.equal('false')
    await shell.controls.set('Label', 'Go')
    assert.strictEqual(jig.machine.args['label'], 'Go')
    await waitUntil(() => posted.some(message => message.type === 'args'))
    assert.deepEqual(last(), {
      type: 'args',
      args: { label: 'Go', size: 'md', disabled: false },
    })
    assert.true(decodeURIComponent(location.hash).endsWith('?args={"label":"Go"}'))

    await shell.controls.set('Disabled', true)
    assert.true(jig.machine.args['disabled'])
    await shell.controls.choose('Size', 'lg')
    assert.strictEqual(jig.machine.args['size'], 'lg')

    await shell.controls.reset()
    assert.deepEqual(jig.machine.args, { label: 'Save', size: 'md', disabled: false })
    await shell.controls.shownValue('Label').should.equal('Save')
    assert.strictEqual(location.hash, '#/story/UI/Button')
  })

  test('a story without controls says so', async function (assert) {
    await open()
    await select('UI/Link')
    await shell.panelText.should.equal('This story has no controls.')
  })

  test('the Actions panel shows the log, with a count on its tab', async function (assert) {
    await open()
    await select('UI/Counter')
    await shell.openPanel('Actions')
    await shell.panelText.should.equal('No actions yet. Use the component.')
    await fromCanvas({ type: 'action', entry: { name: 'onChange', message: 'count is 1', time: 0 } })
    await fromCanvas({ type: 'action', entry: { name: 'onChange', message: 'count is 2', time: 1 } })
    await shell.badge('Actions').should.equal('2')
    await shell.actions.entries.should.eql(['onChange: count is 1', 'onChange: count is 2'])
    await shell.actions.clear()
    await shell.actions.entries.should.eql([])
  })

  test('the tabs follow the ARIA pattern, and the panels collapse', async function (assert) {
    await open()
    await shell.tabState('Controls').should.eql({ selected: true, tabbable: true })
    await shell.tabState('Actions').should.eql({ selected: false, tabbable: false })
    await shell.pressOnTab('Controls', 'ArrowRight')
    await shell.tabState('Actions').should.eql({ selected: true, tabbable: true })
    // The focus moves with the selection. No harness reads the focus, so the DOM does.
    assert.dom('#jig-tab-actions').isFocused()
    await shell.panelLabelledBy.should.equal('jig-tab-actions')

    await shell.togglePanels()
    await shell.panel.should.be.absent()
    await shell.panelsShown.should.be.false()
    await shell.resizeHandle.should.be.absent()
    // A tab opens the panels again.
    await shell.openPanel('Controls')
    await shell.panel.should.not.be.absent()
  })

  test('the arrow keys move through the sidebar', async function (assert) {
    await open()
    await shell.pressKey('ArrowDown')
    assert.strictEqual(jig.machine.selected, registry.names[0])
    await shell.pressKey('ArrowDown')
    assert.strictEqual(jig.machine.selected, registry.names[1])
    await shell.pressKey('ArrowUp')
    assert.strictEqual(jig.machine.selected, registry.names[0])
  })

  test('the arrow keys do nothing with a modifier, in a field, or outside the sidebar', async function (assert) {
    await open()
    // No harness presses a key with a modifier, so the DOM does.
    const press = (target: Element, key: string, more: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
      assert.false(press(document.body, 'ArrowDown', { [modifier]: true }), modifier)
    assert.false(press(document.body, 'ArrowLeft'), 'another key')
    assert.false(press(find('[data-jig-sidebar] input')!, 'ArrowDown'), 'the filter field')
    assert.false(press(find('.jig-tabs')!, 'ArrowDown'), 'the panels')
    assert.strictEqual(jig.machine.selected, null)
    assert.true(press(find('[data-jig-story-link]')!, 'ArrowDown'), 'a story link')
    assert.strictEqual(jig.machine.selected, registry.names[0])
  })

  test('the shell has defaults for each option', async function (assert) {
    await open({ canvasUrl: undefined, title: undefined })
    assert.strictEqual(jig.title, 'Jig')
    assert.strictEqual(jig.canvasUrl, `${location.pathname}?jig-canvas`)
    assert.deepEqual(jig.themes, ['light', 'dark'])
    assert.deepEqual(jig.viewports.map(viewport => viewport.id), ['phone', 'tablet', 'desktop'])
    assert.deepEqual(jig.backgrounds.map(background => background.id), ['light', 'gray', 'dark'])
    assert.strictEqual(jig.machine.panel, 'controls')
    assert.strictEqual(jig.machine.selected, null)
    jig.destroy()
    await open({ themes: ['sepia'], backgrounds: [] })
    assert.deepEqual(jig.themes, ['sepia'])
    assert.deepEqual(jig.backgrounds, [])
  })

  test('the shell remembers the open panel and the closed panels', async function (assert) {
    await open()
    await shell.openPanel('Actions')
    await shell.togglePanels()
    jig.destroy()
    await open()
    assert.strictEqual(jig.machine.panel, 'actions')
    await shell.panelsShown.should.be.false()
  })

  test('a plugin adds a panel, a tool, text and controls, and gets each message after the machine', async function (assert) {
    const seen: string[] = []
    const plugin: JigPlugin = {
      name: 'mine',
      panels: [{ id: 'mine', title: 'mine.title', component: <template>My panel</template> }],
      tools: [{ id: 'mine', component: <template><i class="my-tool"></i></template> }],
      messages: { 'mine.title': 'Mine', 'mine.other': 'Other' },
      controls: (story): ControlDefinitions =>
        story.name === 'UI/Link' ? { extra: { type: 'string', label: 'Extra', defaultValue: 'x' } } : {},
      shell: owner => message => {
        seen.push(`${owner.title} ${message.type} ${owner.machine.log.length}`)
      },
    }
    await open({ plugins: [{ name: 'empty' }, plugin], messages: { 'mine.other': 'From the app' } })
    assert.strictEqual(jig.plugins.at(-1), plugin)
    assert.dom('.my-tool').exists()
    await shell.openPanel('Mine')
    await shell.panelText.should.equal('My panel')
    assert.strictEqual(jig.t('mine.other'), 'From the app')
    await select('UI/Link')
    assert.deepEqual(jig.machine.args, { extra: 'x' })
    await fromCanvas({ type: 'action', entry: { name: 'a', message: 'a', time: 0 } })
    assert.deepEqual(seen, ['Test Jig ready 0', 'Test Jig action 1'])
  })

  test('each message of the canvas reaches the machine', async function (assert) {
    await open()
    await select('UI/Counter/Adds twice')
    const story = 'UI/Counter/Adds twice'
    const { machine } = jig
    const request = { method: 'GET', url: '/a', status: 200, time: 1 }
    await fromCanvas({ type: 'phase', story, phase: 'ready' })
    await fromCanvas({ type: 'step', step: { id: 1, label: 's', status: 'pending' } })
    await fromCanvas({ type: 'request', request })
    await fromCanvas({ type: 'blocked', method: 'PUT', url: '/b' })
    await fromCanvas({ type: 'a11y:failed', message: 'no axe' })
    await fromCanvas({
      type: 'machines',
      machines: [{ name: 'm', configuration: [], events: [], svg: '<svg></svg>' }],
    })
    assert.strictEqual(machine.steps.length, 1)
    assert.deepEqual(machine.requests[0], request)
    assert.deepEqual(machine.blocked, [{ method: 'PUT', url: '/b' }])
    assert.strictEqual(machine.a11yError, 'no axe')
    assert.strictEqual(machine.machines[0]?.name, 'm')
    await fromCanvas({ type: 'failed', story: 'UI/Button', message: 'too late' })
    assert.strictEqual(machine.error, null)
    await fromCanvas({ type: 'failed', story, message: 'broken' })
    assert.strictEqual(machine.error, 'broken')
  })

  test('a shell that is destroyed follows no link and no key', async function (assert) {
    await open()
    jig.destroy()
    history.replaceState(null, '', '#/story/UI/Button')
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    window.dispatchEvent(new PopStateEvent('popstate'))
    for (const key of ['ArrowDown', '/'])
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    assert.strictEqual(jig.machine.selected, null)
    assert.dom('[data-jig-sidebar] input').isNotFocused()
  })

  test('destroy removes each listener that the shell added to the page', async function (assert) {
    const listening = new Set<string>()
    const spied = [window, document].map(target => {
      const { addEventListener, removeEventListener } = target
      const id = target === window ? 'window' : 'document'
      target.addEventListener = (type: string, ...rest: [never]) => {
        listening.add(`${id} ${type}`)
        addEventListener.call(target, type, ...rest)
      }
      target.removeEventListener = (type: string, ...rest: [never]) => {
        listening.delete(`${id} ${type}`)
        removeEventListener.call(target, type, ...rest)
      }
      return () => {
        Reflect.deleteProperty(target, 'addEventListener')
        Reflect.deleteProperty(target, 'removeEventListener')
      }
    })
    try {
      const controller = new ShellController(
        registry,
        { App: Application, config, modules: {}, stories: {}, canvasUrl: 'about:blank' },
        builtInPlugins(),
      )
      for (const name of ['window popstate', 'window hashchange', 'window message', 'document keydown'])
        assert.true(listening.has(name), name)
      controller.destroy()
      assert.deepEqual([...listening], [])
    } finally {
      for (const restore of spied) restore()
    }
  })

  test('the / key moves the focus to the filter field', async function (assert) {
    await open()
    await shell.filterShortcut.should.equal('/')

    await shell.pressKey('/')
    // No harness reads the focus, so the DOM does.
    assert.dom('[data-jig-sidebar] input[type="search"]').isFocused()
    // The / is not typed into the field.
    await shell.filterText.should.equal('')

    // In a field, / is a character.
    await shell.pressInFilter('/')
    await shell.filterText.should.equal('/')
  })

  test('it opens the story and args of a link', async function (assert) {
    history.replaceState(null, '', '#/story/UI/Counter?args=' + encodeURIComponent('{"step":4}'))
    await open()
    assert.strictEqual(jig.machine.selected, 'UI/Counter')
    assert.deepEqual(jig.machine.args, { step: 4 })
    await shell.controls.shownValue('Step').should.equal('4')
  })

  test('a link with a name that is not encoded correctly shows the error of a missing story', async function (assert) {
    history.replaceState(null, '', '#/story/100%')
    await open()
    await shell.phase.should.equal('Failed')
    await shell.storyError.should.include('There is no story named "100%"')
    assert.strictEqual(location.hash, '#/story/100%25', 'the shell writes the correct address')
  })

  test('the handle resizes the panels, and stops when the browser takes the pointer', async function (assert) {
    await open()
    // No harness drags the handle, so the DOM does.
    const handle = find('.jig-handle') as HTMLElement
    handle.setPointerCapture = () => {}
    const pointer = async (type: string, clientY: number) => {
      handle.dispatchEvent(new PointerEvent(type, { clientY, pointerId: 1, bubbles: true }))
      await settled()
    }
    const height = () => Number(handle.getAttribute('aria-valuenow'))
    await pointer('pointermove', window.innerHeight - 200)
    assert.strictEqual(height(), 280, 'no drag without a press')
    await pointer('pointerdown', window.innerHeight - 280)
    await pointer('pointermove', window.innerHeight - 300)
    assert.strictEqual(height(), 300)
    assert.dom('[data-jig-shell]').hasClass('jig-shell--dragging')
    await pointer('pointerup', window.innerHeight - 300)
    assert.dom('[data-jig-shell]').doesNotHaveClass('jig-shell--dragging')
    assert.strictEqual(jig.recall('panels-height', 0), 300)

    await pointer('pointerdown', window.innerHeight - 300)
    await pointer('pointercancel', 0)
    await pointer('pointermove', window.innerHeight - 200)
    assert.strictEqual(height(), 300, 'the pointer moves without a press')
    assert.dom('[data-jig-shell]').doesNotHaveClass('jig-shell--dragging')
  })

  test('it lists the requests that the canvas blocked', async function (assert) {
    await open()
    await select('Examples/Blocked request')
    await fromCanvas({ type: 'blocked', method: 'GET', url: '/api/things' })
    await shell.mainText.should.include('Requests that Jig blocked (1) GET /api/things')
  })

  test('the viewport tool sizes the canvas, and a story can ask for one', async function (assert) {
    await open()
    await select('UI/Button')
    await shell.canvasSize.should.equal('')
    await shell.useTool('Canvas size', 'phone')
    await shell.canvasSize.should.equal('390x844')
    assert.strictEqual(jig.machine.globals.viewport, 'phone')
    await shell.useTool('Canvas size', '')
    await shell.canvasSize.should.equal('')
  })

  test('the theme, background and grid tools send globals to the canvas', async function (assert) {
    await open()
    await select('UI/Button')
    await shell.useTool('App theme', 'dark')
    await shell.useTool('Canvas background', 'gray')
    await shell.toggleTool('Grid')
    await shell.isToolOn('Grid').should.be.true()
    await waitUntil(() => posted.some(message => message.type === 'globals' && message.globals.grid))
    const sent = last()
    assert.strictEqual(sent.type === 'globals' && sent.globals.theme, 'dark')
    assert.strictEqual(sent.type === 'globals' && sent.globals.background, 'gray')
  })

  test('the shell theme is light, dark or the system one, and the browser remembers it', async function (assert) {
    await open()
    await shell.shellTheme.should.be.null()
    await shell.useTool('Jig theme', 'dark')
    await shell.shellTheme.should.equal('dark')
    jig.destroy()
    await open()
    await shell.shellTheme.should.equal('dark')
    await shell.toolValue('Jig theme').should.equal('dark')
  })

  test('an app can set its own viewports, and translate the shell', async function (assert) {
    await open({
      viewports: [{ id: 'watch', name: 'Watch', width: 200, height: 240 }],
      messages: { 'sidebar.filter': 'Histoires', 'tool.viewport': 'Taille' },
    })
    await shell.filterPlaceholder.should.equal('Histoires')
    // The label of the viewport tool is the translated one.
    await shell.useTool('Taille', 'watch')
    await shell.canvasSize.should.equal('200x240')
    // The app's viewports replace the built-in ones.
    await shell.useTool('Taille', 'phone').then(
      () => assert.ok(false, 'phone is not a viewport now'),
      () => assert.ok(true, 'phone is not a viewport now'),
    )
  })

  test('the Interactions panel shows the steps, and runs the play function again', async function (assert) {
    await open()
    await select('UI/Counter/Adds twice')
    await shell.openPanel('Interactions')
    await shell.panelText.should.equal('This story has no play function, or it has no steps yet.')
    await fromCanvas({ type: 'phase', story: 'UI/Counter/Adds twice', phase: 'ready' })
    await fromCanvas({ type: 'phase', story: 'UI/Counter/Adds twice', phase: 'playing' })
    await fromCanvas({ type: 'step', step: { id: 1, label: 'counter.add(2)', status: 'pending' } })
    await shell.panelText.should.include('In progress')
    await fromCanvas({ type: 'step', step: { id: 1, label: 'counter.add(2)', status: 'passed' } })
    await fromCanvas({
      type: 'step',
      step: { id: 2, label: 'the count', status: 'failed', error: 'expected 5, saw 1' },
    })
    await shell.interactions.steps.should.eql(['passed: counter.add(2)', 'failed: the count'])
    await shell.panelText.should.include('expected 5, saw 1')
    await shell.badge('Interactions').should.equal('2')
    await fromCanvas({ type: 'phase', story: 'UI/Counter/Adds twice', phase: 'played' })
    listen()
    await shell.interactions.replay()
    await shell.interactions.steps.should.eql([])
    await waitUntil(() => posted.some(message => message.type === 'play'))
    assert.ok(true, 'the shell asked the canvas to play')
  })

  test('a harness with states adds a control for them', async function (assert) {
    await open({ plugins: [harnessed()] })
    await select('UI/Disclosure')
    await shell.controls.choose('Harness state', 'closed')
    assert.strictEqual(jig.machine.args['harnessState'], 'closed')
    await shell.controls.choose('Harness state', 'open')
    assert.strictEqual(jig.machine.args['harnessState'], 'open')
    await select('UI/Button')
    await shell.controls.shownValue('Harness state').then(
      () => assert.ok(false, 'a story without a harness has no state control'),
      () => assert.ok(true, 'a story without a harness has no state control'),
    )
  })

  test('the A11y panel lists the problems, and marks one in the canvas', async function (assert) {
    await open()
    await select('Examples/Accessibility problem')
    await fromCanvas({ type: 'phase', story: 'Examples/Accessibility problem', phase: 'ready' })
    await waitUntil(() => posted.some(message => message.type === 'a11y'))
    await shell.openPanel('Accessibility')
    await shell.panelText.should.include('Checking')
    await fromCanvas({
      type: 'a11y:done',
      violations: [
        {
          id: 'button-name',
          impact: 'critical',
          help: 'Buttons must have discernible text',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/button-name',
          targets: ['[data-testid="nameless"]'],
        },
      ],
    })
    await shell.badge('Accessibility').should.equal('1')
    await shell.a11y.rules.should.eql(['button-name'])
    await shell.a11y.text.should.include('critical')
    await shell.a11y.text.should.include('Buttons must have')
    await shell.a11y.helpUrls.should.eql(['https://dequeuniversity.com/rules/axe/4.10/button-name'])
    await shell.a11y.markTarget('[data-testid="nameless"]')
    await waitUntil(() => posted.some(message => message.type === 'highlight' && message.selector))
    assert.deepEqual(last(), { type: 'highlight', selector: '[data-testid="nameless"]' })

    await fromCanvas({ type: 'phase', story: 'Examples/Accessibility problem', phase: 'ready' })
    await select('UI/Button')
    await fromCanvas({ type: 'phase', story: 'UI/Button', phase: 'ready' })
    await fromCanvas({ type: 'a11y:done', violations: [] })
    await shell.panelText.should.include('No problems')
  })

  test('the A11y panel says when the check failed, and a story can turn it off', async function (assert) {
    await open()
    await select('UI/Button')
    await fromCanvas({ type: 'phase', story: 'UI/Button', phase: 'ready' })
    await shell.openPanel('Accessibility')
    await fromCanvas({ type: 'a11y:failed', message: 'axe is not there' })
    await shell.panelText.should.include('axe is not there')

    jig.destroy()
    const off = { name: 'No check', parameters: { a11y: { disable: true } } }
    await open({}, buildRegistry({ off: { story: off, template: <template></template> } }))
    await select('No check')
    await fromCanvas({ type: 'phase', story: 'No check', phase: 'ready' })
    await shell.openPanel('Accessibility')
    await shell.panelText.should.equal('This story turns the check off.')
    assert.false(posted.some(message => message.type === 'a11y'))
  })

  test('the Source panel shows the story file', async function (assert) {
    await open()
    await select('UI/Button')
    await shell.openPanel('Source')
    await shell.source.source.should.include("name: 'UI/Button'")
    await shell.source.source.should.include('<DemoButton')
  })

  test('the Source panel highlights the story file', async function (assert) {
    await open()
    await select('UI/Button')
    await shell.openPanel('Source')
    await shell.source.tokens('keyword').should.include('export')
    await shell.source.tokens('string-expression').should.include("'UI/Button'")
    const module = registry.get('UI/Button')!.module
    await shell.source.source.should.equal(module.__jigSource!.trim())
  })

  test('the Machines panel shows the live chart, and sends events', async function (assert) {
    await open()
    await select('Examples/Machine')
    await shell.openPanel('Machines')
    await shell.panelText.should.include('This story names no machines.')
    await fromCanvas({
      type: 'machines',
      machines: [
        {
          name: 'light',
          configuration: ['green'],
          events: ['halt', 'next'],
          svg: '<svg><g data-state="red"><rect/></g><g data-state="green"><rect/></g></svg>',
        },
      ],
    })
    await shell.badge('Machines').should.equal('1')
    await shell.machines.machines.should.eql(['light'])
    await shell.machines.text.should.include('green')
    // The chart is SVG with no roles: no harness reaches its states, so the DOM does.
    assert.dom('[data-jig-machine="light"] g[data-state="green"]').hasClass('sy-active')
    assert.dom('[data-jig-machine="light"] g[data-state="red"]').doesNotHaveClass('sy-active')
    await shell.machines.events.should.eql(['halt', 'next'])
    listen()
    await shell.machines.send('next')
    await waitUntil(() => posted.some(message => message.type === 'machine:send'))
    assert.deepEqual(last(), { type: 'machine:send', machine: 'light', event: 'next' })
  })

  test('the start option opens a story when the URL names none', async function (assert) {
    await open({ start: 'UI/Counter' })
    assert.strictEqual(jig.machine.selected, 'UI/Counter')
    jig.destroy()
    history.replaceState(null, '', '#/story/UI/Button')
    await open({ start: 'UI/Counter' })
    assert.strictEqual(jig.machine.selected, 'UI/Button', 'a link wins')
  })
})
