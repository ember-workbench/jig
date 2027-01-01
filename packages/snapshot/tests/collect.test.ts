// @vitest-environment jsdom
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// A scripted page: `evaluate` runs the function in jsdom, the way the browser runs it, and
// `goto` puts the HTML of the story in the document.
interface Scenario {
  names: string[]
  options: string[]
  title: string
  bodies: Record<string, { body: string; phase?: string }>
  themeValues: Record<string, Record<string, string>>
  /** A theme that applies only with its class on `<html>`, or only with the dark media query. */
  gate?: Record<string, 'class' | 'media'>
}

const state = vi.hoisted(() => ({
  scenario: undefined as unknown,
  closed: 0,
  calls: [] as string[],
  media: [] as string[],
  noBrowser: false,
  pageOptions: undefined as unknown,
}))

vi.mock('playwright', () => ({
  chromium: {
    launch: async () => {
      if (state.noBrowser) throw new Error('no browser')
      return {
        newPage: async (options: unknown) => {
          state.pageOptions = options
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
        state.calls.push('server.close')
      },
    },
  }),
}))

function scenario(): Scenario {
  return state.scenario as Scenario
}

function makePage() {
  let phase = 'ready'
  return {
    goto: async (url: string) => {
      state.calls.push(`goto ${url}`)
      const story = decodeURIComponent(/story=(.*)$/.exec(url)?.[1] ?? '')
      const entry = scenario().bodies[story]
      if (entry) {
        document.body.innerHTML = entry.body
        phase = entry.phase ?? 'ready'
      }
    },
    title: async () => scenario().title,
    emulateMedia: async ({ colorScheme }: { colorScheme: string }) => {
      state.media.push(colorScheme)
    },
    evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) => fn(arg),
    locator: (selector: string) => ({
      waitFor: async () => undefined,
      getAttribute: async () => phase,
      evaluateAll: async (fn: (items: unknown[]) => unknown) => {
        if (selector.includes('story-link'))
          return fn(scenario().names.map(name => ({ getAttribute: () => name })))
        return fn(scenario().options.map(value => ({ value })))
      },
    }),
  }
}

/** The computed values of the custom properties follow the theme on `<html>`. */
function stubStyle() {
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (element: Element, pseudo?: string | null) => {
      const style = real(element, pseudo)
      const theme = document.documentElement.dataset['theme'] ?? ''
      const gate = scenario().gate?.[theme]
      const open =
        gate === undefined ||
        (gate === 'class'
          ? document.documentElement.classList.contains(theme)
          : state.media.at(-1) === 'dark')
      const values = (open ? scenario().themeValues[theme] : scenario().themeValues['light']) ?? {}
      return new Proxy(style, {
        get(target, key) {
          if (key === 'getPropertyValue')
            return (name: string) => values[name] ?? target.getPropertyValue(name)
          const value = Reflect.get(target, key) as unknown
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    },
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('class')
  state.calls = []
  state.media = []
  state.noBrowser = false
  state.closed = 0
})

const CSS = `
:root { --space-five: 5px; --space-four: 4px; --pad-many: 1px; --space-solo: 2px; --user: var(--space-solo) var(--pad-many); --bg: #fff; --fg: #111; --pad: 4px; --alias: var(--bg); --gap: calc(var(--pad) * 2); }
.bg { background: url(a.png), url("data:text/plain,x"), url(#frag); }
.five { padding: var(--space-five); margin: var(--space-five); top: var(--space-five); left: var(--space-five); right: var(--space-five); }
.four { padding: var(--space-four); margin: var(--space-four); top: var(--space-four); left: var(--space-four); }
.p { padding: var(--pad-many); margin: var(--pad-many); top: var(--pad-many); left: var(--pad-many); right: var(--pad-many); }
@media (prefers-color-scheme: dark) { :root { --bg: #000; } }
.jig-chrome { color: red; }
.btn { background: var(--bg); color: var(--fg); padding: var(--pad); }
.u1,.u2,.u3,.u4,.u5 { margin: var(--pad-many); }
.u1 { color: var(--pad-many); }
[data-theme] { color: blue; }
@media (min-width: 10px) { .btn { margin: var(--pad); } .jig-x { color: red; } }
@media (min-width: 99999px) { .jig-y { color: red; } }
`

const BUTTON = `<div data-jig-story>
  <button class="btn" id="ember12">Go</button><input value="x"><input type="checkbox" checked>
  <input type="radio"><textarea>hello</textarea><select><option selected>A</option><option>B</option></select>
  <img src="a.png"><a href="blob:x" src="blob:y" id="keep">l</a><!-- note -->
  <i data-jig-highlight="1" id="emberx"></i></div>`

const DOCS = `<div data-jig-story><div data-jig-docs>
  <div data-jig-docs-prose><p>  The   button
  docs. More.</p></div>
  <section data-jig-docs-story="UI/Button/Primary" data-jig-docs-actions-listed>
    <div data-jig-docs-story-prose><p>Primary one. Second.</p></div>
    <table><tbody><tr><td>label</td><td>string | number</td><td>Go</td><td>The label</td></tr>
    <tr><td>size</td><td>number</td><td>1</td><td>Size</td></tr></tbody></table>
    <table data-jig-docs-actions><tbody><tr><td>onClick</td><td>Fires</td></tr></tbody></table>
  </section></div></div>`

function setup(overrides: Partial<Scenario> = {}): Scenario {
  document.head.innerHTML = `<style>${CSS}</style>`
  const value: Scenario = {
    names: ['UI/Button/Primary', 'UI/Button/Docs', 'UI/Broken'],
    options: ['', 'light', 'dark'],
    title: 'Acme',
    bodies: {
      'UI/Button/Primary': { body: BUTTON },
      'UI/Button/Docs': { body: DOCS },
      'UI/Broken': { body: '', phase: 'failed' },
    },
    themeValues: {
      light: {
        '--bg': '#fff',
        '--fg': '#111',
        '--pad': '4px',
        '--alias': '#fff',
        '--gap': 'calc(4px * 2)',
      },
      dark: {
        '--bg': '#000',
        '--fg': '#111',
        '--pad': '4px',
        '--alias': '#000',
        '--gap': 'calc(4px * 2)',
      },
    },
    ...overrides,
  }
  state.scenario = value
  stubStyle()
  return value
}

const out = () => join(mkdtempSync(join(tmpdir(), 'jig-collect-')), 'ds')

describe('componentPath', () => {
  it('keeps the folder of a story of three parts or more, and a short name whole', async () => {
    const { componentPath } = await import('../src/collect')
    expect(componentPath('UI/Button/Primary')).toBe('UI/Button')
    expect(componentPath('A/B/C/D')).toBe('A/B/C')
    expect(componentPath('UI/Button')).toBe('UI/Button')
    expect(componentPath('Solo')).toBe('Solo')
  })
})

/** Every file of a run and the report, with the time stamps made equal. */
function dump(dir: string, report: unknown, files: string[]): string {
  const stamp = /\d{4}-\d\d-\d\dT[\d:.]+Z/g
  const parts = files.map(
    file => `=== ${file}\n${readFileSync(join(dir, file), 'utf8').replace(stamp, 'TIME')}`,
  )
  const readme = readFileSync(join(dir, 'kitchen-sink.html'), 'utf8').replace(stamp, 'TIME')
  return `${JSON.stringify(report, null, 1)}\n${parts.join('\n')}\n=== sink\n${readme}`
}

describe('exportDesignSystem', () => {
  it('exports stories, docs, tokens and CSS, and closes the browser and the server', async () => {
    setup()
    const { exportDesignSystem } = await import('../src/collect')
    const seen: [string, string][] = []
    const dir = out()
    const report = await exportDesignSystem({
      dist: '/nowhere',
      out: dir,
      onStory: (story, status) => seen.push([story, status]),
    })
    expect(seen).toEqual([
      ['UI/Button/Primary', 'exported'],
      ['UI/Button/Docs', 'docs'],
      ['UI/Broken', 'failed'],
    ])
    expect(report.exported).toEqual(['UI/Button/Primary'])
    expect(report.failed).toEqual(['UI/Broken'])
    expect(report.components).toBe(1)
    expect(report.tokens).toBe(8)
    expect(report.notExported).toEqual([
      '`--user`: `var(--space-solo) var(--pad-many)` is not a valid colour, and has no token family.',
      '`--gap`: `calc(4px * 2)` is not a valid value.',
      'The story "UI/Broken": it failed in the canvas.',
    ])
    expect(state.closed).toBe(1)
    expect(state.calls).toContain('server.close')
    expect(report.files.at(-1)).toBe('project/design-system.json')
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('uses the title option, the viewport and one theme that the page does not switch', async () => {
    setup({ options: ['', 'light'], themeValues: { light: { '--bg': '#fff' } } })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({
      dist: '/nowhere',
      out: dir,
      title: 'Mine',
      viewport: { width: 10, height: 20 },
    })
    expect(state.pageOptions).toEqual({ viewport: { width: 10, height: 20 } })
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('tries a class and the media query for a theme, and keeps the first that changes a value', async () => {
    setup({
      options: [],
      themeValues: {
        light: { '--bg': '#fff', '--fg': '#111' },
        dark: { '--bg': '#000', '--fg': '#eee' },
      },
      gate: { dark: 'class' },
    })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({ dist: '/nowhere', out: dir })
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('uses the dark media query when no class changes a value', async () => {
    setup({
      options: ['', 'light', 'dark'],
      themeValues: {
        light: { '--bg': '#fff', '--fg': '#111' },
        dark: { '--bg': '#000', '--fg': '#eee' },
      },
      gate: { dark: 'media' },
    })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({ dist: '/nowhere', out: dir })
    expect(state.media).toContain('dark')
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('takes a theme whose name cannot be a class', async () => {
    setup({
      options: ['light', 'high contrast'],
      themeValues: { light: { '--bg': '#fff' }, 'high contrast': { '--bg': '#000' } },
    })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    await exportDesignSystem({ dist: '/nowhere', out: dir })
    const tokens = JSON.parse(readFileSync(join(dir, 'project/tokens.json'), 'utf8')) as {
      color: { themes: { id: string }[] }
    }
    expect(tokens.color.themes.map(theme => theme.id)).toEqual(['light', 'high contrast'])
  })

  it('keeps a token that a component sets for itself, and takes out the theme rules', async () => {
    setup()
    const rules = [
      ':root { --bg: #fff; --fg: #111; }',
      '.dark { --bg: #000; }',
      '[data-theme="dark"] { --bg: #000; }',
      '[data-theme] { --fg: #111; }',
      'html.x { --fg: #222; background: url("page.png"); }',
      '.card { --bg: #eee; }',
      '.dark .card { --bg: #333; }',
      '.hero { background: url("hero.png"); }',
    ]
    document.head.innerHTML = `<style>${rules.join('\n')}</style>`
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    await exportDesignSystem({ dist: '/nowhere', out: dir })
    expect(
      readFileSync(join(dir, 'project/components/bundle.css'), 'utf8').replace(/\s+/g, ' ').trim(),
    ).toBe(
      'html.x { background: url("http://localhost:3000/page.png"); } ' +
        '.card { --bg: #eee; } .dark .card { --bg: #333; } ' +
        '.hero { background: url("http://localhost:3000/hero.png"); }',
    )
  })

  it('leaves out a theme that no try changes, and a media try only for dark', async () => {
    setup({
      options: ['', 'light', 'night'],
      themeValues: { light: { '--bg': '#fff' }, night: { '--bg': '#000' } },
      gate: { night: 'class' },
    })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({ dist: '/nowhere', out: dir })
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('names a story with no docs, a build with no action lists, and the same name twice', async () => {
    setup({
      names: [
        'UI/Card/A',
        'UI/Card/B',
        'Other/Card/C',
        'Third/Card/D',
        'W/Other/Card/E',
        'V/Other/Card/F',
        'Solo',
        'Cover',
      ],
      title: '',
      bodies: {
        'UI/Card/A': { body: '<div data-jig-story><b>a</b></div>' },
        'UI/Card/B': { body: '<div data-jig-story><b>b</b></div>' },
        'Other/Card/C': { body: '<div data-jig-story><b>c</b></div>' },
        'Third/Card/D': { body: '<div data-jig-story><b>d</b></div>' },
        'W/Other/Card/E': { body: '<div data-jig-story><b>e</b></div>' },
        'V/Other/Card/F': { body: '<div data-jig-story><b>f</b></div>' },
        Solo: { body: '<div data-jig-story><b>s</b></div>' },
        Cover: { body: '<p>no story root</p>' },
      },
    })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({ dist: '/nowhere', out: dir })
    expect(report.notExported.join('\n')).toContain('do not list them')
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('lists the actions of a story that has no docs page when other stories have one', async () => {
    setup({
      names: ['UI/Button/Docs', 'UI/Button/Primary', 'UI/Button/Other'],
      bodies: {
        'UI/Button/Docs': { body: DOCS },
        'UI/Button/Primary': { body: '<div data-jig-story><b>p</b></div>' },
        'UI/Button/Other': { body: '<div data-jig-story><b>o</b></div>' },
      },
    })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({ dist: '/nowhere', out: dir })
    expect(report.notExported).toContain(
      'The actions of the story "UI/Button/Other": it has no docs page.',
    )
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('opens the first story again for the tokens, also when its name is empty', async () => {
    setup({
      names: [''],
      bodies: { '': { body: '<div data-jig-story><b>a</b></div>' } },
    })
    const { exportDesignSystem } = await import('../src/collect')
    await exportDesignSystem({ dist: '/nowhere', out: out() })
    expect(state.calls.filter(call => call.endsWith('?jig-canvas&story='))).toHaveLength(2)
  })

  it('puts the images of the build into the HTML, and keeps a link that it cannot read', async () => {
    const image = (path: string) => `<img src="http://127.0.0.1:1/${path}">`
    const dist = mkdtempSync(join(tmpdir(), 'jig-dist-'))
    writeFileSync(join(dist, 'a b.PNG'), 'png')
    writeFileSync(join(dist, 'data.bin'), 'bin')
    const html = `${image('a%20b.PNG?v=1')}${image('none.png')}${image('data.bin')}${image('50%.png')}`
    setup({ names: ['UI/A'], bodies: { 'UI/A': { body: `<div data-jig-story>${html}</div>` } } })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    await exportDesignSystem({ dist, out: dir })
    expect(readFileSync(join(dir, 'project/components/A/preview.html'), 'utf8')).toContain(
      html.replace('http://127.0.0.1:1/a%20b.PNG?v=1', 'data:image/png;base64,cG5n'),
    )
  })

  it('closes the server when the browser does not start', async () => {
    setup()
    state.noBrowser = true
    const { exportDesignSystem } = await import('../src/collect')
    await expect(exportDesignSystem({ dist: '/nowhere', out: out() })).rejects.toThrow('no browser')
    expect(state.calls).toEqual(['server.close'])
  })

  it('exports a build with no stories and keeps the docs prose of a folder', async () => {
    setup({
      names: ['UI/Button/Docs'],
      bodies: { 'UI/Button/Docs': { body: DOCS } },
    })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({ dist: '/nowhere', out: dir })
    expect(report.exported).toEqual([])
    expect(report.components).toBe(0)
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })

  it('reads the CSS of sheets: imports, fonts and a sheet from another origin', async () => {
    setup()
    const sheet = (href: string | null, rules: () => unknown) => ({
      href,
      get cssRules() {
        return rules()
      },
    })
    const importRule = (href: string, inner: unknown) =>
      Object.defineProperties(Object.create(CSSImportRule.prototype) as object, {
        href: { value: href },
        styleSheet: { value: inner },
      })
    const real = Array.from(document.styleSheets)
    const inner = { href: 'http://127.0.0.1:1/inner.css', cssRules: real[0]!.cssRules }
    const sheets = [
      ...real,
      sheet('https://fonts.googleapis.com/css?a', () => {
        throw new Error('cross')
      }),
      sheet('https://fonts.googleapis.com/css?a', () => {
        throw new Error('cross')
      }),
      sheet('https://other.test/a.css', () => {
        throw new Error('cross')
      }),
      sheet(null, () => {
        throw new Error('cross')
      }),
      sheet(null, () => [
        importRule('https://fonts.googleapis.com/css?b', undefined),
        importRule('http://x.test/n.css', undefined),
        importRule('http://x.test/i.css', inner),
      ]),
    ]
    Object.defineProperty(document, 'styleSheets', { configurable: true, value: sheets })
    const { exportDesignSystem } = await import('../src/collect')
    const dir = out()
    const report = await exportDesignSystem({ dist: '/nowhere', out: dir })
    delete (document as unknown as Record<string, unknown>)['styleSheets']
    expect(report.notExported.join('\n')).toContain('https://other.test/a.css')
    expect(dump(dir, report, report.files)).toMatchSnapshot()
  })
})
