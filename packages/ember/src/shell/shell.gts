import { tid } from './test-id.ts'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { htmlSafe, type SafeString } from '@ember/template'
import { modifier } from 'ember-modifier'
import type { ShellController } from './controller.ts'
import Tabs from './tabs.gts'
import Tree from './tree.gts'
import Icon from './icons.gts'
import { JIG_MARK_URL } from '../favicon.ts'

interface Signature {
  Args: { jig: ShellController }
}

const MIN_PANELS = 120
const concat = (...parts: unknown[]) => parts.join('')
const folders = (name: string | null) => (name ?? '').split('/').slice(0, -1)
const leaf = (name: string | null) => (name ?? '').split('/').pop()

/** The whole shell: the sidebar, the toolbar, the canvas iframe and the panels. */
export default class ShellView extends Component<Signature> {
  @tracked panelsHeight = this.args.jig.recall('panels-height', 280)
  @tracked dragging = false

  frame = modifier((element: HTMLIFrameElement) => {
    this.args.jig.attachFrame(element)
    return () => this.args.jig.attachFrame(null)
  })

  filter = (event: Event) => {
    this.args.jig.machine.setFilter((event.target as HTMLInputElement).value)
  }

  /** The attribute is not there when the system decides. */
  get shellTheme(): string | undefined {
    return this.args.jig.shellTheme || undefined
  }

  // The style values are numbers that the shell computes: safe to bind.
  get gridStyle(): SafeString {
    return htmlSafe(this.args.jig.isCollapsed ? '' : `--jig-panels-height: ${this.panelsHeight}px`)
  }

  get frameStyle(): SafeString {
    const { viewportSize } = this
    return htmlSafe(
      viewportSize ? `width: ${Number(viewportSize.width)}px; height: ${Number(viewportSize.height)}px;` : '',
    )
  }

  get viewportSize() {
    return this.args.jig.viewport
  }

  // ---- The handle between the canvas and the panels -----------------------------------------

  startDrag = (event: PointerEvent) => {
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    this.dragging = true
  }

  drag = (event: PointerEvent) => {
    if (!this.dragging) return
    this.resize(window.innerHeight - event.clientY)
  }

  endDrag = () => {
    this.dragging = false
    this.args.jig.remember('panels-height', this.panelsHeight)
  }

  /** The handle is a separator that the keyboard can move. */
  handleKeys = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowUp' ? 24 : event.key === 'ArrowDown' ? -24 : 0
    if (!step) return
    event.preventDefault()
    this.resize(this.panelsHeight + step)
    this.args.jig.remember('panels-height', this.panelsHeight)
  }

  resize(height: number) {
    this.panelsHeight = Math.round(Math.min(Math.max(height, MIN_PANELS), window.innerHeight - 160))
  }

  <template>
    <div
      class="jig-shell {{if this.dragging 'jig-shell--dragging'}}"
      data-jig-shell
      data-jig-phase={{@jig.phase}}
      data-jig-theme={{this.shellTheme}}
      style={{this.gridStyle}}
      {{tid "jig-shell"}}
    >
      <nav class="jig-sidebar" aria-label={{@jig.t "sidebar.label"}} data-jig-sidebar>
        <h1 class="jig-sidebar__title"><img class="jig-sidebar__mark" src={{JIG_MARK_URL}} alt="" width="24" height="24" />{{@jig.title}}</h1>
        <div class="jig-search">
          <Icon @name="search" class="jig-search__icon" />
          <input
            type="search"
            class="jig-input"
            placeholder={{@jig.t "sidebar.filter"}}
            aria-label={{@jig.t "sidebar.filter"}}
            aria-keyshortcuts="/"
            value={{@jig.m.filter}}
            {{on "input" this.filter}}
          />
          <kbd class="jig-search__key" aria-hidden="true">/</kbd>
        </div>
        {{#if @jig.tree.length}}
          <Tree @nodes={{@jig.tree}} @selected={{@jig.m.selected}} @hrefFor={{@jig.hrefFor}} @isDocs={{@jig.isDocs}} />
        {{else if @jig.m.filter}}
          <p class="jig-empty">{{@jig.t "sidebar.empty" filter=@jig.m.filter}}</p>
        {{else}}
          <p class="jig-empty">{{@jig.t "sidebar.none"}}</p>
        {{/if}}
      </nav>

      <main class="jig-main">
        <header class="jig-toolbar">
          {{! No white space between the parts: the heading text is the full story name. }}
          <h2 class="jig-toolbar__name">
            {{~#each (folders @jig.m.selected) as |folder|~}}
              <span class="jig-toolbar__folder">{{folder}}</span><span class="jig-toolbar__sep">/</span>
            {{~/each~}}
            <span class="jig-toolbar__story">{{leaf @jig.m.selected}}</span>
          {{~! ~}}</h2>
          <div class="jig-toolbar__tools" role="toolbar" aria-label={{@jig.t "toolbar.label"}}>
            {{#each @jig.tools key="id" as |tool|}}
              <tool.component @jig={{@jig}} />
            {{/each}}
          </div>
          <span class="jig-phase" data-jig-phase-badge role="status" {{tid "jig-phase"}}>{{@jig.t (concat "phase." @jig.phase)}}</span>
        </header>

        <div class="jig-stage {{if this.viewportSize 'jig-stage--sized'}}">
          <iframe
            class="jig-frame"
            title={{@jig.t "canvas.title"}}
            src={{@jig.canvasUrl}}
            style={{this.frameStyle}}
            {{this.frame}}
            {{tid "jig-canvas"}}
          ></iframe>
          {{#unless @jig.m.selected}}
            <div class="jig-welcome">
              <span class="jig-welcome__icon"><Icon @name="pointer" /></span>
              <h2>{{@jig.t "canvas.welcome.title"}}</h2>
              <p>{{@jig.t "canvas.welcome.text"}}</p>
            </div>
          {{/unless}}
          {{#if @jig.m.linkError}}
            <p class="jig-alert" role="alert">{{@jig.m.linkError}}</p>
          {{else if @jig.m.error}}
            <p class="jig-alert" role="alert" data-jig-story-error {{tid "jig-story-error"}}>
              <strong>{{@jig.t "canvas.error"}}:</strong>
              {{@jig.m.error}}
            </p>
          {{/if}}
          {{#if @jig.m.blocked.length}}
            <details class="jig-alert jig-alert--warn">
              <summary>{{@jig.t "canvas.blocked"}} ({{@jig.m.blocked.length}})</summary>
              <ul>
                {{#each @jig.m.blocked as |request|}}
                  <li><code>{{request.method}} {{request.url}}</code></li>
                {{/each}}
              </ul>
            </details>
          {{/if}}
        </div>

        {{#unless @jig.isCollapsed}}
          <div
            class="jig-handle"
            role="separator"
            aria-orientation="horizontal"
            aria-label={{@jig.t "panels.resize"}}
            aria-valuenow={{this.panelsHeight}}
            aria-valuemin="120"
            tabindex="0"
            {{on "pointerdown" this.startDrag}}
            {{on "pointermove" this.drag}}
            {{on "pointerup" this.endDrag}}
            {{on "pointercancel" this.endDrag}}
            {{on "keydown" this.handleKeys}}
          ></div>
        {{/unless}}

        <Tabs @jig={{@jig}} />
      </main>
    </div>
  </template>
}
