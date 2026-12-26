// The guide pages of the site: static HTML from the *.docs.md files that the workshop also shows.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guidePages, slugOf } from './guide-site.mjs'

const pages = await guidePages()
const page = url => pages.find(item => item.url === url)

test('there is one page for each guide file, in the order of the workshop', () => {
  assert.deepEqual(
    pages.map(item => item.title),
    [
      'Install',
      'Write a story',
      'Setup and mocks',
      'Play functions',
      'Tests and screenshots',
      'Accessibility',
      'Themes and translation',
      'Markdown pages and stories',
      'Export a design system',
      'Mock the backend with harnessed',
    ],
  )
  assert.equal(pages[0].url, 'guide/install/')
  assert.equal(slugOf('Markdown pages and stories'), 'markdown-pages-and-stories')
})

test('each page has the shared header, footer and styles, and its search', () => {
  for (const { url, html } of pages) {
    assert.equal(html.match(/<header class="wb-header"/g)?.length, 1, url)
    assert.equal(html.match(/<footer class="wb-footer"/g)?.length, 1, url)
    assert.equal(html.match(/data-workbench-search=/g)?.length, 2, url)
    assert.equal(html.match(/data-scribe-palette\b/g)?.length, 1, url)
    for (const file of ['guide.css', 'workbench-guide.css', 'workbench-footer.css', 'site.js'])
      assert.ok(html.includes(`"../../${file}"`), `${url} does not load ${file}`)
  }
})

test('each page is in the contents, and links to the same page in the live demo', () => {
  for (const { url, title, html } of pages) {
    for (const other of pages) assert.ok(html.includes(`href="../../${other.url}"`), url)
    assert.equal(html.match(/class="active" aria-current="page"/g)?.length, 1, url)
    assert.ok(html.includes(`href="../#/story/Guide/${encodeURIComponent(title)}"`), url)
  }
})

test('the code has colours, and each section heading has its link', () => {
  const { html } = page('guide/play-functions/')
  assert.match(html, /style="color:var\(--code-token-keyword\)"/)
  assert.match(html, /<h2 id="harness-states">Harness states<a class="section-link"/)
  assert.match(html, /aria-label="Link to “Harness states”"/)
})

test('a live block shows its code, and tells where it runs', () => {
  const { html } = page('guide/markdown-pages-and-stories/')
  assert.match(html, /The <a href="\.\.\/#\/story\/[^"]+">live demo<\/a> renders this block/)
})
