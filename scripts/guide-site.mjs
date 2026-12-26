// Writes the guide as static pages: SITE/guide/<page>/index.html, one for each *.docs.md file in
// test-app/app/guide. The workshop at SITE/guide/ shows the same files. The static pages have the
// shared header, footer, look and search of the Ember Workbench. `pnpm site:build` runs this
// script after the build of the workshop.
//
//   node scripts/guide-site.mjs
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { renderFooter, renderHeader } from './workbench-footer/footer.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SOURCE = join(ROOT, 'test-app/app/guide')
const SITE = join(ROOT, 'docs/site')
const HOME = 'https://ember-workbench.dev/jig/'

/** The markdown tools of @jig-ts/vite, so the site and the workshop use the same versions. */
const { resolve } = createRequire(join(ROOT, 'packages/vite/package.json'))
const load = name => import(pathToFileURL(resolve(name)).href)

const read = path => readFileSync(join(ROOT, path), 'utf8')
const escape = text =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** `Play functions` is `play-functions`. */
export const slugOf = text =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The guide files, in the order of their front matter. */
function sources(parseYaml) {
  return readdirSync(SOURCE)
    .filter(file => file.endsWith('.docs.md'))
    .map(file => {
      const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(
        readFileSync(join(SOURCE, file), 'utf8'),
      )
      const { title: story, order } = parseYaml(front)
      const title = story.split('/').at(-1)
      const demo = `../#/story/${story.split('/').map(encodeURIComponent).join('/')}`
      return { file, body, order, title, demo, url: `guide/${slugOf(title)}/` }
    })
    .sort((a, b) => a.order - b.order)
}

/** Markdown to HTML, for one page. */
function prose(page, { Marked, shiki }) {
  const languages = shiki.getLoadedLanguages()
  const code = (text, lang) =>
    languages.includes(lang)
      ? shiki.codeToHtml(text, { lang, theme: 'jig', structure: 'inline' }).replace(/<br>/g, '\n')
      : escape(text)
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth, text }) {
        const html = this.parser.parseInline(tokens)
        const id = slugOf(text)
        const label = escape(text.replaceAll('`', ''))
        const link = `<a class="section-link" href="#${id}" aria-label="Link to “${label}”">#</a>`
        return `<h${depth} id="${id}">${html}${link}</h${depth}>\n`
      },
      code({ text, lang = '' }) {
        const [name, ...flags] = lang.split(/\s+/)
        if (flags.includes('imports')) return ''
        const block = `<pre tabindex="0"><code>${code(text, name)}</code></pre>\n`
        if (!flags.includes('live')) return block
        return `${block}<p>The <a href="${page.demo}">live demo</a> renders this block.</p>\n`
      },
      table(token) {
        const row = (cells, tag) =>
          `<tr>${cells.map(cell => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join('')}</tr>`
        const body = token.rows.map(cells => row(cells, 'td')).join('\n')
        return `<div class="table-wrap" tabindex="0"><table><thead>${row(token.header, 'th')}</thead><tbody>${body}</tbody></table></div>\n`
      },
      // A component runs only in the workshop. A static page would show nothing in its place.
      html({ text }) {
        throw new Error(`${page.file}: a static guide page cannot show ${text.trim()}`)
      },
    },
  })
  return marked.parse(page.body)
}

/** The first sentence of a page, as text: its description for search engines. */
const summaryOf = html =>
  /<p>([\s\S]*?)<\/p>/
    .exec(html)[1]
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(.*?[.:])\s.*$/, '$1')
    .replace(/:$/, '.')
    .replaceAll('"', '&quot;')

function contents(pages, page) {
  const link = item =>
    `<li><a href="../../${item.url}"${item === page ? ' class="active" aria-current="page"' : ''}>${item.title}</a></li>`
  return `<details class="guide-sidebar" open>
<summary>Contents</summary>
<nav aria-label="Guide contents">
<ul>
<li>Guide<ul>
${pages.map(link).join('\n')}
</ul></li>
<li>Workshop<ul>
<li><a href="../">Live demo</a></li>
</ul></li>
</ul>
</nav>
</details>`
}

function around(pages, page) {
  const at = pages.indexOf(page)
  const link = (item, label, rel) =>
    item ? `<a href="../../${item.url}" rel="${rel}"><span>${label}</span>${item.title}</a>` : ''
  return `<nav class="guide-around" aria-label="Previous and next page">
${link(pages[at - 1], 'Previous', 'prev')}
${link(pages[at + 1], 'Next', 'next')}
</nav>`
}

function pageHtml(pages, page, html) {
  const config = JSON.parse(read('workbench-footer.json'))
  const family = JSON.parse(read('scripts/workbench-footer/family.json'))
  const place = { up: '../../', page: `${page.url}index.html` }
  const summary = summaryOf(html)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title} · Jig</title>
<meta name="description" content="${summary}">
<link rel="canonical" href="${HOME}${page.url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Jig">
<meta property="og:title" content="${page.title} · Jig">
<meta property="og:description" content="${summary}">
<meta property="og:url" content="${HOME}${page.url}">
<meta property="og:image" content="${HOME}social-card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#1b1c1e">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400..500&family=Mona+Sans:wght@400..600&display=swap">
<link rel="stylesheet" href="../../guide.css">
<link rel="stylesheet" href="../../workbench-guide.css">
<link rel="stylesheet" href="../../workbench-footer.css">
<link rel="stylesheet" href="../../vendor/scribe-palette/palette.css">
<link rel="icon" href="../../favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="../../apple-touch-icon.png">
<script type="module" src="../../vendor/scribe-palette/palette.js"></script>
<script src="../../site.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${renderHeader(config, family, place)}
<div data-scribe-palette data-index="../../search-index.json" data-label="Search the guide" hidden></div>
<div class="guide-layout">
${contents(pages, page)}
<main id="main" class="guide-main">
<article class="guide-prose">
<h1>${page.title}</h1>
${html}
<p class="guide-demo"><a href="${page.demo}">Open this page in the live demo</a></p>
</article>
${around(pages, page)}
</main>
</div>
${renderFooter(config, family, place)}
</body>
</html>
`
}

/** Each guide page: its title, its URL from the site root, and its HTML. */
export async function guidePages() {
  const [{ Marked }, { createCssVariablesTheme, createHighlighter }, { parse }] = await Promise.all(
    ['marked', 'shiki', 'yaml'].map(load),
  )
  const theme = createCssVariablesTheme({ name: 'jig', variablePrefix: '--code-' })
  const pages = sources(parse)
  const langs = pages.flatMap(page =>
    [...page.body.matchAll(/^`{3,}([a-z]+)/gm)].map(match => match[1]),
  )
  const shiki = await createHighlighter({ themes: [theme], langs: [...new Set(langs)] })
  return pages.map(page => ({
    title: page.title,
    url: page.url,
    html: pageHtml(pages, page, prose(page, { Marked, shiki })),
  }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!existsSync(join(SITE, 'guide/index.html')))
    throw new Error('Build the workshop first: `pnpm site:build` does both.')
  const pages = await guidePages()
  for (const { url, html } of pages) {
    mkdirSync(join(SITE, url), { recursive: true })
    writeFileSync(join(SITE, url, 'index.html'), html)
  }
  console.log(`docs/site/guide: ${pages.length} static pages`)
}
