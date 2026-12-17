import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import pixelmatch from 'pixelmatch'
import type { Page } from 'playwright'
import { PNG } from 'pngjs'
import { serve } from './server.js'

export { serve }
export * from './design-system.js'
export * from './collect.js'

/** A story name as a file name: `UI/Date picker` is `ui-date-picker.png`. */
export function fileName(story: string): string {
  return `${story
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}.png`
}

export type CompareResult =
  | { status: 'added' | 'same' | 'updated' }
  | { status: 'changed'; ratio: number; actual: string; diff: string }

export interface CompareOptions {
  /** Write the new image as the baseline. */
  update?: boolean
  /** The part of the pixels that can differ before the image counts as changed. */
  maxDiffRatio?: number
  /** How far one pixel can be from the other before it counts (0 to 1). */
  threshold?: number
}

/**
 * Compares a screenshot with the baseline file. A missing baseline is added. A changed image
 * leaves the baseline as it is, and writes the new image and a diff to `.new/` beside it.
 */
export function compare(
  actual: Buffer,
  baseline: string,
  { update = false, maxDiffRatio = 0, threshold = 0.1 }: CompareOptions = {},
): CompareResult {
  if (!existsSync(baseline) || update) return writeBaseline(actual, baseline)
  const before = PNG.sync.read(readFileSync(baseline))
  const after = PNG.sync.read(actual)
  const diff = new PNG({ width: before.width, height: before.height })
  const ratio = diffRatio(before, after, diff, threshold)
  if (ratio <= maxDiffRatio) return { status: 'same' }
  return { status: 'changed', ratio, ...writeChange(actual, diff, baseline) }
}

/** Writes the image as the baseline. */
function writeBaseline(actual: Buffer, baseline: string): CompareResult {
  mkdirSync(dirname(baseline), { recursive: true })
  const added = !existsSync(baseline)
  writeFileSync(baseline, actual)
  return { status: added ? 'added' : 'updated' }
}

/** The part of the pixels that differ. An image of another size differs in all of them. */
function diffRatio(before: PNG, after: PNG, diff: PNG, threshold: number): number {
  const { width, height } = before
  if (after.width !== width || after.height !== height) return 1
  return (
    pixelmatch(before.data, after.data, diff.data, width, height, { threshold }) / (width * height)
  )
}

/** Writes the new image and the diff to `.new/` beside the baseline. */
function writeChange(
  actual: Buffer,
  diff: PNG,
  baseline: string,
): { actual: string; diff: string } {
  const out = join(dirname(baseline), '.new')
  mkdirSync(out, { recursive: true })
  const name = basename(baseline, '.png')
  const files = { actual: join(out, `${name}.png`), diff: join(out, `${name}.diff.png`) }
  writeFileSync(files.actual, actual)
  writeFileSync(files.diff, PNG.sync.write(diff))
  return files
}

export interface SnapshotOptions extends CompareOptions {
  /** The folder of a Jig static build: `dist-jig`. */
  dist: string
  /** Where the baselines are. */
  dir?: string
  /** Only the stories whose name has every word of this. */
  filter?: string
  /** The size of the browser window. */
  viewport?: { width: number; height: number }
  /** Called for each story with its result. */
  onResult?: (
    story: string,
    result: CompareResult | { status: 'skipped' | 'failed'; error?: string },
  ) => void
}

export interface SnapshotReport {
  added: string[]
  same: string[]
  updated: string[]
  changed: string[]
  skipped: string[]
  /** Stories that failed: they have no screenshot. */
  failed: string[]
}

/** The canvas sets these on `<html>` when the story is complete. */
const DONE =
  'html[data-jig-phase="ready"], html[data-jig-phase="played"], html[data-jig-phase="failed"]'

/**
 * Takes a screenshot of each story of a Jig static build in Chromium, and compares it with
 * its baseline. The story list comes from the build's own sidebar.
 */
export async function snapshot({
  dist,
  dir = '__screenshots__',
  filter = '',
  viewport = { width: 1024, height: 768 },
  onResult,
  ...compareOptions
}: SnapshotOptions): Promise<SnapshotReport> {
  const { chromium } = await import('playwright')
  const { server, url } = await serve(resolve(dist))
  const browser = await chromium.launch()
  const report: SnapshotReport = {
    added: [],
    same: [],
    updated: [],
    changed: [],
    skipped: [],
    failed: [],
  }
  try {
    const page = await browser.newPage({ viewport })
    await page.goto(url)
    await page.locator('[data-jig-shell]').waitFor()
    const run: StoryRun = { page, url, dir, compareOptions }
    for (const story of await listStories(page, filter)) {
      const result = await snapshotStory(run, story)
      report[result.status].push(story)
      onResult?.(story, result)
    }
  } finally {
    await browser.close()
    server.close()
  }
  return report
}

type StoryResult = CompareResult | { status: 'skipped' | 'failed'; error?: string }

interface StoryRun {
  page: Page
  url: string
  dir: string
  compareOptions: CompareOptions
}

/** The stories of the sidebar whose name has every word of the filter. */
async function listStories(page: Page, filter: string): Promise<string[]> {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  const names = await page
    .locator('[data-jig-story-link]')
    .evaluateAll(links => links.map(link => link.getAttribute('data-jig-story-link') ?? ''))
  return names.filter(name => words.every(word => name.toLowerCase().includes(word)))
}

/** Opens the canvas of one story, and compares its screenshot with the baseline. */
async function snapshotStory(
  { page, url, dir, compareOptions }: StoryRun,
  story: string,
): Promise<StoryResult> {
  await page.goto(`${url}?jig-canvas&story=${encodeURIComponent(story)}`)
  await page.locator(DONE).waitFor({ state: 'attached', timeout: 15_000 })
  const root = page.locator('html')
  if ((await root.getAttribute('data-jig-snapshot')) === 'skip') return { status: 'skipped' }
  if ((await root.getAttribute('data-jig-phase')) === 'failed') {
    const error = (await page.locator('[data-jig-error]').textContent()) ?? undefined
    return { status: 'failed', ...(error ? { error } : {}) }
  }
  return compare(
    await page.screenshot({ animations: 'disabled', caret: 'hide' }),
    join(dir, fileName(story)),
    compareOptions,
  )
}
