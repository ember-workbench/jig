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
