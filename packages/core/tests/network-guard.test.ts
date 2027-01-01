// @vitest-environment jsdom
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { installNetworkGuard } from '../src/index'

let restore: (() => void) | undefined
afterEach(() => restore?.())

describe('network guard', () => {
  it('answers a blocked fetch with a 404 that names the request, and reports it', async () => {
    const native = vi.fn(async () => new Response('real'))
    globalThis.fetch = native as never
    const onBlocked = vi.fn()
    restore = installNetworkGuard({ block: ['https://api.example.com', /^\/api\//], onBlocked })

    const response = await fetch('https://api.example.com/users', { method: 'post' })
    expect(response.status).toBe(404)
    expect((await response.json()).detail).toMatch(/POST https:\/\/api\.example\.com\/users/)
    expect(onBlocked).toHaveBeenCalledWith('POST', 'https://api.example.com/users')
    expect((await fetch('/api/things')).status).toBe(404)
    expect(native).not.toHaveBeenCalled()
  })

  it('lets other requests through, and restores the natives', async () => {
    const native = vi.fn(async () => new Response('real'))
    globalThis.fetch = native as never
    const NativeXHR = window.XMLHttpRequest
    restore = installNetworkGuard({ block: ['https://api.example.com'] })
    expect(await (await fetch('/assets/app.css')).text()).toBe('real')
    expect(window.XMLHttpRequest).not.toBe(NativeXHR)
    restore()
    restore = undefined
    expect(globalThis.fetch).toBe(native)
    expect(window.XMLHttpRequest).toBe(NativeXHR)
  })

  it('names a request by its full address, also when the story gives only a path', async () => {
    const onBlocked = vi.fn()
    restore = installNetworkGuard({ block: ['https://api.example.com', /^\/api\//], onBlocked })

    await fetch('/api/things?page=2')
    await fetch(new URL('https://api.example.com/users'))
    await fetch('https://api.example.com')
    expect(onBlocked.mock.calls).toEqual([
      ['GET', `${location.origin}/api/things?page=2`],
      ['GET', 'https://api.example.com/users'],
      ['GET', 'https://api.example.com'],
    ])
  })

  it('blocks a Request object, and reports its own method and address', async () => {
    const native = vi.fn(async () => new Response('real'))
    globalThis.fetch = native as never
    const onBlocked = vi.fn()
    restore = installNetworkGuard({ block: ['https://api.example.com'], onBlocked })

    const response = await fetch(new Request('https://api.example.com/users', { method: 'PUT' }))
    expect(response.status).toBe(404)
    expect(onBlocked).toHaveBeenCalledWith('PUT', 'https://api.example.com/users')
    expect(native).not.toHaveBeenCalled()
  })

  it('answers a blocked fetch with JSON, also when nobody listens for the report', async () => {
    restore = installNetworkGuard({ block: ['https://api.example.com'] })
    const response = await fetch('https://api.example.com/users')
    expect(response.headers.get('Content-Type')).toBe('application/json')
    expect((await response.json()).detail).toMatch(/^Blocked by Jig: GET https:/)
  })
})

// A real server, so that a test sees what goes over the network.
describe('network guard for XMLHttpRequest', () => {
  let server: Server
  let origin: string
  let received: string[]

  const bodyOf = async (request: IncomingMessage) => {
    let body = ''
    for await (const chunk of request) body += chunk
    return body
  }

  beforeAll(async () => {
    server = createServer(async (request, response) => {
      const body = await bodyOf(request)
      received.push(`${request.method} ${request.url} ${body}`.trim())
      response.writeHead(200, { 'Access-Control-Allow-Origin': '*' })
      response.end('real')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  beforeEach(() => {
    received = []
  })
  afterAll(() => new Promise(resolve => server.close(resolve)))

  /** Sends a request. Gives the events of its end, in order, with the last one `loadend`. */
  const send = (xhr: XMLHttpRequest, method: string, url: string, body?: string) =>
    new Promise<string[]>(resolve => {
      const events: string[] = []
      for (const type of ['load', 'error', 'abort', 'timeout'])
        xhr.addEventListener(type, () => events.push(type), { once: true })
      xhr.addEventListener('loadend', () => resolve([...events, 'loadend']), { once: true })
      xhr.open(method, url)
      xhr.send(body)
      events.push('sent')
    })

  it('fails a blocked request with a network error, and sends nothing', async () => {
    const onBlocked = vi.fn()
    restore = installNetworkGuard({ block: [origin], onBlocked })
    const xhr = new XMLHttpRequest()
    // The error comes after `send` returns, as for a server that is not there.
    expect(await send(xhr, 'post', `${origin}/users`, 'Ada')).toEqual(['sent', 'error', 'loadend'])
    expect(xhr.status).toBe(0)
    expect(xhr.responseText).toBe('')
    expect(onBlocked.mock.calls).toEqual([['POST', `${origin}/users`]])

    // An allowed request after it: the server gets this one only.
    restore()
    await send(new XMLHttpRequest(), 'GET', `${origin}/after`)
    expect(received).toEqual(['GET /after'])
  })

  it('lets an allowed request through, with its method, its body and its answer', async () => {
    const onBlocked = vi.fn()
    restore = installNetworkGuard({ block: ['https://api.example.com', /^\/api\//], onBlocked })
    const xhr = new XMLHttpRequest()
    expect(await send(xhr, 'POST', `${origin}/users`, 'Ada')).toEqual(['sent', 'load', 'loadend'])
    expect(xhr.status).toBe(200)
    expect(xhr.responseText).toBe('real')
    expect(received).toEqual(['POST /users Ada'])
    expect(onBlocked).not.toHaveBeenCalled()
  })

  it('ends a blocked request for code that reads only `readyState`', async () => {
    restore = installNetworkGuard({ block: [origin] })
    const xhr = new XMLHttpRequest()
    const states: number[] = []
    xhr.onreadystatechange = () => states.push(xhr.readyState)
    await send(xhr, 'GET', `${origin}/users`)
    expect(states).toEqual([1, 4])
    xhr.open('GET', `${origin}/users`)
    expect(xhr.readyState).toBe(1)
  })

  it('checks each `open` of one XMLHttpRequest', async () => {
    restore = installNetworkGuard({ block: [/^\/api\//] })
    const xhr = new XMLHttpRequest()
    expect(await send(xhr, 'GET', `${origin}/api/things`)).toEqual(['sent', 'error', 'loadend'])
    expect(await send(xhr, 'GET', `${origin}/things`)).toEqual(['sent', 'load', 'loadend'])
    expect(received).toEqual(['GET /things'])
  })
})
