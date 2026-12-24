import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  extname,
  isAbsolute,
  join,
  normalize,
  relative,
  resolve as resolvePath,
  sep,
} from 'node:path'
import { urlPath } from './url-path.js'

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.map': 'application/json',
}

/** Whether `file` is in the folder `root`. `/site-old` is not in `/site`. */
function isInside(root: string, file: string): boolean {
  const path = relative(root, file)
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

/**
 * Serves `dir` under `base` (for example `/sub/folder/`), with no rewrites: what a plain
 * static host does. Resolves with the server and the URL of the folder.
 */
export function serve(dir: string, base = '/'): Promise<{ server: Server; url: string }> {
  const root = resolvePath(dir)
  const server = createServer((req, res) => {
    const path = urlPath(req.url ?? '/')
    if (!path?.startsWith(base)) {
      res.writeHead(404).end()
      return
    }
    let file = join(root, normalize(path.slice(base.length)))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!isInside(root, file) || !existsSync(file)) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
  })
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      resolve({ server, url: `http://127.0.0.1:${port}${base}` })
    })
  })
}
