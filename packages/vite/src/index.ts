import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Plugin, UserConfig } from 'vite'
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
  let root = process.cwd()

  return [
    {
      // The Source panel and the docs pages show the story file as the author wrote it: as
      // text, and as highlighted HTML.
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
    },
    {
      // Embroider puts every file under app/ in the app's module map. A story file there is
      // for the Jig page only, which loads it through its own glob.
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
    },
    {
      // `*.docs.md` pages and `*.story.md` stories become gts modules (see markdown.ts).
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
    },
    {
      name: 'jig:serve',
      apply: 'serve',
      configureServer(server) {
        const file = join(server.config.root, page)
        const bare = path.slice(0, -1)

        server.middlewares.use(async (req, res, next) => {
          const address = req.originalUrl ?? req.url ?? '/'
          // An error here is outside each handler: it would stop the dev server.
          if (!URL.canParse(address, 'http://jig.invalid')) return next()
          const url = new URL(address, 'http://jig.invalid')
          const dest = req.headers['sec-fetch-dest']
          const wantsPage =
            (req.method === 'GET' || req.method === 'HEAD') &&
            (dest
              ? dest === 'document' || dest === 'iframe'
              : (req.headers.accept ?? '').includes('text/html'))
          if (!wantsPage) return next()
          if (url.pathname === bare) {
            res.statusCode = 302
            res.setHeader('Location', `${path}${url.search}`)
            res.end()
            return
          }
          if (url.pathname !== path) return next()
          try {
            // Embroider fills `{{content-for}}` only for index.html, by page path.
            const html = await server.transformIndexHtml(
              '/index.html',
              await readFile(file, 'utf8'),
              req.originalUrl,
            )
            res.statusCode = 200
            res.setHeader('Content-Type', 'text/html')
            res.setHeader('Cache-Control', 'no-cache')
            res.end(html)
          } catch (error) {
            next(error)
          }
        })

        const printUrls = server.printUrls.bind(server)
        server.printUrls = () => {
          printUrls()
          const address = server.httpServer?.address()
          if (address && typeof address !== 'string') {
            const scheme = server.config.server.https ? 'https' : 'http'
            server.config.logger.info(`  ➜  Jig:     ${scheme}://localhost:${address.port}${path}`)
          }
        }
      },
    },
    {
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
    },
  ]
}
