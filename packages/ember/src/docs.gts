import type { TOC } from '@ember/component/template-only'
import { htmlSafe } from '@ember/template'
import type { ComponentLike } from '@glint/template'
import { docsGroups, storiesIn } from '@jig-ts/core'
import type { Control, StoryModule } from '@jig-ts/core'
import { Wrap } from './canvas/story-view.gts'
import StorySource from './story-source.gts'

/** A `*.docs.md` module, as the Vite plugin makes it. */
interface DocsModule {
  title: string
  /** The place of the page in its folder, from `order:` in the front matter. */
  order?: number
  /** The page: a template component, or HTML. */
  default: unknown
}

interface DocsEntry {
  name: string
  module: StoryModule
}

/**
 * The colours of highlighted code, by the kind of token that the Vite plugin marks. A code
 * block of the docs page is dark in the two themes, so these are the dark colours of the shell
 * (`jig.css`). Each has a contrast of 4.5:1 or more on the block.
 */
const CODE_COLOURS = {
  keyword: '#ff7b72',
  constant: '#79c0ff',
  string: '#a5d6ff',
  'string-expression': '#7ee787',
  function: '#d2a8ff',
  parameter: '#ffa657',
  comment: '#8b949e',
  link: '#79c0ff',
  inserted: '#7ee787',
  deleted: '#ffa198',
  changed: '#ffa657',
}

/** The docs page styles. They are scoped to the page: the stories in it keep the app styles. */
const DOCS_CSS = `
[data-jig-docs] {
  --jd-fg: #0f172a; --jd-text: #334155; --jd-muted: #5b6577; --jd-border: #e2e8f0;
  --jd-surface: #fff; --jd-subtle: #f8fafc; --jd-code: #f1f5f9; --jd-accent: #0369a1;
  --jd-dot: rgb(15 23 42 / 10%); --jd-shadow: 0 1px 2px rgb(15 23 42 / 5%);
  max-width: 56rem; margin: 0 auto; padding: 1rem 0 4rem;
  font: 15px/1.7 Inter, system-ui, -apple-system, sans-serif; color: var(--jd-text);
  -webkit-font-smoothing: antialiased;
}
[data-jig-docs] h1 { margin: 0 0 0.75rem; font-size: 2.25rem; font-weight: 700; letter-spacing: -0.025em; line-height: 1.15; color: var(--jd-fg); }
[data-jig-docs] h2 { margin: 2.5rem 0 0.75rem; font-size: 1.375rem; font-weight: 650; letter-spacing: -0.015em; line-height: 1.3; color: var(--jd-fg); }
[data-jig-docs] h3 { margin: 2rem 0 0.5rem; font-size: 1.0625rem; font-weight: 600; color: var(--jd-fg); }
[data-jig-docs] p, [data-jig-docs] ul, [data-jig-docs] ol { margin: 0 0 1rem; }
[data-jig-docs] li + li { margin-top: 0.25rem; }
[data-jig-docs] strong { font-weight: 600; color: var(--jd-fg); }
[data-jig-docs] a { color: var(--jd-accent); text-decoration: underline; text-decoration-color: color-mix(in srgb, currentcolor 35%, transparent); text-underline-offset: 3px; }
[data-jig-docs] a:hover { text-decoration-color: currentcolor; }
[data-jig-docs] code { padding: 0.125em 0.375em; font: 0.85em/1.5 ui-monospace, 'SF Mono', Menlo, monospace; color: var(--jd-fg); background: var(--jd-code); border-radius: 5px; }
[data-jig-docs] pre { overflow: auto; margin: 0 0 1rem; padding: 1rem 1.25rem; font-size: 0.875rem; line-height: 1.6; color: #e2e8f0; background: #0b0b14; border: 1px solid #1e293b; border-radius: 10px; }
[data-jig-docs] pre code { padding: 0; font-size: inherit; background: none; color: inherit; }
[data-jig-docs] pre { ${Object.entries(CODE_COLOURS).map(([kind, colour]) => `--jig-code-${kind}: ${colour};`).join(' ')} }
${Object.keys(CODE_COLOURS).map(kind => `[data-jig-docs] .jig-code-${kind} { color: var(--jig-code-${kind}); }`).join('\n')}
[data-jig-docs] .jig-code-italic { font-style: italic; }
[data-jig-docs] .jig-code-bold { font-weight: 600; }
[data-jig-docs] .jig-code-underline { text-decoration: underline; }
[data-jig-docs] table { width: 100%; margin: 1.25rem 0; border-collapse: separate; border-spacing: 0; font-size: 0.875rem; line-height: 1.5; border: 1px solid var(--jd-border); border-radius: 10px; overflow: hidden; }
[data-jig-docs] caption { padding: 0 0 0.5rem; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; text-align: left; color: var(--jd-muted); }
[data-jig-docs] th, [data-jig-docs] td { padding: 0.625rem 0.875rem; text-align: left; vertical-align: top; border-bottom: 1px solid var(--jd-border); }
[data-jig-docs] th { font-size: 0.75rem; font-weight: 600; color: var(--jd-muted); background: var(--jd-subtle); }
[data-jig-docs] tbody tr:last-child td { border-bottom: 0; }
[data-jig-docs] td code { font-size: 0.8125rem; }
[data-jig-docs] details { margin-top: 0.75rem; }
[data-jig-docs] summary { cursor: pointer; font-size: 0.875rem; font-weight: 500; color: var(--jd-muted); }
[data-jig-docs] details[open] summary { margin-bottom: 0.5rem; }
[data-jig-docs] .jig-docs__heading { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; align-items: baseline; justify-content: space-between; padding-top: 2.5rem; border-top: 1px solid var(--jd-border); }
[data-jig-docs] .jig-docs__open { font-size: 0.8125rem; font-weight: 500; text-decoration: none; }
[data-jig-docs] .jig-docs__open:hover { text-decoration: underline; }
[data-jig-docs] .jig-docs__open::after { content: ' →' / ''; }
[data-jig-docs] .jig-docs__story, [data-jig-docs] .jig-docs__live { margin: 1.25rem 0; overflow: hidden; background: var(--jd-surface); border: 1px solid var(--jd-border); border-radius: 12px; box-shadow: var(--jd-shadow); }
[data-jig-docs] .jig-docs__bar { padding: 0.5rem 0.875rem; font: 500 0.75rem/1.5 ui-monospace, 'SF Mono', Menlo, monospace; color: var(--jd-muted); background: var(--jd-subtle); border-bottom: 1px solid var(--jd-border); }
[data-jig-docs] .jig-docs__canvas, [data-jig-docs] .jig-docs__live { padding: 2rem 1.5rem; background-image: radial-gradient(circle, var(--jd-dot) 1px, transparent 1.5px); background-size: 16px 16px; }
`

const lastSegment = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** A link that the shell follows: it leaves the canvas iframe. */
const hrefFor = (name: string) => `./#/story/${name.split('/').map(encodeURIComponent).join('/')}`

const controlsOf = (module: StoryModule) =>
  Object.entries(module.story.props?.__controls ?? {}).map(([name, control]: [string, Control]) => ({
    name,
    type: control.type === 'select' ? control.options.join(' | ') : control.type,
    defaultValue: JSON.stringify(control.defaultValue),
    description: control.description ?? '',
  }))

const actionsOf = (module: StoryModule) => {
  const actions = module.story.actions
  const descriptions = actions?.__descriptions ?? {}
  return Object.keys(actions ?? {}).map(name => ({ name, description: descriptions[name] ?? '' }))
}

const asComponent = (value: unknown) => value as ComponentLike
const hasSetup = (module: StoryModule) => module.story.setup !== undefined
const isHtml = (value: unknown): value is string => typeof value === 'string'
const safe = (html: string) => htmlSafe(html)

/** One story, with its decorators. A story with a setup changes the app, so it is a link. */
const StoryPreview: TOC<{ Args: { module: StoryModule } }> = <template>
  {{#if (hasSetup @module)}}
    <p>This story has a setup that changes the app. Open the story to see it.</p>
  {{else}}
    <Wrap @wrappers={{@module.story.decorators}}>
      {{#let (asComponent @module.template) as |Template|}}<Template />{{/let}}
    </Wrap>
  {{/if}}
</template>

/** The stories that `withDocs` saw, by name, for `<Story>`. */
const known = new Map<string, StoryModule>()
const storyNamed = (name: string) => known.get(name)

/**
 * A story in a `*.docs.md` page, with the current values of its controls:
 * `<Story @name="UI/Button" />`.
 */
export const Story: TOC<{ Args: { name: string } }> = <template>
  {{#let (storyNamed @name) as |module|}}
    {{#if module}}
      <div class="jig-docs__story" data-jig-docs-embed={{@name}}>
        <div class="jig-docs__bar">{{@name}}</div>
        <div class="jig-docs__canvas"><StoryPreview @module={{module}} /></div>
      </div>
    {{else}}
      <p role="alert">There is no story with the name "{{@name}}".</p>
    {{/if}}
  {{/let}}
</template>

// The parts of a docs page. Each template starts and ends with no white space, so that a part
// adds no text node to the page.

/** The prose of the page: a template component, or HTML. */
const DocsProse: TOC<{ Args: { prose: unknown } }> = <template>{{#if @prose}}
    <div data-jig-docs-prose>
      {{#if (isHtml @prose)}}
        {{safe @prose}}
      {{else}}
        {{#let (asComponent @prose) as |Prose|}}<Prose />{{/let}}
      {{/if}}
    </div>
  {{/if}}</template>

/** The controls of a story, one row for each. */
const ControlsTable: TOC<{ Args: { module: StoryModule } }> = <template>{{#let (controlsOf @module) as |controls|}}
    {{#if controls.length}}
      <table data-jig-docs-controls>
        <caption>Controls</caption>
        <thead>
          <tr><th scope="col">Control</th><th scope="col">Type</th><th scope="col">Default</th><th scope="col">Description</th></tr>
        </thead>
        <tbody>
          {{#each controls as |control|}}
            <tr>
              <td><code>{{control.name}}</code></td>
              <td><code>{{control.type}}</code></td>
              <td><code>{{control.defaultValue}}</code></td>
              <td>{{control.description}}</td>
            </tr>
          {{/each}}
        </tbody>
      </table>
    {{/if}}
  {{/let}}</template>

/** The actions of a story, one row for each. */
const ActionsTable: TOC<{ Args: { module: StoryModule } }> = <template>{{#let (actionsOf @module) as |actions|}}
    {{#if actions.length}}
      <table data-jig-docs-actions>
        <caption>Actions</caption>
        <thead>
          <tr><th scope="col">Action</th><th scope="col">Description</th></tr>
        </thead>
        <tbody>
          {{#each actions as |action|}}
            <tr><td><code>{{action.name}}</code></td><td>{{action.description}}</td></tr>
          {{/each}}
        </tbody>
      </table>
    {{/if}}
  {{/let}}</template>

/** One story of the page: its prose, its preview, its controls and actions, and its source. */
const DocsStory: TOC<{ Args: DocsEntry }> = <template><section data-jig-docs-story={{@name}} data-jig-docs-actions-listed>
    <h2 class="jig-docs__heading">
      {{lastSegment @name}}
      <a class="jig-docs__open" href={{hrefFor @name}} target="_top">Open the story</a>
    </h2>
    {{#if @module.docs}}
      <div data-jig-docs-story-prose>
        {{#let (asComponent @module.docs) as |Docs|}}<Docs />{{/let}}
      </div>
    {{/if}}
    <div class="jig-docs__story">
      <div class="jig-docs__bar">{{@name}}</div>
      <div class="jig-docs__canvas"><StoryPreview @module={{@module}} /></div>
    </div>
    <ControlsTable @module={{@module}} /><ActionsTable @module={{@module}} />
    {{~#if @module.__jigSource}}
      <details>
        <summary>Source</summary>
        <StorySource @module={{@module}} />
      </details>
    {{/if}}
  </section></template>

const DocsPage: TOC<{ Args: { group: string; prose: unknown; stories: DocsEntry[] } }> =
  <template>
    {{! The canvas has the styles of the app only, and not jig.css: the page brings its own. }}
    {{! eslint-disable-next-line ember/template-no-forbidden-elements }}
    <style>{{DOCS_CSS}}</style>
    <article class="jig-docs" data-jig-docs>
      <h1>{{lastSegment @group}}</h1>
      <DocsProse @prose={{@prose}} />
      {{~#each @stories key="name" as |entry|}}
        {{! data-jig-docs-actions-listed: this page lists the actions, so a story without the table has none. }}
        <DocsStory @name={{entry.name}} @module={{entry.module}} />
      {{/each}}
    </article>
  </template>

function docsTemplate(group: string, prose: unknown, stories: DocsEntry[]) {
  return <template><DocsPage @group={{group}} @prose={{prose}} @stories={{stories}} /></template>
}

/** The page of a folder with stories: its prose, then each story. */
function folderPage(group: string, prose: unknown, modules: StoryModule[], names: string[]): StoryModule {
  const entries = storiesIn(names, group).map(name => ({
    name,
    module: modules.find(module => module?.story?.name === name)!,
  }))
  return {
    story: { name: `${group}/Docs`, parameters: { docs: true, test: { skip: true } } },
    template: docsTemplate(group, prose, entries),
  }
}

/** The page of a docs file for a folder with no stories: a guide page. */
const guidePage = (file: DocsModule): StoryModule => ({
  story: {
    name: file.title,
    parameters: {
      docs: true,
      test: { skip: true },
      ...(file.order === undefined ? {} : { order: file.order }),
    },
  },
  template: docsTemplate(file.title, file.default, []),
})

export interface DocsOptions {
  /** A docs page for every folder with stories. Off, only folders with a `*.docs.md` get one. */
  autodocs?: boolean
}

/**
 * The story modules with a `<folder>/Docs` page added for each folder of stories. A docs
 * page shows the prose of the folder's `*.docs.md` file (with `title: <folder>` in its front
 * matter), then each story with its prose (from a `*.story.md` file), controls and source.
 */
export function withDocs(
  stories: Record<string, unknown>,
  docs: Record<string, unknown> = {},
  { autodocs = true }: DocsOptions = {},
): Record<string, unknown> {
  const modules = Object.values(stories) as StoryModule[]
  const names = modules.map(module => module?.story?.name).filter(Boolean)
  for (const module of modules) if (module?.story?.name) known.set(module.story.name, module)
  const files = Object.values(docs) as DocsModule[]
  const prose = new Map(files.map(m => [m.title, m.default]))
  const withStories = new Set(docsGroups(names))
  const groups = new Set([
    ...(autodocs ? withStories : []),
    ...files.map(m => m.title).filter(title => withStories.has(title)),
  ])

  const pages: Record<string, unknown> = {}
  for (const group of groups) {
    pages[`jig:docs/${group}`] = folderPage(group, prose.get(group), modules, names)
  }
  for (const file of files.filter(m => !withStories.has(m.title))) {
    pages[`jig:docs/${file.title}`] = guidePage(file)
  }
  return { ...stories, ...pages }
}
