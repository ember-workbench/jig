import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { highlighter } from '../src/highlight'
import { jig } from '../src/index'

type Hook = (...args: unknown[]) => unknown
const hook = (plugin: object, name: string) => (plugin as Record<string, Hook>)[name]!.bind(plugin)

function appRoot() {
  const root = mkdtempSync(join(tmpdir(), 'jig-vite-'))
  mkdirSync(join(root, 'jig'))
  writeFileSync(join(root, 'jig/index.html'), '<html><body>jig page</body></html>')
  writeFileSync(join(root, 'index.html'), '<html><body>app page</body></html>')
  return root
}

afterEach(() => {
  delete process.env['JIG_BUILD']
})

describe('story source', () => {
  const code = 'export const story = { name: "A" }\nexport const template = <template>hi</template>'

  it('adds the file source to a story module, and to nothing else', async () => {
    const [source] = jig()
    const out = (await hook(source!, 'transform')(code, '/app/components/a.story.gts')) as string
    expect(out.startsWith(code)).toBe(true)
    expect(out).toContain(`export const __jigSource = ${JSON.stringify(code)}`)
    expect(await hook(source!, 'transform')(code, '/app/components/a.gts')).toBeNull()
  })

  it('adds the source as highlighted HTML, in the language of the file', async () => {
    const [source] = jig()
    const gts = (await hook(source!, 'transform')(code, '/app/a.story.gts?x=1')) as string
    const html = (await highlighter(['gts']))(code, 'gts')
    expect(html).toContain('<span class="jig-code-keyword">export</span>')
    expect(gts).toContain(`export const __jigSourceHtml = ${JSON.stringify(html)}`)
    // `<template>` is a type in TypeScript, and a tag in gts: each language has its own colours.
    const ts = 'type template = string\nconst a = <template>x'
    const out = (await hook(source!, 'transform')(ts, '/app/b.story.ts')) as string
    const tsHtml = (await highlighter(['ts']))(ts, 'ts')
    expect(tsHtml).not.toBe((await highlighter(['gts']))(ts, 'gts'))
    expect(out).toContain(`export const __jigSourceHtml = ${JSON.stringify(tsHtml)}`)
  })
})

describe('dev server', () => {
  function serve(
    url: string,
    headers: Record<string, string> = { 'sec-fetch-dest': 'document' },
    method = 'GET',
    root = appRoot(),
  ) {
    const plugin = jig().find(p => p.name === 'jig:serve')!
    let middleware!: (req: object, res: object, next: () => void) => Promise<void>
    const transformIndexHtml = vi.fn(async (_url: string, html: string) => html.toUpperCase())
    hook(
      plugin,
      'configureServer',
    )({
      config: { root, logger: { info: vi.fn() } },
      middlewares: { use: (fn: typeof middleware) => (middleware = fn) },
      transformIndexHtml,
      printUrls: vi.fn(),
    })
    const res = {
      statusCode: 0,
      headers: {} as Record<string, string>,
      body: '',
      setHeader(name: string, value: string) {
        this.headers[name] = value
      },
      end(body = '') {
        this.body = body
      },
    }
    const next = vi.fn()
    return middleware({ method, originalUrl: url, url, headers }, res, next).then(() => ({
      res,
      next,
      transformIndexHtml,
    }))
  }

  it('serves the jig page at /jig/, rendered as index.html so that Embroider fills it', async () => {
    const { res, transformIndexHtml } = await serve('/jig/?jig-canvas')
    expect(res.statusCode).toBe(200)
    expect(res.body).toBe('<HTML><BODY>JIG PAGE</BODY></HTML>')
    expect(transformIndexHtml.mock.calls[0]).toEqual([
      '/index.html',
      '<html><body>jig page</body></html>',
      '/jig/?jig-canvas',
    ])
  })

  it('redirects /jig to /jig/ and keeps the query', async () => {
    const { res } = await serve('/jig?x=1')
    expect(res.statusCode).toBe(302)
    expect(res.headers['Location']).toBe('/jig/?x=1')
  })

  it('leaves other pages and asset requests alone', async () => {
    expect((await serve('/')).next).toHaveBeenCalled()
    expect((await serve('/jig/app.js', { 'sec-fetch-dest': 'script' })).next).toHaveBeenCalled()
    expect((await serve('/jig/', { 'sec-fetch-dest': 'script' })).next).toHaveBeenCalledOnce()
    expect((await serve('/jig/', undefined, 'POST')).next).toHaveBeenCalledOnce()
  })

  it('serves the page to an iframe, to HEAD, and to a client that accepts HTML', async () => {
    expect((await serve('/jig/', { 'sec-fetch-dest': 'iframe' })).res.statusCode).toBe(200)
    expect((await serve('/jig/', undefined, 'HEAD')).res.statusCode).toBe(200)
    const { res, next } = await serve('/jig/', { accept: 'text/html,*/*' })
    expect(res.statusCode).toBe(200)
    expect(res.headers).toEqual({ 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' })
    expect(next).not.toHaveBeenCalled()
    expect((await serve('/jig/', { accept: '*/*' })).next).toHaveBeenCalledOnce()
    expect((await serve('/jig/', {})).next).toHaveBeenCalledOnce()
  })

  it('leaves an address that is not a URL alone', async () => {
    expect((await serve('//')).next).toHaveBeenCalledOnce()
  })

  it('gives an error to the next handler when there is no jig page', async () => {
    const { res, next } = await serve('/jig/', undefined, 'GET', '/no/such/app')
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'ENOENT' }))
    expect(res.statusCode).toBe(0)
  })

  function printed(address: unknown, https?: object) {
    const info = vi.fn()
    const printUrls = vi.fn()
    const server = {
      config: { root: '/app', server: { https }, logger: { info } },
      middlewares: { use: vi.fn() },
      httpServer: address === undefined ? null : { address: () => address },
      printUrls,
    }
    hook(
      jig().find(p => p.name === 'jig:serve')!,
      'configureServer',
    )(server)
    server.printUrls()
    expect(printUrls).toHaveBeenCalledOnce()
    return info.mock.calls.flat()
  }

  it('prints the URL of the jig page after the URLs of the server', () => {
    expect(printed({ port: 5173 })).toEqual(['  ➜  Jig:     http://localhost:5173/jig/'])
    expect(printed({ port: 5173 }, {})).toEqual(['  ➜  Jig:     https://localhost:5173/jig/'])
    expect(printed('/tmp/vite.sock')).toEqual([])
    expect(printed(null)).toEqual([])
    expect(printed(undefined)).toEqual([])
  })
})

describe('static build', () => {
  it('does nothing to a normal build', () => {
    const plugin = jig().find(p => p.name === 'jig:build')!
    expect(hook(plugin, 'config')({}, { command: 'build' })).toBeUndefined()
    const root = appRoot()
    hook(plugin, 'configResolved')({ root })
    expect(hook(plugin, 'load')(join(root, 'index.html'))).toBeNull()
  })

  it('has its own Embroider folder, and keeps the source maps that the app asks for', () => {
    const before = process.env['EMBROIDER_WORKING_DIRECTORY']
    delete process.env['EMBROIDER_WORKING_DIRECTORY']
    jig()
    expect(process.env['EMBROIDER_WORKING_DIRECTORY']).toBeUndefined()
    process.env['JIG_BUILD'] = '1'
    const plugin = jig().find(p => p.name === 'jig:build')!
    expect(process.env['EMBROIDER_WORKING_DIRECTORY']).toBe('node_modules/.embroider-jig')
    if (before === undefined) delete process.env['EMBROIDER_WORKING_DIRECTORY']
    else process.env['EMBROIDER_WORKING_DIRECTORY'] = before
    const config = hook(plugin, 'config')
    const build = { outDir: 'dist-jig', emptyOutDir: true }
    expect(config({})).toEqual({ base: './', build: { ...build, sourcemap: false } })
    expect(config({ build: { sourcemap: true } })).toEqual({ base: './', build })
  })

  it('gives five plugins, in this order', () => {
    expect(jig().map(({ name, enforce, apply }) => [name, enforce, apply])).toEqual([
      ['jig:source', 'pre', undefined],
      ['jig:app-entry', 'pre', undefined],
      ['jig:docs', 'pre', undefined],
      ['jig:serve', undefined, 'serve'],
      ['jig:build', 'pre', 'build'],
    ])
  })

  it('builds the jig page in place of index.html, with relative asset paths', () => {
    process.env['JIG_BUILD'] = '1'
    const root = appRoot()
    const plugin = jig({ outDir: 'out' }).find(p => p.name === 'jig:build')!
    const config = hook(plugin, 'config')({ root }, { command: 'build' }) as {
      base: string
      build: { outDir: string }
    }
    expect(config.base).toBe('./')
    expect(config.build.outDir).toBe('out')
    hook(plugin, 'configResolved')({ root })
    expect(hook(plugin, 'load')(join(root, 'index.html'))).toContain('jig page')
    expect(hook(plugin, 'load')(join(root, 'other.html'))).toBeNull()
  })
})

describe('app entrypoint', () => {
  const entry = [
    'import * as amdModule0 from "./components/button.gts"',
    'import * as amdModule1 from "./components/button.story.gts"',
    'import * as amdModule2 from "./stories/chat.story.ts"',
    'import * as amdModule3 from "./stories/badge.story.md"',
    'let exportFastbootModules = {};',
    'export default Object.assign({',
    '      "test-app/components/button": amdModule0,',
    '      "test-app/components/button.story": amdModule1,',
    '      "test-app/stories/chat.story": amdModule2,',
    '      "test-app/stories/badge.story.md": amdModule3,',
    '}, exportFastbootModules);',
  ].join('\n')

  it('keeps story files out of the app modules: only the Jig page loads them', () => {
    const plugin = jig().find(p => p.name === 'jig:app-entry')!
    const out = hook(plugin, 'transform')(entry, '/app/-embroider-entrypoint.js') as string
    expect(out).not.toContain('story')
    expect(out).toContain('import * as amdModule0 from "./components/button.gts"')
    expect(out).toContain('"test-app/components/button": amdModule0,')
  })

  it('leaves other modules, and an entrypoint without stories, alone', () => {
    const plugin = jig().find(p => p.name === 'jig:app-entry')!
    expect(hook(plugin, 'transform')(entry, '/app/app.ts')).toBeNull()
    expect(
      hook(plugin, 'transform')(
        'import * as amdModule0 from "./a.ts"',
        '/-embroider-entrypoint.js',
      ),
    ).toBeNull()
  })
})

describe('markdown files', () => {
  const plugin = () => jig().find(p => p.name === 'jig:docs')!
  const ctx = (watched: string[] = []) => ({
    resolve: async (source: string) => ({ id: source.replace(/^\.\//, '/app/') }),
    addWatchFile: (file: string) => watched.push(file),
  })
  const call = (name: string, context: object, ...args: unknown[]) =>
    (plugin() as unknown as Record<string, Hook>)[name]!.call(context, ...args)

  it('serves a *.docs.md or *.story.md file under an id that ends in .gts, for Embroider and Babel', async () => {
    expect(await call('resolveId', ctx(), './ui.docs.md', '/app/main.ts')).toBe(
      '/app/ui.docs.md.gts',
    )
    expect(await call('resolveId', ctx(), './badge.story.md', '/app/main.ts')).toBe(
      '/app/badge.story.md.gts',
    )
    // The dev server asks for the module again by its URL.
    expect(await call('resolveId', ctx(), '/app/badge.story.md.gts', undefined)).toBe(
      '/app/badge.story.md.gts',
    )
    expect(await call('resolveId', ctx(), './README.md', '/app/main.ts')).toBeNull()
    expect(await call('resolveId', ctx(), './ui.docs.md?raw', '/app/main.ts')).toBeNull()
  })

  it('loads the markdown as a gts module, and watches the markdown file', async () => {
    const root = appRoot()
    writeFileSync(join(root, 'ui.docs.md'), '---\ntitle: UI\n---\n\nA **button**.\n')
    writeFileSync(
      join(root, 'badge.story.md'),
      '---\nname: UI/Badge\n---\n\n```gts\n<b>hi</b>\n```\n',
    )
    const watched: string[] = []
    const docs = (await call('load', ctx(watched), join(root, 'ui.docs.md.gts'))) as string
    expect(docs).toContain('export const title = "UI"')
    expect(docs).toContain('<strong>button</strong>')
    const story = (await call('load', ctx(watched), join(root, 'badge.story.md.gts'))) as string
    expect(story).toContain('export const template = <template><b>hi</b></template>')
    expect(story).toMatch(/export const __jigSourceHtml = ".*<span class=\\"jig-code-/)
    // The front matter of a markdown story is YAML: its keys have colour too.
    expect(story).toContain('<span class=\\"jig-code-keyword\\">name</span>')
    expect(watched).toEqual([join(root, 'ui.docs.md'), join(root, 'badge.story.md')])
    expect(await call('load', ctx(), join(root, 'index.html'))).toBeNull()
  })

  it('highlights the code of each fence in the language of the fence', async () => {
    const root = appRoot()
    writeFileSync(join(root, 'a.docs.md'), '---\ntitle: A\n---\n\n```css\na { color: red }\n```\n')
    const docs = (await call('load', ctx(), join(root, 'a.docs.md.gts'))) as string
    const css = (await highlighter(['css']))('a { color: red }', 'css')
    expect(css).toContain('<span class="jig-code-')
    expect(docs).toContain(JSON.stringify(css))
  })

  it('adds no second source to a story from markdown', async () => {
    const [source] = jig()
    expect(await hook(source!, 'transform')('x', '/app/badge.story.md.gts')).toBeNull()
  })
})
