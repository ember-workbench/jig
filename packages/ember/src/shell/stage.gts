// The parts around the canvas iframe. Each template starts and ends with no white space, so that
// a part adds no text node to the page.
import type { TOC } from '@ember/component/template-only'
import type { ShellController } from './controller.ts'
import Icon from './icons.gts'
import { tid } from './test-id.ts'

type Part = TOC<{ Args: { jig: ShellController } }>

const concat = (...parts: unknown[]) => parts.join('')
const folders = (name: string | null) => (name ?? '').split('/').slice(0, -1)
const leaf = (name: string | null) => (name ?? '').split('/').pop()

/** The bar above the canvas: the name of the story, the tools and the phase. */
export const StageToolbar: Part = <template><header class="jig-toolbar">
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
  </header></template>

/** What the stage shows when no story is selected. */
export const Welcome: Part = <template>{{#unless @jig.m.selected}}
    <div class="jig-welcome">
      <span class="jig-welcome__icon"><Icon @name="pointer" /></span>
      <h2>{{@jig.t "canvas.welcome.title"}}</h2>
      <p>{{@jig.t "canvas.welcome.text"}}</p>
    </div>
  {{/unless}}</template>

/** Why there is no canvas, or why the story failed. */
export const StageError: Part = <template>{{#if @jig.m.linkError}}
    <p class="jig-alert" role="alert">{{@jig.m.linkError}}</p>
  {{else if @jig.m.error}}
    <p class="jig-alert" role="alert" data-jig-story-error {{tid "jig-story-error"}}>
      <strong>{{@jig.t "canvas.error"}}:</strong>
      {{@jig.m.error}}
    </p>
  {{/if}}</template>

/** The requests that the network guard stopped. */
export const BlockedRequests: Part = <template>{{#if @jig.m.blocked.length}}
    <details class="jig-alert jig-alert--warn">
      <summary>{{@jig.t "canvas.blocked"}} ({{@jig.m.blocked.length}})</summary>
      <ul>
        {{#each @jig.m.blocked as |request|}}
          <li><code>{{request.method}} {{request.url}}</code></li>
        {{/each}}
      </ul>
    </details>
  {{/if}}</template>
