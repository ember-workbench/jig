import type { Page } from 'playwright'
import { serve } from './server.js'

/**
 * Serves the build in `root` and opens its page in Chromium for `work`. The browser and the
 * server close when `work` ends, and also when the browser does not start.
 */
export async function withPage<T>(
  root: string,
  viewport: { width: number; height: number },
  work: (page: Page, url: string) => Promise<T>,
): Promise<T> {
  const { chromium } = await import('playwright')
  const { server, url } = await serve(root)
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport })
      await page.goto(url)
      return await work(page, url)
    } finally {
      await browser.close()
    }
  } finally {
    server.close()
  }
}

/** The canvas sets these on `<html>` when the story is complete. */
const DONE =
  'html[data-jig-phase="ready"], html[data-jig-phase="played"], html[data-jig-phase="failed"]'

/** Opens the canvas of one story alone, and waits until the story is complete. */
export async function openStory(page: Page, url: string, story: string): Promise<void> {
  await page.goto(`${url}?jig-canvas&story=${encodeURIComponent(story)}`)
  await page.locator(DONE).waitFor({ state: 'attached', timeout: 15_000 })
}
