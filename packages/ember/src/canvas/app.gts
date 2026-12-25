import type Application from '@ember/application'
import { getOwner } from '@ember/owner'
import EmberRouter from '@ember/routing/router'
import Route from '@ember/routing/route'
import Component from '@glimmer/component'
import Resolver from 'ember-resolver'
import { createChannel, decodeArgs, defaultBackgrounds, installNetworkGuard } from '@jig-ts/core'
import type { CanvasMessage, Globals, Registry, ShellMessage } from '@jig-ts/core'
import type { JigOptions } from '../start.ts'
import { checkA11y, highlight } from './a11y.ts'
import { applyGlobals } from './globals.ts'
import { machinesPlugin } from './machines.ts'
import { startShowcase } from './showcase.ts'
import { ReplacedError, StoryRunner } from './runner.ts'
import StoryView from './story-view.gts'

/** The route-level modules of the host app. The canvas has its own, and does not load these. */
const routeModule = (prefix: string) => new RegExp(`^${prefix}/(routes|templates|controllers)/`)

/** The host app's modules without its pages. `keep` lists the ones that components need. */
export function canvasModules(
  modules: Record<string, unknown>,
  prefix: string,
  keep: RegExp[] = [],
): Record<string, unknown> {
  const isRoute = routeModule(prefix)
  return Object.fromEntries(
    Object.entries(modules).filter(
      ([name]) => !isRoute.test(name) || keep.some(pattern => pattern.test(name)),
    ),
  )
}

/** The whole page of the canvas: the story, and nothing more. */
function rootTemplate(registry: Registry, options: JigOptions) {
  return class CanvasRoot extends Component {
    runner = connect(getOwner(this)!, registry, options)
    <template><StoryView @runner={{this.runner}} /></template>
  }
}

/**
 * Puts the phase of the story on `<html>`, for tools that open the canvas page alone:
 * `data-jig-phase` is `ready`, `played` or `failed` when the story is complete, and
 * `data-jig-snapshot="skip"` marks a story that has no screenshot.
 */
function markPage(message: CanvasMessage, registry: Registry): void {
  const root = document.documentElement
  if (message.type === 'phase') {
    root.dataset['jigPhase'] = message.phase
    if (message.phase === 'loading') {
      const skip = registry.get(message.story)?.module.story.parameters?.snapshot?.skip
      if (skip) root.dataset['jigSnapshot'] = 'skip'
      else delete root.dataset['jigSnapshot']
    }
  } else if (message.type === 'failed') {
    root.dataset['jigPhase'] = 'failed'
  }
}

/**
 * The browser sends an `error` event when a ResizeObserver has more work for the next frame.
 * Nothing is broken, so the story does not fail.
 */
const isNotice = (event: ErrorEvent) => /^ResizeObserver loop /.test(event.message)

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Checks the accessibility of the story on the stage, and reports the result. */
function a11yCheck(runner: StoryRunner): () => void {
  let checks = 0
  return () => {
    const check = ++checks
    // The result of an older check can be about another story: only the last one counts.
    const report = (result: CanvasMessage) => {
      if (check === checks) runner.report(result)
    }
    const element = runner.element
    if (!element) return report({ type: 'a11y:failed', message: 'There is no story.' })
    checkA11y(element, runner.current?.module.story.parameters?.a11y?.known).then(
      violations => report({ type: 'a11y:done', violations }),
      (error: unknown) => report({ type: 'a11y:failed', message: reasonOf(error) }),
    )
  }
}

/** What the canvas does with a message of the shell. The plugins get each message after it. */
function shellHandler(runner: StoryRunner, options: JigOptions): (message: ShellMessage) => void {
  const check = a11yCheck(runner)
  const setGlobals = (globals: Globals) => {
    runner.globals = globals
    applyGlobals(document, globals, options.backgrounds ?? defaultBackgrounds)
  }
  return message => {
    switch (message.type) {
      case 'select':
        setGlobals(message.globals)
        runner.show(message.story, message.args)
        break
      case 'globals':
        setGlobals(message.globals)
        break
      case 'args':
        runner.setArgs(message.args)
        break
      case 'play':
        runner.machine.replay()
        break
      case 'highlight':
        highlight(document, message.selector)
        break
      case 'a11y':
        check()
        break
    }
  }
}

/** An error that Ember does not handle: the story is broken, and the shell must show it. */
function crashOnErrors(runner: StoryRunner): void {
  const crash = (reason: unknown) => runner.machine.crash(reasonOf(reason))
  window.addEventListener('error', event => {
    if (!isNotice(event)) crash(event.error ?? event.message)
  })
  window.addEventListener('unhandledrejection', event => {
    // A step with no `await`, from the story before: it is not an error of this story.
    if (!(event.reason instanceof ReplacedError)) crash(event.reason)
  })
}

/** A page of its own: `?jig-canvas&story=UI/Button&args={...}`. Screenshots use this. */
function showFromUrl(
  runner: StoryRunner,
  registry: Registry,
  listen: (listener: (message: CanvasMessage) => void) => void,
): void {
  const query = new URLSearchParams(window.location.search)
  const name = query.get('story')
  if (name === null) return
  const story = registry.get(name)
  const args = story ? decodeArgs(story.module.story.props?.__controls ?? {}, query.get('args')) : {}
  if (query.has('showcase')) listen(startShowcase(runner, name, args))
  runner.show(name, args)
}

/** Makes the runner, and links it to the shell (or, without a shell, to the page URL). */
function connect(owner: object, registry: Registry, options: JigOptions): StoryRunner {
  // A canvas URL that names a story runs alone, in a frame or not: `<jig-showcase>` frames it.
  const framed = window.parent !== window && !new URLSearchParams(window.location.search).has('story')
  const listeners: ((message: CanvasMessage) => void)[] = []
  const plugins = [machinesPlugin(), ...(options.plugins ?? [])]
  const channel = createChannel<ShellMessage, CanvasMessage>({
    self: window,
    peer: () => (framed ? window.parent : null),
  })
  const runner = new StoryRunner({
    owner,
    registry,
    report: message => {
      channel.post(message)
      markPage(message, registry)
      for (const listen of listeners) listen(message)
    },
    setup: options.setup ?? [],
    decorators: options.decorators ?? [],
    plugins,
    mocks: options.mocks ?? [],
  })
  const handlers = [shellHandler(runner, options), ...plugins.map(plugin => plugin.canvas?.(runner))]
  channel.on(message => {
    for (const handle of handlers) handle?.(message)
  })
  crashOnErrors(runner)

  if (framed) channel.post({ type: 'ready' })
  else showFromUrl(runner, registry, listener => listeners.push(listener))
  return runner
}

/** Starts the host app without its routes, with the story as its only page. */
export function startCanvas(options: JigOptions, registry: Registry): Application {
  const prefix = options.config.modulePrefix
  if (options.block?.length) {
    // One channel for all requests: each channel adds a listener to the page.
    const channel = createChannel<ShellMessage, CanvasMessage>({ self: window, peer: () => window.parent })
    installNetworkGuard({
      block: options.block,
      onBlocked: (method, url) => {
        console.warn(`[jig] Blocked ${method} ${url}: mock it in the story's setup.`)
        if (window.parent !== window) channel.post({ type: 'blocked', method, url })
      },
    })
  }

  class CanvasRouter extends EmberRouter {
    location = 'none'
    rootURL = '/'
  }
  const routes = options.routes
  CanvasRouter.map(function () {
    // The app's route names, without their modules: links render, and go nowhere.
    routes?.call(this)
  })

  /** A link in a story must not replace the story. */
  class CanvasApplicationRoute extends Route {
    constructor(...args: ConstructorParameters<typeof Route>) {
      super(...args)
      const router = (getOwner(this) as { lookup(name: string): unknown }).lookup('service:router') as {
        on(event: string, fn: (transition: { to?: { name: string }; from?: unknown; abort(): void }) => void): void
      }
      router.on('routeWillChange', transition => {
        const name = transition.to?.name
        if (transition.from && name && name !== 'index' && name !== 'application') {
          transition.abort()
          console.info(`[jig] Ignored a transition to the "${name}" route.`)
        }
      })
    }
  }

  const modules = {
    ...canvasModules(options.modules, prefix, options.keep),
    [`${prefix}/router`]: { default: CanvasRouter },
    [`${prefix}/routes/application`]: { default: CanvasApplicationRoute },
    [`${prefix}/templates/application`]: { default: rootTemplate(registry, options) },
  }
  class CanvasApp extends options.App {
    Resolver = Resolver.withModules(modules)
  }
  return CanvasApp.create({ ...options.config.APP, autoboot: true })
}
