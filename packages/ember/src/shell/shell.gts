import { tid } from './test-id.ts'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { htmlSafe, type SafeString } from '@ember/template'
import { modifier } from 'ember-modifier'
import type { ShellController } from './controller.ts'
import Tabs from './tabs.gts'
import Sidebar from './sidebar.gts'
import { BlockedRequests, StageError, StageToolbar, Welcome } from './stage.gts'

interface Signature {
  Args: { jig: ShellController }
}

const MIN_PANELS = 120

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
      <Sidebar @jig={{@jig}} @onFilter={{this.filter}} />

      <main class="jig-main">
        <StageToolbar @jig={{@jig}} />

        <div class="jig-stage {{if this.viewportSize 'jig-stage--sized'}}">
          <iframe
            class="jig-frame"
            title={{@jig.t "canvas.title"}}
            src={{@jig.canvasUrl}}
            style={{this.frameStyle}}
            {{this.frame}}
            {{tid "jig-canvas"}}
          ></iframe>
          {{! One line: a line break here is a text node on the stage. }}
          <Welcome @jig={{@jig}} /><StageError @jig={{@jig}} /><BlockedRequests @jig={{@jig}} />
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
            {{! A drag starts when the pointer goes down. }}
            {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding }}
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
