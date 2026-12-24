#!/usr/bin/env node
// jig-snapshot <dist> [--dir __screenshots__] [--filter words] [--update] [--max-diff 0.001]
import { parseArgs } from 'node:util'
import { snapshot } from '../dist/index.js'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    dir: { type: 'string', default: '__screenshots__' },
    filter: { type: 'string', default: '' },
    update: { type: 'boolean', default: false },
    'max-diff': { type: 'string', default: '0' },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (values.help || positionals.length !== 1) {
  console.log(`Usage: jig-snapshot <dist> [options]

Takes a screenshot of each story of a Jig static build, and compares it with its baseline.

  <dist>            the folder of the build, for example dist-jig
  --dir <folder>    where the baselines are (default: __screenshots__)
  --filter <words>  only the stories whose name has every word
  --update          write each screenshot as the new baseline
  --max-diff <n>    the part of the pixels that can change (default: 0)`)
  process.exit(values.help ? 0 : 2)
}

// `Number('')` is 0, and NaN is less than no number: each story would count as changed.
const maxDiffRatio = values['max-diff'].trim() === '' ? NaN : Number(values['max-diff'])
if (!(maxDiffRatio >= 0 && maxDiffRatio <= 1)) {
  console.error(`--max-diff must be a number from 0 to 1, not "${values['max-diff']}".`)
  process.exit(2)
}

const mark = { added: '+', same: '✓', updated: '↻', changed: '✗', skipped: '-', failed: '✗' }
const report = await snapshot({
  dist: positionals[0],
  dir: values.dir,
  filter: values.filter,
  update: values.update,
  maxDiffRatio,
  onResult(story, result) {
    const detail =
      result.status === 'changed'
        ? ` (${(result.ratio * 100).toFixed(2)}% changed: ${result.diff})`
        : result.status === 'failed'
          ? `: ${result.error ?? 'the story failed'}`
          : ''
    console.log(`${mark[result.status]} ${result.status.padEnd(7)} ${story}${detail}`)
  },
})

const problems = report.changed.length + report.failed.length
console.log(
  `\n${report.same.length} same, ${report.added.length} added, ${report.updated.length} updated, ` +
    `${report.changed.length} changed, ${report.failed.length} failed, ${report.skipped.length} skipped`,
)
process.exit(problems ? 1 : 0)
