import '@switchyard-ts/ember'
import {
  createChannel,
  defaultBackgrounds,
  defaultThemes,
  defaultViewports,
  decodeArgs,
  encodeArgs,
  Link,
  Panels,
  Phase,
  Shell,
  storyInfos,
  storyTree,
} from '@jig-ts/core'
import type {
  Background,
  CanvasMessage,
  Channel,
  Globals,
  Registry,
  ShellMessage,
  TreeNode,
  Viewport,
} from '@jig-ts/core'
import { CANVAS_QUERY, type JigOptions } from '../start.ts'
import { translator } from '../messages.ts'
import type { JigPlugin, Panel, Tool } from '../plugin.ts'

const stored = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(`jig:${key}`)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

const store = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(`jig:${key}`, JSON.stringify(value))
  } catch {
    // Storage is full or off: the shell works without it.
  }
}

/** A part of the URL as text. A part that is not encoded correctly, such as `100%`, stays as it is. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** What the page URL says: `#/story/<name>?args=<json>`. */
function readHash(): { story: string | null; args: string | null } {
  const [path = '', query = ''] = window.location.hash.slice(1).split('?')
  const match = /^\/story\/(.+)$/.exec(path)
  return {
    story: match ? decoded(match[1]!) : null,
    args: new URLSearchParams(query).get('args'),
  }
}

/** What the options give, or the default. */
function settingsOf(options: JigOptions) {
  return {
    title: options.title ?? 'Jig',
    canvasUrl: options.canvasUrl ?? `${window.location.pathname}?${CANVAS_QUERY}`,
    viewports: options.viewports ?? defaultViewports,
    backgrounds: options.backgrounds ?? defaultBackgrounds,
    themes: options.themes ?? defaultThemes,
  }
}

const hasModifier = (event: KeyboardEvent) =>
  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey

/** The step of an arrow key through the stories. Another key has none. */
const stepOf = (key: string) => (key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0)

/**
 * The shell outside its components: the machine, the link to the canvas, the page URL and
 * what the browser remembers between visits.
 */
export class ShellController {
  readonly machine: Shell
  readonly registry: Registry
  readonly title: string
  /** The page that the iframe loads: this page, as a canvas. */
  readonly canvasUrl: string
  readonly viewports: Viewport[]
  readonly backgrounds: Background[]
  readonly themes: string[]
  readonly panels: Panel[]
  readonly tools: Tool[]
  readonly plugins: JigPlugin[]
  readonly t: ReturnType<typeof translator>

  #frame: HTMLIFrameElement | null = null
  readonly #channel: Channel<CanvasMessage, ShellMessage>
  readonly #handlers: (void | ((message: CanvasMessage) => void))[]
  #teardown: (() => void)[] = []

  constructor(registry: Registry, options: JigOptions, builtIn: JigPlugin[]) {
    this.registry = registry
    const settings = settingsOf(options)
    this.title = settings.title
    this.canvasUrl = settings.canvasUrl
    this.viewports = settings.viewports
    this.backgrounds = settings.backgrounds
    this.themes = settings.themes
    this.plugins = [...builtIn, ...(options.plugins ?? [])]
    this.panels = this.plugins.flatMap(plugin => plugin.panels ?? [])
    this.tools = this.plugins.flatMap(plugin => plugin.tools ?? [])
    this.t = translator({
      ...Object.assign({}, ...this.plugins.map(plugin => plugin.messages ?? {})),
      ...options.messages,
    })

    this.#channel = createChannel<CanvasMessage, ShellMessage>({
      self: window,
      peer: () => this.#frame?.contentWindow ?? null,
    })
    this.machine = this.#newMachine()
    if (stored('panels-collapsed', false)) this.machine.togglePanels()

    this.#handlers = this.plugins.map(plugin => plugin.shell?.(this))
    this.#channel.on(message => this.#receive(message))
    this.#teardown.push(this.machine.subscribe(() => this.#remember()))

    this.#listen()
    this.#fromUrl()
    if (this.machine.selected === null && options.start) this.machine.select(options.start)
  }

  #newMachine(): Shell {
    return new Shell({
      stories: storyInfos(this.registry, story =>
        Object.assign({}, ...this.plugins.map(plugin => plugin.controls?.(story) ?? {})),
      ),
      post: message => this.#channel.post(message),
      globals: stored<Globals>('globals', {}),
      panel: stored('panel', this.panels[0]?.id ?? 'controls'),
      a11y: this.panels.some(panel => panel.id === 'a11y'),
    }).start()
  }

  /** Follows the page URL and the keyboard, until `destroy`. */
  #listen(): void {
    window.addEventListener('popstate', this.#fromUrl)
    window.addEventListener('hashchange', this.#fromUrl)
    document.addEventListener('keydown', this.#arrowKeys)
    document.addEventListener('keydown', this.#slashKey)
    this.#teardown.push(() => {
      window.removeEventListener('popstate', this.#fromUrl)
      window.removeEventListener('hashchange', this.#fromUrl)
      document.removeEventListener('keydown', this.#arrowKeys)
      document.removeEventListener('keydown', this.#slashKey)
    })
  }

  /** The machine, read in a way that a template tracks. */
  get m(): Shell {
    void this.machine.state
    return this.machine
  }

  get tree(): TreeNode[] {
    return storyTree(this.registry.names, this.m.filter)
  }

  get phase(): string {
    return String((Phase.values as Phase[]).find(phase => this.m.matches(phase))?.value ?? 'empty')
  }

  get isCollapsed(): boolean {
    return this.m.matches(Panels.Collapsed)
  }

  get isConnected(): boolean {
    return this.m.matches(Link.Connected)
  }

  /** The selected canvas size, or undefined for the full canvas. */
  get viewport(): Viewport | undefined {
    return this.viewports.find(viewport => viewport.id === this.m.globals.viewport)
  }

  /** 'light' or 'dark' when the user selected one; '' when the system decides. */
  get shellTheme(): string {
    return String(this.m.globals['shellTheme'] ?? '')
  }

  get activePanel(): Panel | undefined {
    return this.panels.find(panel => panel.id === this.m.panel) ?? this.panels[0]
  }

  /** The href of a story in the sidebar. */
  hrefFor = (name: string): string => `#/story/${name.split('/').map(encodeURIComponent).join('/')}`

  /** True for a docs page or a guide page: the sidebar gives it a page icon. */
  isDocs = (name: string): boolean =>
    Boolean(this.registry.get(name)?.module.story.parameters?.docs)

  /** The iframe is in the page: the handshake starts. */
  attachFrame(frame: HTMLIFrameElement | null): void {
    this.#frame = frame
    // Not in the caller's tracking frame: a modifier that reads the machine would run again
    // on every event, and start the handshake again.
    if (frame)
      void Promise.resolve().then(() => this.#frame === frame && this.machine.frameLoading())
  }

  remember(key: string, value: unknown): void {
    store(key, value)
  }

  recall<T>(key: string, fallback: T): T {
    return stored(key, fallback)
  }

  destroy(): void {
    for (const teardown of this.#teardown) teardown()
    this.#channel.destroy()
    this.machine.stop()
  }

  #receive(message: CanvasMessage): void {
    this.#toMachine(message)
    for (const handle of this.#handlers) handle?.(message)
  }

  /** The life of the story: its phases, its actions and the steps of its play function. */
  #toMachine(message: CanvasMessage): void {
    const m = this.machine
    switch (message.type) {
      case 'ready':
        m.canvasReady()
        break
      case 'phase':
        m.phase(message.story, message.phase)
        break
      case 'failed':
        m.failed(message.story, message.message)
        break
      case 'action':
        m.logged(message.entry)
        break
      case 'step':
        m.step(message.step)
        break
      default:
        this.#reportToMachine(message)
    }
  }

  /** What the canvas found about the story. */
  #reportToMachine(message: CanvasMessage): void {
    const m = this.machine
    switch (message.type) {
      case 'a11y:done':
        m.a11yDone(message.violations)
        break
      case 'a11y:failed':
        m.a11yFailed(message.message)
        break
      case 'machines':
        m.machinesChanged(message.machines)
        break
      case 'blocked':
        m.blockedRequest(message.method, message.url)
        break
      case 'request':
        m.requested(message.request)
        break
    }
  }

  #encodedArgs(): string | null {
    return encodeArgs(this.machine.current?.controls ?? {}, this.machine.args) || null
  }

  /** After each event: the URL and the browser storage follow the machine. */
  #remember(): void {
    const m = this.machine
    store('panel', m.panel)
    store('panels-collapsed', m.matches(Panels.Collapsed))
    store('globals', m.globals)
    if (m.selected === null) return
    const args = this.#encodedArgs()
    const hash = this.hrefFor(m.selected) + (args ? `?args=${encodeURIComponent(args)}` : '')
    if (hash === window.location.hash) return
    // A new story is a new history entry; a new arg value is not.
    const method = readHash().story === m.selected ? 'replaceState' : 'pushState'
    window.history[method](null, '', hash)
  }

  /** Selects the story and the args of the page URL, if they are not the current ones. */
  #fromUrl = (): void => {
    const { story, args } = readHash()
    if (story !== null && (story !== this.machine.selected || args !== this.#encodedArgs())) {
      const controls = this.machine.stories.find(info => info.name === story)?.controls ?? {}
      this.machine.select(story, decodeArgs(controls, args))
    }
  }

  /** Up and down select stories, while the focus is on the page or in the sidebar. */
  #arrowKeys = (event: KeyboardEvent): void => {
    const step = stepOf(event.key)
    if (!step || hasModifier(event)) return
    const target = event.target as Element | null
    if (target !== document.body && !target?.closest('[data-jig-sidebar]')) return
    if (target instanceof HTMLInputElement) return
    event.preventDefault()
    this.machine.move(step)
  }

  /** `/` moves the focus to the filter field, except when the focus is in a field. */
  #slashKey = (event: KeyboardEvent): void => {
    if (event.key !== '/' || event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable]')) return
    const filter = document.querySelector<HTMLInputElement>(
      '[data-jig-sidebar] input[type="search"]',
    )
    if (!filter) return
    event.preventDefault()
    filter.focus()
  }
}
