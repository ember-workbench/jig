# @jig-ts/ember

## 0.3.1

### Patch Changes

- 48eac55: Fixes for the canvas and the shell:

  - A story that is replaced while its setup or its play function runs leaves no mock and no step for the new story. A step with no `await` does not fail the new story or the next story test, also when the step itself fails late.
  - Each cleanup of a story runs, also after one that throws.
  - The Accessibility panel shows the result of the last check only. Two checks at the same time do not fail.
  - A `ResizeObserver loop` notice of the browser does not fail the story.
  - A link to a story that is not encoded correctly shows an error in the shell. Before, the page stayed empty.
  - The panels do not follow the pointer after the browser cancels a drag.
  - A story file with no `story` gives the error with its file name.

- Updated dependencies [fa6bfa9]
  - @jig-ts/core@0.3.1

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
- 230664d: Accept Formwright 4. `@jig-ts/ember` accepts `@ember-formwright/ember` at `^2.0.1 || ^4.0.0`. Before, it accepted only `^2.0.1`.

  An app that uses the Joinery skin of Formwright 4 now gets one copy of Formwright. The gate passes with Formwright 4.0.0, with no change to the code. The released Formwright 4 accepts only Switchyard `^0.1.0`, so an app on Switchyard 0.8 gets a second copy of Switchyard until the next release of Formwright.

- 230664d: Accept Harnessed 0.11 and Switchyard 0.8. An app on these versions now gets one copy of each, with no peer conflict.

  - `@jig-ts/harnessed` accepts `@harnessed-ts/core`, `@harnessed-ts/dom` and the optional peer `@harnessed-ts/mock` at `^0.10.0 || ^0.11.0`.
  - `@jig-ts/core`, `@jig-ts/ember` and `@jig-ts/test` accept `@switchyard-ts/*` at `>=0.5.0 <0.9.0`.

  The ranges keep the old versions, so an app on Harnessed 0.10 or Switchyard 0.5 continues to work. The gate passes with Harnessed 0.11.0 and Switchyard 0.8.0. The maintainer can change the ranges to accept only the new versions.

- Updated dependencies [a1a4a05]
- Updated dependencies [125d57f]
- Updated dependencies [230664d]
  - @jig-ts/core@0.3.0

## 0.2.1

### Patch Changes

- 50fb403: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [50fb403]
  - @jig-ts/core@0.2.1

## 0.2.0

### Minor Changes

- f954d72: A new look for the shell. The sidebar tree has icons for folders, components, stories and docs
  pages, a chevron that turns, indent guides and a tinted selected story. The filter field has an
  icon, and the `/` key moves the focus to it. The toolbar shows the story's folders as a muted
  path, the tools as small pills with icons, and the phase as a dot and a label. The stage has a
  dot grid, and a sized canvas has round corners and a shadow. The tabs are quieter and show
  small counts. The Controls panel is a table of names and controls. The Actions, Interactions and
  Network panels are tables. An empty panel shows an icon. The docs page has new type,
  story previews in cards with a label bar, and new tables. New tokens: `--jig-accent-soft`,
  `--jig-border-strong`, `--jig-hover`, `--jig-stage-dot`, `--jig-shadow`, `--jig-motion` and
  `--jig-sidebar-hover`, `--jig-sidebar-selected-bg`, `--jig-sidebar-selected-fg` and
  `--jig-sidebar-guide`. New messages: `controls.name` and `controls.control`.

### Patch Changes

- @jig-ts/core@0.2.0

## 0.1.0

### Minor Changes

- 9785f74: An Accessibility panel that checks the story with axe-core when it is ready and after each
  change, and marks a problem in the canvas. A Source panel that shows the story file.
- 9f40620: A story can accept a known accessibility problem: `parameters.a11y.known` lists the axe rule, a
  selector and the reason. The Accessibility panel shows those targets under "Known exceptions"
  and does not count them; every other rule and element stays checked. `checkA11y` takes the list
  as its second argument and marks each kept problem with `known`.
- 714a83c: The docs page lists the actions of each story, with an optional description:
  `createStoryActions(actions, { descriptions: { onClick: '…' } })`. `jig-design-system` writes
  them in an "Actions" table in each component README. The cover of the design system is now a
  composition from the tokens: blocks of unequal size in the identity colours, one pattern that
  the radius chooses, and a name that fits.
- 120f6a9: Docs pages: each folder of stories gets a `Docs` entry with every story, its controls and its
  source. A `*.docs.md` file with `title: <folder>` in its front matter adds prose.
- c3d544d: Guide pages: a `*.docs.md` file for a folder with no stories is a page of its own, and
  `order:` in its front matter sets its place. `start` opens a story when the URL names none.
  Docs pages have their own styles.
- ae1ca8c: Harnessed mocks: `harnessedMocks()` from `@jig-ts/harnessed/mock` installs the `mocks` of a
  story (the handlers of `@harnessed-ts/mock`) in the canvas before it renders. `scenarios` adds
  a `mockScenario` control, `play` receives the mock as `mocks`, and a Network panel lists each
  request. `startJig({ mocks })` and `jigStoryTests({ mocks })` give mocks to every story. A
  request that no handler answers goes to the network guard. A story with `mocks` and an
  `msw(...)` or `mirage(...)` setup fails with a clear message.
- f3d7a3f: Play functions with steps, and an Interactions panel. `@jig-ts/harnessed` gives a play
  function the story's harness, with each harness call as a step, and has harnesses for the
  Jig shell: `JigHarness`, `ControlsHarness`, `ActionsLogHarness` and `InteractionsHarness`.
- ea7fbf7: A Machines panel: a story names its Switchyard machines in `machines`, and the panel shows
  each one's live statechart and the events that it handles now, and sends them.
- 6e3f486: Markdown pages are templates, and stories can be markdown. A `*.docs.md` page can use
  components and Handlebars, `<Story @name="..." />` to show a live story, and fences marked
  `live` that render their template and show their code. A `*.story.md` file is a story: the
  front matter holds the name, controls, actions and parameters, the first `gts` fence is the
  template, and the text around it is the story's docs.
- 83a3ad6: The shell looks like the Jig landing page: Inter, a dark sidebar with the Jig mark, folder
  names in the style of the page's eyebrows, and 8px corners. New `--jig-sidebar-*` tokens set
  the sidebar colours. Jig gives the page the Jig mark as its favicon when the page has no icon
  (`addFavicon`). The phase badge is green again only when the story is ready. A control's value
  type now comes from its `type`, so an action can write a new value back.
- d8ab168: `jig-snapshot` takes a screenshot of each story of a static build and compares it with its
  baseline. `<jig-showcase>` embeds a story that plays itself, with a caption and a cursor, in
  any page. The canvas page marks its phase on `<html>` for such tools.
- 2f984b7: Stories as tests: `jigStoryTests` from `@jig-ts/test` makes one QUnit test for each story,
  which fails on a story error, a failed play step or a request with no mock. A harness with
  `static states` adds a "Harness state" control that puts the component in each state.
- 531002d: Toolbar tools for the canvas size, the app theme, the background and a grid. The shell has
  light and dark themes through `--jig-*` custom properties, and `messages` translates it.
- 3c32f85: The usable core: `*.story.gts` stories with typed controls and actions, a shell with a
  sidebar, an isolated iframe canvas, Controls and Actions panels, deep links, setup functions
  with `mockServices`, a network guard, and a static build.

### Patch Changes

- Updated dependencies [9785f74]
- Updated dependencies [9f40620]
- Updated dependencies [714a83c]
- Updated dependencies [120f6a9]
- Updated dependencies [c3d544d]
- Updated dependencies [ae1ca8c]
- Updated dependencies [f3d7a3f]
- Updated dependencies [ea7fbf7]
- Updated dependencies [6e3f486]
- Updated dependencies [83a3ad6]
- Updated dependencies [2f984b7]
- Updated dependencies [531002d]
- Updated dependencies [3c32f85]
  - @jig-ts/core@0.1.0
