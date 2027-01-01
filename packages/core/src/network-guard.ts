export interface NetworkGuardOptions {
  /**
   * What a story must not reach: an origin (`https://api.example.com`), or a pattern for the
   * path and query of a same-origin URL (`/^\/api\//`).
   */
  block: (string | RegExp)[]
  /** Called for each blocked request. */
  onBlocked?: (method: string, url: string) => void
}

/**
 * Stops `fetch` and `XMLHttpRequest` calls that match `block`, so that a story never reaches
 * a real API. A mock library that replaces `fetch` after this still sees every request.
 * Returns a function that puts the native ones back.
 */
export function installNetworkGuard({ block, onBlocked }: NetworkGuardOptions): () => void {
  const isBlocked = (url: URL) =>
    block.some(rule =>
      typeof rule === 'string' ? url.origin === rule : rule.test(url.pathname + url.search),
    )

  /** The request as the report shows it, or null when it can go. */
  const check = (method: string, raw: string | URL): string | null => {
    const url = new URL(raw, globalThis.location?.href ?? 'http://localhost')
    if (!isBlocked(url)) return null
    const shown = typeof raw === 'string' && raw.startsWith('/') ? url.href : String(raw)
    onBlocked?.(method.toUpperCase(), shown)
    return `${method.toUpperCase()} ${shown}`
  }

  const nativeFetch = globalThis.fetch
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const isRequest = typeof Request !== 'undefined' && input instanceof Request
    const method = init?.method ?? (isRequest ? input.method : 'GET')
    const blocked = check(method, isRequest ? input.url : (input as string | URL))
    if (blocked === null) return nativeFetch(input, init)
    return Promise.resolve(
      new Response(
        JSON.stringify({ detail: `Blocked by Jig: ${blocked} is not mocked in this story.` }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    )
  }

  const NativeXHR = globalThis.XMLHttpRequest
  if (NativeXHR) {
    globalThis.XMLHttpRequest = class GuardedXMLHttpRequest extends NativeXHR {
      #blocked = false
      #failed = false
      override get readyState(): number {
        return this.#failed ? 4 : super.readyState
      }
      override open(
        method: string,
        url: string | URL,
        async = true,
        username?: string | null,
        password?: string | null,
      ): void {
        this.#blocked = check(method, url) !== null
        this.#failed = false
        super.open(method, url, async, username, password)
      }
      override send(body?: Document | XMLHttpRequestBodyInit | null): void {
        if (!this.#blocked) return super.send(body)
        queueMicrotask(() => this.#fail())
      }
      /** A network error: status 0 and the events of a browser when the server is not there. */
      #fail(): void {
        this.#failed = true
        this.dispatchEvent(new Event('readystatechange'))
        this.dispatchEvent(new ProgressEvent('error'))
        this.dispatchEvent(new ProgressEvent('loadend'))
      }
    }
  }

  return () => {
    globalThis.fetch = nativeFetch
    if (NativeXHR) globalThis.XMLHttpRequest = NativeXHR
  }
}
