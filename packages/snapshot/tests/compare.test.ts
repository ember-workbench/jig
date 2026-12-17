import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { compare, fileName } from '../src/index'

/** A PNG of one color, with an optional square of another. */
function png(width: number, height: number, color: number[], square?: number[]): Buffer {
  const image = new PNG({ width, height })
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const c = square && x < 4 && y < 4 ? square : color
      image.data.set([...c, 255], at)
    }
  }
  return PNG.sync.write(image)
}

describe('fileName', () => {
  it('makes a file name from a story name', () => {
    expect(fileName('UI/Date picker (new)')).toBe('ui-date-picker-new.png')
  })
})

describe('compare', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'jig-snap-'))

  it('adds a baseline that is not there', () => {
    const d = dir()
    expect(compare(png(8, 8, [255, 0, 0]), join(d, 'a.png'))).toEqual({ status: 'added' })
    expect(existsSync(join(d, 'a.png'))).toBe(true)
  })

  it('passes the same image, and an image with differences under the threshold', () => {
    const d = dir()
    writeFileSync(join(d, 'a.png'), png(8, 8, [255, 0, 0]))
    expect(compare(png(8, 8, [255, 0, 0]), join(d, 'a.png'))).toEqual({ status: 'same' })
    expect(
      compare(png(8, 8, [255, 0, 0], [0, 0, 255]), join(d, 'a.png'), { maxDiffRatio: 0.5 }).status,
    ).toBe('same')
  })

  it('fails a changed image, and writes the new image and a diff beside the baseline', () => {
    const d = dir()
    const baseline = join(d, 'a.png')
    writeFileSync(baseline, png(8, 8, [255, 0, 0]))
    const result = compare(png(8, 8, [255, 0, 0], [0, 0, 255]), baseline)
    expect(result).toEqual({
      status: 'changed',
      ratio: 16 / 64,
      actual: join(d, '.new', 'a.png'),
      diff: join(d, '.new', 'a.diff.png'),
    })
    expect(existsSync(join(d, '.new', 'a.diff.png'))).toBe(true)
    expect(readFileSync(baseline)).toEqual(png(8, 8, [255, 0, 0]))
  })

  it('counts a small colour change as a difference only under a small threshold', () => {
    const d = dir()
    writeFileSync(join(d, 'a.png'), png(8, 8, [255, 0, 0]))
    const near = png(8, 8, [250, 0, 0])
    expect(compare(near, join(d, 'a.png')).status).toBe('same')
    expect(compare(near, join(d, 'a.png'), { threshold: 0 }).status).toBe('changed')
  })

  it('fails an image of another size', () => {
    const d = dir()
    writeFileSync(join(d, 'a.png'), png(8, 8, [255, 0, 0]))
    expect(compare(png(8, 9, [255, 0, 0]), join(d, 'a.png')).status).toBe('changed')
  })

  it('writes the new image as the baseline with update', () => {
    const d = dir()
    writeFileSync(join(d, 'a.png'), png(8, 8, [255, 0, 0]))
    const next = png(8, 8, [0, 255, 0])
    expect(compare(next, join(d, 'a.png'), { update: true })).toEqual({ status: 'updated' })
    expect(readFileSync(join(d, 'a.png'))).toEqual(next)
  })
})
