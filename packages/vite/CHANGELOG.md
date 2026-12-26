# @jig-ts/vite

## 0.3.1

### Patch Changes

- c227198: Fixes for markdown pages and stories, and for the dev server:

  - A mustache, a component tag or inline code in a line of text stays in its paragraph. Inline code has no extra space.
  - An import in an `imports`, `live` or `story` fence can have its names on many lines.
  - A fence keeps each line of its code, also when the code shows a different fence.
  - A fence in a list or a quote is highlighted.
  - A docs page with an empty `order:` has no order.
  - A request for the address `//` does not stop the dev server.
  - The dev server prints the `https` address of the Jig page when it uses HTTPS.

## 0.3.0

### Minor Changes

- a1a4a05: Code has colours. The Source panel, the source of each story on a docs page, and each fence of a
  markdown page show highlighted code in the light and the dark theme. The Vite plugin highlights
  the code with Shiki in Node when it builds a module, so the browser gets HTML and no
  highlighter. A story module gets `__jigSourceHtml` next to `__jigSource`. The plugin gives each
  token the class of its kind, and the new `--jig-code-*` tokens of the shell set the colours.
  Each colour has a contrast of 4.5:1 or more. With an older Vite plugin, the Source panel shows
  the text with no colour, as before.

### Patch Changes

- 125d57f: The homepage and the docs links are now on https://ember-workbench.dev/.

## 0.2.1

### Patch Changes

- 50fb403: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.

## 0.2.0

No changes in this release.

## 0.1.0

### Minor Changes

- 120f6a9: Docs pages: each folder of stories gets a `Docs` entry with every story, its controls and its
  source. A `*.docs.md` file with `title: <folder>` in its front matter adds prose.
- c3d544d: Guide pages: a `*.docs.md` file for a folder with no stories is a page of its own, and
  `order:` in its front matter sets its place. `start` opens a story when the URL names none.
  Docs pages have their own styles.
- 6e3f486: Markdown pages are templates, and stories can be markdown. A `*.docs.md` page can use
  components and Handlebars, `<Story @name="..." />` to show a live story, and fences marked
  `live` that render their template and show their code. A `*.story.md` file is a story: the
  front matter holds the name, controls, actions and parameters, the first `gts` fence is the
  template, and the text around it is the story's docs.
- 3c32f85: The usable core: `*.story.gts` stories with typed controls and actions, a shell with a
  sidebar, an isolated iframe canvas, Controls and Actions panels, deep links, setup functions
  with `mockServices`, a network guard, and a static build.
