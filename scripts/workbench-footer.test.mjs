// The landing page shows the shared Ember Workbench header and footer. Their source is
// workbench-footer.json; `node scripts/workbench-footer/footer.mjs` writes them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { check } from './workbench-footer/footer.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

test('the Ember Workbench header and footer are current on each page', () => {
  assert.deepEqual(check(ROOT), [])
})
