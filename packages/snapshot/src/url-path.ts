/** The path of a URL, decoded. A URL that is not valid, such as `//` or `/%`, has none. */
export function urlPath(url: string): string | undefined {
  try {
    return decodeURIComponent(new URL(url, 'http://localhost').pathname)
  } catch {
    return undefined
  }
}
