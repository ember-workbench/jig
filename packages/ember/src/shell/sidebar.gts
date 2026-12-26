import type { TOC } from '@ember/component/template-only'
import { on } from '@ember/modifier'
import { JIG_MARK_URL } from '../favicon.ts'
import type { ShellController } from './controller.ts'
import Icon from './icons.gts'
import Tree from './tree.gts'

/**
 * The sidebar: the title, the filter field and the tree of the stories. The template starts and
 * ends with no white space, so that it adds no text node to the page.
 */
const Sidebar: TOC<{ Args: { jig: ShellController; onFilter: (event: Event) => void } }> = <template><nav class="jig-sidebar" aria-label={{@jig.t "sidebar.label"}} data-jig-sidebar>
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
        {{on "input" @onFilter}}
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
  </nav></template>

export default Sidebar
