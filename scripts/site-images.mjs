// Makes docs/site/social-card.png and docs/site/apple-touch-icon.png from their sources.
// Run it after a change to the landing page or docs/logo.svg: `pnpm site:images`.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { renderCard } from './workbench-footer/card.mjs'

const docs = resolve(import.meta.dirname, '../docs')
const browser = await chromium.launch()

const card = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await card.goto(pathToFileURL(resolve(docs, 'site/index.html')).href, { waitUntil: 'networkidle' })
await renderCard(card, resolve(docs, 'site/social-card.png'))

const icon = await browser.newPage({ viewport: { width: 180, height: 180 } })
await icon.goto(pathToFileURL(resolve(docs, 'logo.svg')).href)
await icon.screenshot({ path: resolve(docs, 'site/apple-touch-icon.png'), omitBackground: true })

await browser.close()
console.log('docs/site/social-card.png and docs/site/apple-touch-icon.png are up to date')
