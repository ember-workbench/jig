import Component from '@glimmer/component'
import { on } from '@ember/modifier'
import type { TOC } from '@ember/component/template-only'
import { A11yState, type A11yViolation } from '@jig-ts/core'
import type { ShellController } from './controller.ts'
import { tid } from './test-id.ts'

interface ViolationSignature {
  Args: { violation: A11yViolation; mark: (selector: string | null) => () => void }
}

/** One problem: its rule, its help, the reason when it is known, and its targets. */
const Violation: TOC<ViolationSignature> = <template>
  <li
    class="jig-a11y__item"
    data-jig-violation={{@violation.id}}
    data-impact={{@violation.impact}}
    data-jig-known={{if @violation.known "true"}}
  >
    <span class="jig-a11y__impact">{{@violation.impact}}</span>
    <span>{{@violation.help}}</span>
    <a href={{@violation.helpUrl}} target="_blank" rel="noopener noreferrer">{{@violation.id}}</a>
    {{#if @violation.known}}<p class="jig-a11y__reason">{{@violation.known}}</p>{{/if}}
    <ul class="jig-a11y__targets">
      {{#each @violation.targets as |target|}}
        <li>
          <button
            type="button"
            class="jig-a11y__target"
            data-jig-target
            {{on "click" (@mark target)}}
            {{on "mouseenter" (@mark target)}}
            {{on "focus" (@mark target)}}
            {{on "mouseleave" (@mark null)}}
            {{on "blur" (@mark null)}}
          ><code>{{target}}</code></button>
        </li>
      {{/each}}
    </ul>
  </li>
</template>

interface ViolationsSignature {
  Args: {
    open: A11yViolation[]
    known: A11yViolation[]
    mark: ViolationSignature['Args']['mark']
    t: ShellController['t']
  }
}

/**
 * The result of a check: the problems, then the known exceptions. The template starts and ends
 * with no white space, so that it adds no text node to the page.
 */
const Violations: TOC<ViolationsSignature> = <template>{{#if @open.length}}
    <ul class="jig-a11y__list">
      {{#each @open as |violation|}}
        <Violation @violation={{violation}} @mark={{@mark}} />
      {{/each}}
    </ul>
  {{else}}
    <p class="jig-empty jig-ok">{{@t "a11y.none"}}</p>
  {{/if}}
  {{#if @known.length}}
    <p class="jig-empty" data-jig-a11y-known-title>{{@t "a11y.known"}}</p>
    <ul class="jig-a11y__list jig-a11y__list--known" data-jig-a11y-known>
      {{#each @known as |violation|}}
        <Violation @violation={{violation}} @mark={{@mark}} />
      {{/each}}
    </ul>
  {{/if}}</template>

interface Signature {
  Args: { jig: ShellController }
}

/** The accessibility problems in the story, from axe-core. */
export default class A11yPanel extends Component<Signature> {
  get state(): 'off' | 'idle' | 'running' | 'done' | 'failed' {
    const m = this.args.jig.m
    if (!m.a11yEnabled) return 'off'
    if (m.matches(A11yState.Running) || m.matches(A11yState.Scheduled)) return 'running'
    if (m.matches(A11yState.Done)) return 'done'
    if (m.matches(A11yState.Failed)) return 'failed'
    return 'idle'
  }

  is = (state: string) => this.state === state

  get open() {
    return this.args.jig.m.violations.filter(v => !v.known)
  }

  get known() {
    return this.args.jig.m.violations.filter(v => v.known)
  }

  mark = (selector: string | null) => () => this.args.jig.machine.highlight(selector)

  <template>
    <div class="jig-a11y" data-jig-a11y {{tid "jig-a11y"}}>
      {{#if (this.is "off")}}
        <p class="jig-empty">{{@jig.t "a11y.off"}}</p>
      {{else if (this.is "idle")}}
        <p class="jig-empty">{{@jig.t "a11y.idle"}}</p>
      {{else if (this.is "running")}}
        <p class="jig-empty" role="status">{{@jig.t "a11y.running"}}</p>
      {{else if (this.is "failed")}}
        <p class="jig-error" role="alert">{{@jig.t "a11y.failed"}} {{@jig.m.a11yError}}</p>
      {{else~}}
        <Violations @open={{this.open}} @known={{this.known}} @mark={{this.mark}} @t={{@jig.t}} />
      {{~/if}}
    </div>
  </template>
}
