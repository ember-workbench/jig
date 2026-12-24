import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Connect, Plugin, UserConfig, ViteDevServer } from 'vite'
import { highlighter } from './highlight.js'
import { docsModule, fenceLanguages, storyModule } from './markdown.js'

export interface JigOptions {
  /** The stories page, from the app root. */
  page?: string
  /** Where the dev server serves the page. It starts and ends with `/`. */
  path?: string
  /** The folder of the static build. */
  outDir?: string
}

const STORY_FILE = /\.story\.(gts|gjs|ts|js)$/
/** The highlight language of a story file, by its extension. */
const STORY_LANGUAGE: Record<string, string> = {
  gts: 'glimmer-ts',
  gjs: 'glimmer-js',
  ts: 'typescript',
  js: 'javascript',
}
/** A markdown page or story. Its module id ends in `.gts`, so Embroider and Babel compile it. */
const MARKDOWN = /^(.*\.(story|docs)\.md)(\.gts)?$/
const STORY_MODULE = /\.story(\.(gts|gjs|ts|js|md))?$/

/** Whether the build is the Jig static build: `JIG_BUILD=1 vite build`. */
const isJigBuild = () => Boolean(process.env['JIG_BUILD'])

/**
 * The Source panel and the docs pages show the story file as the author wrote it: as
 * text, and as highlighted HTML.
 */
function sourcePlugin(): Plugin {
  return {
    name: 'jig:source',
    enforce: 'pre',
    async transform(code, id) {
      const extension = STORY_FILE.exec(id.split('?')[0]!)?.[1]
      if (!extension) return null
      const lang = STORY_LANGUAGE[extension]!
      const html = (await highlighter([lang]))(code, lang)
      return [
        code,
        `export const __jigSource = ${JSON.stringify(code)}`,
        `export const __jigSourceHtml = ${JSON.stringify(html)}`,
      ].join('\n')
    },
  }
}

/**
 * Embroider puts every file under app/ in the app's module map. A story file there is
 * for the Jig page only, which loads it through its own glob.
 */
function appEntryPlugin(): Plugin {
  return {
    name: 'jig:app-entry',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('-embroider-entrypoint')) return null
      const dropped = new Set<string>()
      const imports = code.replace(
        /^\s*import \* as (amdModule\d+) from "([^"]+)";?\s*$/gm,
        (line, name: string, file: string) => {
          if (!STORY_MODULE.test(file)) return line
          dropped.add(name)
          return ''
        },
      )
      if (dropped.size === 0) return null
      return imports.replace(/^\s*"[^"]+": (amdModule\d+),\s*$/gm, (line, name: string) =>
        dropped.has(name) ? '' : line,
      )
    },
  }
}

/** `*.docs.md` pages and `*.story.md` stories become gts modules (see markdown.ts). */
function docsPlugin(): Plugin {
  return {
    name: 'jig:docs',
    enforce: 'pre',
    async resolveId(source, importer) {
      const file = MARKDOWN.exec(source)?.[1]
      if (!file) return null
      const resolved = await this.resolve(file, importer, { skipSelf: true })
      return resolved ? `${resolved.id}.gts` : null
    },
    async load(id) {
      const match = MARKDOWN.exec(id)
      if (!match?.[3]) return null
      const file = match[1]!
      this.addWatchFile(file)
      const code = readFileSync(file, 'utf8')
      // The source of a markdown story is markdown, with YAML front matter.
      const highlight = await highlighter(['markdown', 'yaml', ...fenceLanguages(code)])
      return match[2] === 'story'
        ? storyModule(code, file, highlight)
        : docsModule(code, file, highlight)
    },
  }
}

const isRead = (req: IncomingMessage) => req.method === 'GET' || req.method === 'HEAD'

/** Whether the browser asks for a page: a document or an iframe. Another client asks for HTML. */
function acceptsPage(req: IncomingMessage): boolean {
  const dest = req.headers['sec-fetch-dest']
  return dest
    ? dest === 'document' || dest === 'iframe'
    : (req.headers.accept ?? '').includes('text/html')
}

/** The URL of a request for a page, or undefined for another request. */
function pageUrl(req: Connect.IncomingMessage): URL | undefined {
  const address = req.originalUrl ?? req.url ?? '/'
  // An error here is outside each handler: it would stop the dev server.
  if (!URL.canParse(address, 'http://jig.invalid')) return undefined
  return isRead(req) && acceptsPage(req) ? new URL(address, 'http://jig.invalid') : undefined
}

function redirect(res: ServerResponse, location: string): void {
  res.statusCode = 302
  res.setHeader('Location', location)
  res.end()
}

/** Sends the jig page. An error goes to the caller, which gives it to the next handler. */
async function sendPage(
  server: ViteDevServer,
  file: string,
  originalUrl: string | undefined,
  res: ServerResponse,
): Promise<void> {
  // Embroider fills `{{content-for}}` only for index.html, by page path.
  const html = await server.transformIndexHtml(
    '/index.html',
    await readFile(file, 'utf8'),
    originalUrl,
  )
  res.statusCode = 200
  res.setHeader('Content-Type', 'text/html')
  res.setHeader('Cache-Control', 'no-cache')
  res.end(html)
}

/** Adds the URL of the jig page to the URLs that the dev server prints. */
function printPageUrl(server: ViteDevServer, path: string): void {
  const printUrls = server.printUrls.bind(server)
  server.printUrls = () => {
    printUrls()
    const address = server.httpServer?.address()
    if (address && typeof address !== 'string') {
      const scheme = server.config.server.https ? 'https' : 'http'
      server.config.logger.info(`  ➜  Jig:     ${scheme}://localhost:${address.port}${path}`)
    }
  }
}

/** Serves the jig page of the app at `path` on the dev server. */
function servePlugin(page: string, path: string): Plugin {
  return {
    name: 'jig:serve',
    apply: 'serve',
    configureServer(server) {
      const file = join(server.config.root, page)
      const bare = path.slice(0, -1)

      server.middlewares.use(async (req, res, next) => {
        const url = pageUrl(req)
        if (!url) return next()
        if (url.pathname === bare) return redirect(res, `${path}${url.search}`)
        if (url.pathname !== path) return next()
        try {
          await sendPage(server, file, req.originalUrl, res)
        } catch (error) {
          next(error)
        }
      })

      printPageUrl(server, path)
    },
  }
}

/** Makes the static build of the jig page: `JIG_BUILD=1 vite build`. */
function buildPlugin(page: string, outDir: string): Plugin {
  let root = process.cwd()

  return {
    name: 'jig:build',
    apply: 'build',
    enforce: 'pre',
    config(config): UserConfig | undefined {
      if (!isJigBuild()) return undefined
      return {
        // Relative asset paths: the site runs from any folder.
        base: './',
        build: {
          outDir,
          emptyOutDir: true,
          ...(config.build?.sourcemap ? {} : { sourcemap: false }),
        },
      }
    },
    configResolved(config) {
      root = config.root
    },
    load(id) {
      if (!isJigBuild() || id !== join(root, 'index.html')) return null
      return readFileSync(join(root, page), 'utf8')
    },
  }
}

/**
 * Jig for an Embroider + Vite app. Put it before `ember()`:
 *
 *     plugins: [jig(), classicEmberSupport(), ember(), babel(...)]
 */
export function jig({
  page = 'jig/index.html',
  path = '/jig/',
  outDir = 'dist-jig',
}: JigOptions = {}): Plugin[] {
  if (isJigBuild()) {
    // Its own Embroider prebuild, so that it never replaces the one of the app build.
    process.env['EMBROIDER_WORKING_DIRECTORY'] ??= 'node_modules/.embroider-jig'
  }
  return [
    sourcePlugin(),
    appEntryPlugin(),
    docsPlugin(),
    servePlugin(page, path),
    buildPlugin(page, outDir),
  ]
}
