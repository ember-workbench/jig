import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const run = (...args: string[]) =>
  spawnSync(process.execPath, [join(import.meta.dirname, '../bin/jig-snapshot.mjs'), ...args], {
    encoding: 'utf8',
  })

describe('jig-snapshot', () => {
  it('shows its options', () => {
    expect(run('--help')).toMatchObject({ status: 0, stdout: expect.stringContaining('Usage:') })
    expect(run()).toMatchObject({ status: 2, stdout: expect.stringContaining('Usage:') })
  })

  it.each(['0,1', 'x', '', '-1'])('refuses --max-diff=%s', value => {
    const result = run('/no/such/dist', `--max-diff=${value}`)
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('--max-diff must be a number from 0 to 1')
  })
})
