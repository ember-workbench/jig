// Writes SITE/search-index.json, the index of the Scribe palette: one entry for each page and
// one for each h2 and h3. The Pages workflow runs it before the upload.
//
//   node scripts/scribe-palette/index.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildIndex } from './build-index.mjs'

export const SITE = join(dirname(fileURLToPath(import.meta.url)), '../..', 'docs/site')

/**
 * The files with no HTML text to index: the vendored bundle, and the app builds. The workshop is
 * guide/index.html, and the static guide pages (scripts/guide-site.mjs) are in folders below it.
 */
const SKIP = [/^vendor\//, /^demo\//, /^guide\/(?![^/]+\/index\.html$)/]

/** Each HTML page of the site. The URL of `guide/index.html` is `guide/`, as the links are. */
export function pagesOf(root = SITE) {
  return readdirSync(root, { recursive: true })
    .map(file => file.split(sep).join('/'))
    .filter(file => file.endsWith('.html') && !SKIP.some(path => path.test(file)))
    .sort()
    .map(file => ({
      url: file.replace(/(^|\/)index\.html$/, '$1') || './',
      html: readFileSync(join(root, file), 'utf8'),
    }))
}

/** The "#" link at the end of a section heading (BRAND.md section 10). It is not part of a title. */
const SECTION_LINK = /<a\s+class="section-link"[^>]*>\s*#\s*<\/a\s*>/g

export const indexOf = (root = SITE) =>
  buildIndex(pagesOf(root).map(page => ({ ...page, html: page.html.replace(SECTION_LINK, '') })))

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const index = indexOf()
  const json = JSON.stringify(index)
  writeFileSync(join(SITE, 'search-index.json'), json)
  console.log(`search-index.json: ${index.length} entries, ${json.length} bytes`)
}
