import type { TOC } from '@ember/component/template-only'
import type { NetworkRequest } from '@jig-ts/core'
import type { ShellController } from './controller.ts'
import { tid } from './test-id.ts'

// Not `time`: a helper with the name of an element would replace the element.
const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour12: false })

/** One request. The template starts and ends with no white space: it adds no text node to the table. */
const RequestRow: TOC<{ Args: { request: NetworkRequest; t: ShellController['t'] } }> = <template><tr
    class="jig-network__row {{if @request.blocked 'jig-network__row--blocked'}}"
    data-jig-request="{{@request.method}} {{@request.url}}"
    data-jig-blocked={{if @request.blocked "true"}}
  >
    <td><code>{{@request.method}}</code></td>
    <td><code>{{@request.url}}</code></td>
    <td>
      {{#if @request.blocked}}
        {{@t "network.blocked"}}
      {{else if @request.status}}
        {{@request.status}}
      {{else}}
        {{@t "network.failed"}}
      {{/if}}
    </td>
    <td>{{@request.handler}}</td>
    <td><time>{{clock @request.time}}</time></td>
  </tr></template>

/**
 * The requests of the story: method, path, status, the mock handler that answered, and the
 * time. A request that the network guard blocked is red. `harnessedMocks()` adds this panel.
 */
const NetworkPanel: TOC<{ Args: { jig: ShellController } }> = <template>
  {{#if @jig.m.requests.length}}
    <table class="jig-network" data-jig-network {{tid "jig-network"}}>
      <thead>
        <tr>
          <th scope="col">{{@jig.t "network.method"}}</th>
          <th scope="col">{{@jig.t "network.path"}}</th>
          <th scope="col">{{@jig.t "network.status"}}</th>
          <th scope="col">{{@jig.t "network.handler"}}</th>
          <th scope="col">{{@jig.t "network.time"}}</th>
        </tr>
      </thead>
      <tbody aria-live="polite">
        {{#each @jig.m.requests as |request|}}
          <RequestRow @request={{request}} @t={{@jig.t}} />
        {{/each}}
      </tbody>
    </table>
  {{else}}
    <p class="jig-empty">{{@jig.t "network.none"}}</p>
  {{/if}}
</template>

export default NetworkPanel
