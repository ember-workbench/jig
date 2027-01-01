// The real thing, end to end: the static build of test-app's stories, served from a
// sub-folder by a plain file server, in a real browser. Run `pnpm test:e2e`.
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { serve } from './static-server.mjs'

const dist = resolve(import.meta.dirname, '../test-app/dist-jig')
/** axe-core, from the dependencies of @jig-ts/ember, for a page that does not load it. */
const axe = createRequire(resolve(import.meta.dirname, '../packages/ember/package.json')).resolve(
  'axe-core/axe.min.js',
)

let browser
let server
let url
let page

before(async () => {
  assert.ok(existsSync(dist), 'Run `pnpm --filter test-app build:jig` first.')
  ;({ server, url } = await serve(dist, '/sub/folder/'))
  browser = await chromium.launch()
})

after(async () => {
  await browser?.close()
  server?.close()
})

/**
 * A new page. A request to Google Fonts gets an empty stylesheet, so the tests do not use the
 * network: the pages keep their font links, and offline a failed font is not an error.
 */
async function newPage(options) {
  const next = await browser.newPage(options)
  await next.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route =>
    route.fulfill({ status: 200, contentType: 'text/css', body: '' }),
  )
  return next
}

/** A new page for each test, with the errors that the page logs. */
async function open(hash = '') {
  page = await newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url + hash)
  await page.locator('[data-jig-shell]').waitFor()
  return errors
}

const canvas = () => page.frameLocator('iframe.jig-frame')
const phase = () => page.locator('[data-jig-phase-badge]')

async function select(name) {
  await page.locator(`[data-jig-story-link="${name}"]`).click()
}

test('the shell starts from a sub-folder and shows a story in the iframe', async () => {
  const errors = await open()
  await select('UI/Button')
  await canvas().getByRole('button', { name: 'Save' }).waitFor()
  await phase().getByText('Ready').waitFor()
  assert.equal(new URL(page.url()).hash, '#/story/UI/Button')
  assert.deepEqual(errors, [])
  await page.close()
})

test('a control change reaches the canvas, and an action comes back', async () => {
  await open('#/story/UI/Button')
  await canvas().getByRole('button', { name: 'Save' }).waitFor()
  await page.locator('[data-jig-controls] input[type="text"]').fill('Publish')
  const button = canvas().getByRole('button', { name: 'Publish' })
  await button.waitFor()
  await button.click()
  await page.locator('#jig-tab-actions .jig-badge').getByText('1').waitFor()
  await page.close()
})

test('a link with args opens the story with those args', async () => {
  await open(
    '#/story/UI/Button?args=' + encodeURIComponent('{"label":"From a link","disabled":true}'),
  )
  const button = canvas().getByRole('button', { name: 'From a link' })
  await button.waitFor()
  assert.equal(await button.isDisabled(), true)
  await page.close()
})

test('the app styles reach the canvas, and the shell styles do not', async () => {
  await open('#/story/UI/Button')
  const button = canvas().getByRole('button', { name: 'Save' })
  await button.waitFor()
  assert.equal(
    await button.evaluate(el => getComputedStyle(el).backgroundColor),
    'oklch(0.205 0 0)',
  )
  assert.equal(await canvas().locator('.jig-shell').count(), 0)
  assert.equal(
    await canvas()
      .locator('body')
      .evaluate(() => [...document.styleSheets].some(s => s.href?.includes('jig'))),
    false,
  )
  await page.close()
})

test('a mocked service applies to one story only', async () => {
  await open('#/story/App/Greeting/Signed%20in')
  await canvas().getByText('Hello, Ada.').waitFor()
  await select('App/Greeting/Signed out')
  await canvas().getByText('You are signed out.').waitFor()
  await page.close()
})

test('a broken story shows its error in the shell', async () => {
  await open('#/story/Examples/Broken')
  await page
    .locator('[data-jig-story-error]')
    .getByText(/fails in its setup/)
    .waitFor()
  await phase().getByText('Failed').waitFor()
  await page.close()
})

test('a request to the API is blocked and listed', async () => {
  await open('#/story/Examples/Blocked%20request')
  await canvas().getByText('the API answered 404').waitFor()
  await page.locator('.jig-alert--warn').getByText('/api/things').waitFor({ state: 'attached' })
  await page.close()
})

test('harnessed mocks: the Network panel lists a request, and the scenario control changes the story', async () => {
  const errors = await open('#/story/Examples/Data/Harnessed')
  await canvas().getByText('Grace').waitFor()
  await page.getByRole('tab', { name: /Network/ }).click()
  const row = page.locator('[data-jig-request="GET /api/crew"]')
  await row.getByText('200').waitFor()
  await row.getByText('GET /api/crew').last().waitFor()
  // The mock patches the canvas window only: the shell keeps its own fetch.
  assert.ok(await page.evaluate(() => /native code/.test(String(globalThis.fetch))))
  assert.ok(
    !(await page
      .frame({ url: /jig-canvas/ })
      .evaluate(() => /native code/.test(String(globalThis.fetch)))),
  )

  await page.getByRole('tab', { name: /Controls/ }).click()
  await page.locator('[data-jig-controls] select').selectOption('error')
  await canvas().getByText('failed: 500').waitFor()
  await page.getByRole('tab', { name: /Network/ }).click()
  await page.locator('[data-jig-request="GET /api/crew"]').getByText('500').waitFor()
  assert.deepEqual(errors, [])
  await page.close()
})

test('the Network panel shows a blocked request in red', async () => {
  await open('#/story/Examples/Blocked%20request')
  await canvas().getByText('the API answered 404').waitFor()
  await page.getByRole('tab', { name: /Network/ }).click()
  const cell = page.locator('[data-jig-request][data-jig-blocked="true"]').getByText('Blocked')
  await cell.waitFor()
  assert.equal(await cell.evaluate(el => getComputedStyle(el).color), 'rgb(185, 28, 28)')
  await page.close()
})

test('a link in a story does not replace the story', async () => {
  await open('#/story/UI/Link')
  const ignored = page.waitForEvent('console', {
    predicate: message => message.text().includes('Ignored a transition to the "about" route'),
    timeout: 5000,
  })
  await canvas().getByRole('link', { name: 'About' }).click()
  await ignored
  // The link of a route that is open has the class `active`. The transition ends before this frame.
  const active = await canvas()
    .locator('body')
    .evaluate(async body => {
      for (const _ of [1, 2]) await new Promise(frame => globalThis.requestAnimationFrame(frame))
      return body.querySelectorAll('a.active').length
    })
  assert.equal(active, 0)
  await canvas().getByText('A link to an app route renders').waitFor()
  await page.close()
})

test('the canvas page alone shows one story: the URL for screenshots', async () => {
  page = await newPage()
  await page.goto(
    `${url}?jig-canvas&story=UI/Button&args=${encodeURIComponent('{"label":"Alone"}')}`,
  )
  await page.getByRole('button', { name: 'Alone' }).waitFor()
  assert.equal(await page.locator('.jig-shell').count(), 0)
  await page.close()
})

test('the back button returns to the story before', async () => {
  await open('#/story/UI/Button')
  await canvas().getByRole('button', { name: 'Save' }).waitFor()
  await select('UI/Counter')
  await canvas().getByRole('button', { name: 'Add 1' }).waitFor()
  await page.goBack()
  await canvas().getByRole('button', { name: 'Save' }).waitFor()
  await page.close()
})

test('the toolbar sets the theme, background and size of the canvas', async () => {
  await open('#/story/UI/Button')
  await canvas().getByRole('button', { name: 'Save' }).waitFor()
  await page.locator('[data-jig-tool="theme"] select').selectOption('dark')
  await page.locator('[data-jig-tool="background"] select').selectOption('dark')
  await page.locator('[data-jig-tool="viewport"] select').selectOption('phone')
  await canvas().locator('html[data-theme="dark"]').waitFor()
  assert.equal(
    await canvas()
      .locator('body')
      .evaluate(el => getComputedStyle(el).backgroundColor),
    'rgb(15, 23, 42)',
  )
  assert.equal(await page.locator('iframe.jig-frame').evaluate(el => el.clientWidth), 390)
  // The canvas keeps the story: a toolbar change does not load it again.
  await canvas().getByRole('button', { name: 'Save' }).waitFor()
  await page.close()
})

test('a play function runs in the canvas, and its steps show in the Interactions panel', async () => {
  await open('#/story/UI/Counter/Adds%20twice')
  await phase().getByText('Played').waitFor()
  assert.equal(await canvas().getByRole('status').textContent(), '4')
  await page.getByRole('tab', { name: /Interactions/ }).click()
  await page.locator('[data-jig-step="passed"]').getByText('counter.add(2)').waitFor()

  await select('Examples/Failing play')
  await phase().getByText('Failed').waitFor()
  await page.locator('[data-jig-step="failed"]').getByText('expected 5, saw 1').waitFor()
  await page.close()
})

test('the A11y panel lists real axe-core problems, and marks one in the canvas', async () => {
  await open('#/story/Examples/Accessibility%20problem')
  await page.getByRole('tab', { name: /Accessibility/ }).click()
  const rule = page.locator('[data-jig-violation="button-name"]')
  await rule.waitFor()
  await rule.locator('[data-jig-target]').first().click()
  await canvas()
    .locator('[data-jig-highlight][data-testid="nameless"]')
    .waitFor({ state: 'attached' })

  await select('UI/Button')
  await page.getByText(/No problems found/).waitFor()
  await page.close()
})

/** Sends messages to the canvas as the shell does, and gives the replies of `types`. */
const ask = (messages, types, ms) =>
  page.evaluate(
    async ([messages, types, ms]) => {
      const canvas = document.querySelector('iframe.jig-frame').contentWindow
      const replies = []
      const note = event => {
        const message = event.data?.message
        if (event.source === canvas && types.includes(message?.type)) replies.push(message)
      }
      globalThis.addEventListener('message', note)
      for (const message of messages) canvas.postMessage({ jig: 1, message }, '*')
      await new Promise(resolve => globalThis.setTimeout(resolve, ms))
      globalThis.removeEventListener('message', note)
      return replies
    },
    [messages, types, ms],
  )

test('two accessibility checks at the same time give one result: the last one', async () => {
  await open('#/story/Examples/Accessibility problem')
  await phase().getByText('Ready').waitFor()
  await page.locator('#jig-tab-a11y .jig-badge').waitFor()
  const check = { type: 'a11y' }
  const replies = await ask([check, check, check], ['a11y:done', 'a11y:failed'], 1500)
  assert.deepEqual(
    replies.map(reply => reply.type),
    ['a11y:done'],
  )
  assert.ok(replies[0].violations.length)
  await page.close()
})

test('an uncaught error fails the story, but a ResizeObserver notice does not', async () => {
  await open('#/story/UI/Button')
  await phase().getByText('Ready').waitFor()
  const frame = page.frames().find(item => item.url().includes('jig-canvas'))
  const fire = message =>
    frame.evaluate(
      text => void globalThis.dispatchEvent(new ErrorEvent('error', { message: text })),
      message,
    )
  await fire('ResizeObserver loop completed with undelivered notifications.')
  await fire('ResizeObserver loop limit exceeded')
  await page.waitForTimeout(200)
  assert.equal(await phase().textContent(), 'Ready')
  await fire('ResizeObserver is not defined')
  await phase().getByText('Failed').waitFor()
  await page.close()
})

test('a step with no await does not fail the story that comes after it', async () => {
  await open('#/story/Examples/Step%20with%20no%20await')
  await phase().getByText('Played').waitFor()
  await select('UI/Button')
  await phase().getByText('Ready').waitFor()
  // The step of the story before ends now, on the stage of the new story.
  await page.waitForTimeout(1500)
  assert.equal(await phase().textContent(), 'Ready')
  await page.close()
})

test('the canvas alone: a story that does not exist fails, and args that are not JSON give the defaults', async () => {
  page = await newPage()
  const phaseIs = value => page.locator(`html[data-jig-phase="${value}"]`).waitFor()
  await page.goto(`${url}?jig-canvas&story=No/Such`)
  await phaseIs('failed')
  await page.getByText('There is no story named "No/Such".').waitFor()
  await page.goto(`${url}?jig-canvas&story=UI/Button&args=nonsense`)
  await phaseIs('ready')
  await page.getByRole('button', { name: 'Save' }).waitFor()
  await page.goto(`${url}?jig-canvas`)
  await page.locator('body.ember-application').waitFor({ state: 'attached' })
  assert.equal(await page.locator('html').getAttribute('data-jig-phase'), null)
  await page.close()
})

test('the shell runs the play function again', async () => {
  await open('#/story/Examples/Failing play')
  await phase().getByText('Failed').waitFor()
  await page.getByRole('tab', { name: /Interactions/ }).click()
  const failed = page.locator('[data-jig-step="failed"]')
  await failed.getByText('expected 5, saw 1').waitFor()
  await page.getByRole('button', { name: 'Run again' }).click()
  await failed.getByText('expected 5, saw 2').waitFor()
  await page.close()
})

test('a blocked request adds no listener to the canvas', async () => {
  page = await newPage()
  await page.addInitScript(() => {
    const add = globalThis.addEventListener
    globalThis.messageListeners = 0
    globalThis.addEventListener = function (type, ...rest) {
      if (type === 'message') globalThis.messageListeners++
      return add.call(this, type, ...rest)
    }
  })
  await page.goto(`${url}#/story/UI/Button`)
  await phase().getByText('Ready').waitFor()
  const frame = page.frames().find(item => item.url().includes('jig-canvas'))
  const count = () =>
    frame.evaluate(async () => {
      await fetch('/api/x')
      return globalThis.messageListeners
    })
  const first = await count()
  assert.equal(await count(), first)
  await page.locator('.jig-alert--warn').getByText('(2)').waitFor()
  await page.close()
})

test('the Source panel shows the story file', async () => {
  await open('#/story/UI/Button')
  await page.getByRole('tab', { name: 'Source' }).click()
  await page.locator('[data-jig-source]').getByText("name: 'UI/Button'").waitFor()
  await page.close()
})

/** The color-contrast problems of the elements of `selector`, from axe-core. */
async function contrast(frame, selector) {
  if (!(await frame.evaluate(() => 'axe' in globalThis))) await frame.addScriptTag({ path: axe })
  return frame.evaluate(
    async selector =>
      (await globalThis.axe.run(selector, { runOnly: ['color-contrast'] })).violations.flatMap(v =>
        v.nodes.map(node => node.target.join(' ')),
      ),
    selector,
  )
}

test('the Source panel highlights the code, with enough contrast in light and dark', async () => {
  await open('#/story/UI/Button')
  await page.getByRole('tab', { name: 'Source' }).click()
  const keyword = page.locator('[data-jig-source] .jig-code-keyword').first()
  await keyword.waitFor()
  const colours = {}
  for (const theme of ['light', 'dark']) {
    await page.locator('[data-jig-tool="shell-theme"] select').selectOption(theme)
    await page.locator(`[data-jig-shell][data-jig-theme="${theme}"]`).waitFor()
    colours[theme] = await keyword.evaluate(element => getComputedStyle(element).color)
    assert.deepEqual(await contrast(page, '[data-jig-source]'), [], theme)
  }
  assert.notEqual(colours.light, colours.dark)
  await page.close()
})

test('a docs page highlights its code, with enough contrast in each app theme', async () => {
  await open('#/story/Markdown/Docs')
  const docs = canvas().locator('[data-jig-docs]')
  await docs.locator('pre .jig-code-keyword').first().waitFor()
  await docs.locator('details summary').first().click()
  await docs.locator('details pre .jig-code-keyword').first().waitFor()
  const frame = page.frames().find(f => f.url().includes('jig-canvas'))
  for (const theme of ['light', 'dark']) {
    await page.locator('[data-jig-tool="theme"] select').selectOption(theme)
    await canvas().locator(`html[data-theme="${theme}"]`).waitFor({ state: 'attached' })
    assert.deepEqual(await contrast(frame, '[data-jig-docs] pre'), [], theme)
  }
  await page.close()
})

test('a docs page shows the stories of a folder, and its links open a story in the shell', async () => {
  await open('#/story/UI/Docs')
  await canvas().locator('[data-jig-docs-prose]').getByText('UI').first().waitFor()
  await canvas().locator('[data-jig-docs-story="UI/Button"] button.demo-button').waitFor()
  await canvas()
    .locator('[data-jig-docs-story="UI/Counter"]')
    .getByRole('link', { name: 'Open the story' })
    .click()
  await page.waitForURL(/#\/story\/UI\/Counter$/)
  await page.locator('[data-jig-shell]').waitFor()
  await canvas().getByRole('button', { name: 'Add 1' }).waitFor()
  await page.close()
})

test('a *.story.md story works as a story: canvas, controls and source', async () => {
  const errors = await open('#/story/Markdown/Badge')
  await canvas().getByTestId('badge').getByText('New (3)').waitFor()
  await page.locator('[data-jig-controls] input[type="text"]').fill('Hot')
  await canvas().getByTestId('badge').getByText('Hot (3)').waitFor()
  await page.getByRole('tab', { name: 'Source' }).click()
  await page.locator('[data-jig-source]').getByText('name: Markdown/Badge').waitFor()
  assert.deepEqual(errors, [])
  await page.close()
})

test('a Kolay-style docs page embeds a story and renders a live block', async () => {
  const errors = await open('#/story/Markdown/Docs')
  const prose = canvas().locator('[data-jig-docs-prose]')
  await prose.getByTestId('badge').waitFor()
  await prose.locator('[data-jig-docs-live]').getByRole('button', { name: 'Live button' }).waitFor()
  await prose.locator('pre').getByText('<DemoButton @size="sm">Live button</DemoButton>').waitFor()
  await canvas()
    .locator('[data-jig-docs-story="Markdown/Badge"] [data-jig-docs-story-prose]')
    .getByText('marks an item')
    .waitFor()
  assert.deepEqual(errors, [])
  await page.close()
})

test('jig-snapshot adds baselines, finds a change, and skips what a story asks', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { snapshot } = await import('../packages/snapshot/dist/index.js')
  const dir = mkdtempSync(join(tmpdir(), 'jig-shots-'))

  const first = await snapshot({ dist, dir, filter: 'ui' })
  assert.ok(first.added.includes('UI/Button'))
  assert.ok(first.added.includes('UI/Docs'))
  assert.deepEqual(first.changed, [])
  assert.deepEqual(first.failed, [])

  const second = await snapshot({ dist, dir, filter: 'ui' })
  assert.deepEqual(second.added, [])
  assert.ok(second.same.includes('UI/Button'))

  // A white baseline in place of the button: the run must find the change.
  const { PNG } = await import('pngjs')
  const white = new PNG({ width: 1024, height: 768 })
  white.data.fill(255)
  writeFileSync(join(dir, 'ui-button.png'), PNG.sync.write(white))
  const third = await snapshot({ dist, dir, filter: 'ui button' })
  assert.deepEqual(third.changed, ['UI/Button'])

  const fourth = await snapshot({ dist, dir, filter: 'examples' })
  assert.ok(fourth.skipped.includes('Examples/Broken'))
  assert.ok(fourth.skipped.includes('Examples/Accessibility problem'))
  assert.deepEqual(fourth.failed, [])
})

test('jig-design-system exports the stories and tokens, and a kitchen sink that opens from a file', async () => {
  const { mkdtempSync, readFileSync, readdirSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const { exportDesignSystem } = await import('../packages/snapshot/dist/index.js')
  const out = mkdtempSync(join(tmpdir(), 'jig-ds-'))

  const report = await exportDesignSystem({ dist, out, title: 'Jig Demo' })
  assert.deepEqual(report.failed, ['Examples/Broken', 'Examples/Failing play'])
  assert.ok(report.exported.includes('UI/Button'))
  assert.ok(!report.exported.some(name => name.startsWith('Guide/') || name.endsWith('/Docs')))

  const project = join(out, 'project')
  const read = path => readFileSync(join(project, path), 'utf8')
  const index = JSON.parse(read('design-system.json'))
  assert.equal(index.title, 'Jig Demo')
  assert.equal(index.namespace, 'JigDemo')
  const tokens = JSON.parse(read('tokens.json'))
  assert.deepEqual(
    tokens.color.themes.map(theme => theme.id),
    ['light', 'dark'],
  )
  const background = tokens.color.tokens.find(token => token.name === 'background')
  assert.notEqual(background.value.light, background.value.dark)
  assert.ok(Array.isArray(tokens.radius.tokens))
  const components = readdirSync(join(project, 'components'))
  for (const name of ['Button', 'Counter', 'Greeting', 'Cover', 'bundle.css'])
    assert.ok(components.includes(name), name)
  assert.match(
    read('components/Counter/preview.html').split('\n')[0],
    /^<!-- @dsCard group="UI" height=\d+ subtitle="Counter, Adds twice" -->$/,
  )
  assert.match(read('components/Counter/README.md'), /\| `step` \| `number` \| `1` \|/)
  assert.match(
    read('components/Button/README.md'),
    /## Actions[\s\S]*\| Button \| `onClick` \| Called when the button is clicked\. \|/,
  )
  assert.match(read('components/Counter/README.md'), /\| Counter \| `onChange` \|/)
  assert.ok(!report.notExported.some(item => item.includes('actions')), report.notExported)
  assert.match(read('components/Cover/preview.html'), /<!-- Cover derivation/)
  const all = readdirSync(project, { recursive: true }).map(String)
  for (const name of ['manifest.json', 'tokens.css', 'api']) assert.ok(!all.includes(name), name)

  page = await newPage()
  const errors = []
  page.on('console', message => message.type() === 'error' && errors.push(message.text()))
  page.on('pageerror', error => errors.push(error.message))
  const sink = readFileSync(join(out, 'kitchen-sink.html'), 'utf8')
  assert.match(sink, /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\//)
  await page.goto(pathToFileURL(join(out, 'kitchen-sink.html')).href)
  const shown = await page
    .locator('[data-jig-ks-story]')
    .evaluateAll(stories => stories.map(story => story.getAttribute('data-jig-ks-story')))
  assert.deepEqual(shown.toSorted(), report.exported.toSorted())
  await page.getByRole('button', { name: 'Save' }).first().waitFor()
  await page.locator('[data-jig-ks-theme]').selectOption('dark')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  assert.deepEqual(errors, [])
  await page.close()
})

test('the showcase mode plays a story at a visible pace, with a caption and a cursor, in a loop', async () => {
  page = await newPage()
  await page.goto(`${url}?jig-canvas&showcase&story=${encodeURIComponent('UI/Counter/Adds twice')}`)
  const caption = page.locator('[data-jig-caption]')
  await caption.getByText('counter.add(2)').waitFor()
  await page.locator('[data-jig-cursor]').waitFor({ state: 'attached' })
  await page.getByRole('status').getByText('4').waitFor()
  // The loop starts the story again: the count goes back to 0, then up to 4.
  await page.getByRole('status').getByText('0').waitFor({ timeout: 10_000 })
  await page.getByRole('status').getByText('4').waitFor({ timeout: 10_000 })
  await page.close()
})

test('with reduced motion, the showcase plays once and stops', async () => {
  page = await newPage({ reducedMotion: 'reduce' })
  await page.goto(`${url}?jig-canvas&showcase&story=${encodeURIComponent('UI/Counter/Adds twice')}`)
  await page.getByRole('status').getByText('4').waitFor()
  // A loop shows the story again: the page changes, and the count goes from 0 to 4 again.
  await page.evaluate(() => {
    globalThis.changes = 0
    new MutationObserver(() => globalThis.changes++).observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    })
  })
  await page.waitForTimeout(4000)
  assert.equal(await page.evaluate(() => globalThis.changes), 0)
  assert.equal(await page.getByRole('status').textContent(), '4')
  await page.close()
})

test('<jig-showcase> embeds a story of a Jig build in any page', async () => {
  page = await newPage()
  await page.setContent(
    `<jig-showcase src="${url}" story="UI/Button" args='{"label":"Embedded"}' title="A button"></jig-showcase>`,
  )
  await page.addScriptTag({
    path: resolve(import.meta.dirname, '../packages/showcase/dist/index.js'),
    type: 'module',
  })
  const frame = page.locator('jig-showcase iframe')
  await frame.waitFor()
  assert.equal(await frame.getAttribute('title'), 'A button')
  assert.match(await frame.getAttribute('src'), /\?jig-canvas&showcase&story=UI%2FButton&args=/)
  await page.frameLocator('jig-showcase iframe').getByRole('button', { name: 'Embedded' }).waitFor()
  await page.close()
})

test('the landing page shows a drawing of the workshop, and its button opens the live demo', async () => {
  const site = resolve(import.meta.dirname, '../docs/site')
  assert.ok(existsSync(resolve(site, 'guide/index.html')), 'Run `pnpm site:build` first.')
  const { server: siteServer, url: siteUrl } = await serve(site, '/jig/')
  try {
    page = await newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(siteUrl)
    const art = page.locator('.stage[role="img"]')
    await art.getByText('Adds twice', { exact: true }).waitFor()
    await page.locator('header.top').getByRole('link', { name: 'Open the live demo' }).click()
    await page.locator('[data-jig-shell]').waitFor()
    assert.deepEqual(errors, [])
    await page.close()
  } finally {
    siteServer.close()
  }
})

test('the Machines panel shows the live chart of a story machine, and drives it', async () => {
  await open('#/story/Examples/Machine')
  await page.getByRole('tab', { name: /Machines/ }).click()
  const panel = page.locator('[data-jig-machine="light"]')
  await panel.locator('g.sy-active[data-state="red"]').waitFor({ state: 'attached' })
  await panel.locator('[data-jig-event="next"]').click()
  await canvas().getByText('The light is green.').waitFor()
  await panel.locator('g.sy-active[data-state="green"]').waitFor({ state: 'attached' })
  await canvas().getByRole('button', { name: 'Halt' }).click()
  await panel.locator('g.sy-active[data-state="red"]').waitFor({ state: 'attached' })
  await page.close()
})

test('the guide opens on its first page, and lists its pages in order', async () => {
  await open()
  await canvas().getByRole('heading', { level: 1, name: 'Install' }).waitFor()
  const guide = await page
    .locator('[data-jig-story-link^="Guide/"]')
    .evaluateAll(links => links.map(link => link.getAttribute('data-jig-story-link')))
  assert.deepEqual(guide, [
    'Guide/Install',
    'Guide/Write a story',
    'Guide/Setup and mocks',
    'Guide/Play functions',
    'Guide/Tests and screenshots',
    'Guide/Accessibility',
    'Guide/Themes and translation',
    'Guide/Markdown pages and stories',
    'Guide/Export a design system',
    'Guide/Mock the backend with harnessed',
  ])
  await page.close()
})

test('the landing page: the header, the footer, / and Ctrl+K (⌘K) open the Scribe palette, and a hit goes to its heading', async () => {
  const site = resolve(import.meta.dirname, '../docs/site')
  const { indexOf } = await import('./scribe-palette/index.mjs')
  writeFileSync(resolve(site, 'search-index.json'), JSON.stringify(indexOf()))
  const landing = await serve(site, '/jig/')
  page = await newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(landing.url)
  const search = page.getByRole('combobox', { name: 'Search the guide' })
  for (const place of ['.wb-header', '.wb-footer']) {
    await page.locator(`${place} .wb-search`).click()
    await search.waitFor()
    await page.keyboard.press('Escape')
    await search.waitFor({ state: 'hidden' })
  }
  await page.keyboard.press('/')
  await search.waitFor()
  await page.keyboard.press('Escape')
  await search.waitFor({ state: 'hidden' })
  await page.keyboard.press('ControlOrMeta+k')
  await search.waitFor()
  await page.keyboard.type('qunit')
  await page.getByRole('option', { name: /Stories run as QUnit tests/ }).click()
  await page.waitForURL(/#testing$/)
  assert.deepEqual(errors, [])
  await page.close()
  landing.server.close()
})
