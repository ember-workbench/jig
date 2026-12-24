import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { serve } from '../src/server'

const root = mkdtempSync(join(tmpdir(), 'jig-serve-'))
const dist = join(root, 'dist')
mkdirSync(join(dist, 'sub'), { recursive: true })
mkdirSync(join(root, 'dist-private'))
writeFileSync(join(dist, 'index.html'), 'home')
writeFileSync(join(dist, 'sub/index.html'), 'sub')
writeFileSync(join(dist, 'a b.css'), 'css')
writeFileSync(join(dist, 'data.bin'), 'bin')
writeFileSync(join(root, 'dist-private/key.txt'), 'secret')

let close = () => {}
afterEach(() => close())

/** Gets paths as they are: `fetch` would change `//` and `..`. */
async function get(path: string, dir = dist, base?: string) {
  const { server, url } = await serve(dir, base)
  close = () => void server.close()
  const { hostname, port } = new URL(url)
  return new Promise<[number, string | undefined, string]>((resolve, reject) => {
    request({ hostname, port, path, agent: false }, res => {
      let body = ''
      res.on('data', data => (body += String(data)))
      res.on('end', () => resolve([res.statusCode!, res.headers['content-type'], body]))
    })
      .on('error', reject)
      .end()
  })
}

describe('serve', () => {
  it('serves the files of the folder, and the index page of a folder', async () => {
    expect(await get('/')).toEqual([200, 'text/html', 'home'])
    expect(await get('/?jig-canvas')).toEqual([200, 'text/html', 'home'])
    expect(await get('/sub')).toEqual([200, 'text/html', 'sub'])
    expect(await get('/a%20b.css')).toEqual([200, 'text/css', 'css'])
    expect(await get('/data.bin')).toEqual([200, 'application/octet-stream', 'bin'])
    expect(await get('/none.js')).toEqual([404, undefined, ''])
  })

  it('serves under a base only', async () => {
    expect(await get('/x/y/sub/', dist, '/x/y/')).toEqual([200, 'text/html', 'sub'])
    expect(await get('/sub/', dist, '/x/y/')).toEqual([404, undefined, ''])
  })

  it('serves no file outside the folder', async () => {
    expect(await get('/..%2f..%2fetc/passwd')).toEqual([404, undefined, ''])
    expect(await get('/..%2fdist-private/key.txt')).toEqual([404, undefined, ''])
  })

  it('answers 404 to an address that it cannot read', async () => {
    expect(await get('/%')).toEqual([404, undefined, ''])
    expect(await get('//')).toEqual([404, undefined, ''])
  })
})
