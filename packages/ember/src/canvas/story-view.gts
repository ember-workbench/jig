import Component from '@glimmer/component'
import { htmlSafe, type SafeString } from '@ember/template'
import { modifier } from 'ember-modifier'
import type { ComponentLike } from '@glint/template'
import type { StoryRunner } from './runner.ts'

type Wrapper = ComponentLike<{ Blocks: { default: [] } }>

interface WrapSignature {
  Args: { wrappers: unknown[] | undefined }
  Blocks: { default: [] }
}

/** Nests the story in its decorators, outermost first. */
export class Wrap extends Component<WrapSignature> {
  get first() {
    return this.args.wrappers?.[0] as Wrapper | undefined
  }
  get rest() {
    return (this.args.wrappers ?? []).slice(1)
  }
  <template>
    {{#if this.first}}
      <this.first><Wrap @wrappers={{this.rest}}>{{yield}}</Wrap></this.first>
    {{else}}
      {{yield}}
    {{/if}}
  </template>
}

const LAYOUTS: Record<string, string> = {
  padded: 'padding: 1rem;',
  centered: 'min-height: 100vh; display: grid; place-items: center; padding: 1rem; box-sizing: border-box;',
  fullscreen: '',
}

export interface StoryViewSignature {
  Args: { runner: StoryRunner }
}

/** Shows the story that the runner holds, or why it failed. */
export default class StoryView extends Component<StoryViewSignature> {
  attach = modifier((element: HTMLElement) => {
    this.args.runner.element = element
    return () => {
      this.args.runner.element = null
    }
  })

  get template() {
    return this.args.runner.current?.module.template as ComponentLike | undefined
  }

  /** One of the fixed strings above. */
  get style(): SafeString {
    const layout = this.args.runner.current?.module.story.parameters?.layout ?? 'padded'
    return htmlSafe(LAYOUTS[layout] ?? '')
  }

  /** One item, keyed by the run: a new run makes a new component. */
  get runs(): number[] {
    return this.args.runner.current ? [this.args.runner.run] : []
  }

  <template>
    <div data-jig-story={{@runner.current.name}} style={{this.style}} {{this.attach}}>
      {{#each this.runs key="@identity"}}
        <Wrap @wrappers={{@runner.wrappers}}>
          {{#if this.template}}<this.template />{{/if}}
        </Wrap>
      {{/each}}
    </div>
    {{#if @runner.failed}}
      <pre
        role="alert"
        data-jig-error
        {{! The canvas has the styles of the app only, and not jig.css: the message brings its own. }}
        {{! eslint-disable-next-line ember/template-no-inline-styles }}
        style="margin: 1rem; padding: 1rem; white-space: pre-wrap; font: 13px/1.5 ui-monospace, monospace; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px;"
      >{{@runner.stage.error}}</pre>
    {{/if}}
  </template>
}
