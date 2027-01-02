# @jig-ts/harnessed

## 0.3.1

### Patch Changes

- Updated dependencies [fa6bfa9]
- Updated dependencies [48eac55]
  - @jig-ts/core@0.3.1
  - @jig-ts/ember@0.3.1

## 0.3.0

### Patch Changes

- 125d57f: The homepage and the docs links are now on https://ember-workbench.dev/.
- 230664d: Accept Harnessed 0.11 and Switchyard 0.8. An app on these versions now gets one copy of each, with no peer conflict.

  - `@jig-ts/harnessed` accepts `@harnessed-ts/core`, `@harnessed-ts/dom` and the optional peer `@harnessed-ts/mock` at `^0.10.0 || ^0.11.0`.
  - `@jig-ts/core`, `@jig-ts/ember` and `@jig-ts/test` accept `@switchyard-ts/*` at `>=0.5.0 <0.9.0`.

  The ranges keep the old versions, so an app on Harnessed 0.10 or Switchyard 0.5 continues to work. The gate passes with Harnessed 0.11.0 and Switchyard 0.8.0. The maintainer can change the ranges to accept only the new versions.

- 2f447ed: `JigHarness` reads more of the shell: the tabs and their counts, the open panel, the tools, the size of the canvas, the theme and the filter field. New harnesses read the Accessibility, Machines and Source panels (`A11yPanelHarness`, `MachinesPanelHarness`, `SourcePanelHarness`) and a docs page (`DocsPageHarness`, `DocsTableHarness`).
- Updated dependencies [a1a4a05]
- Updated dependencies [125d57f]
- Updated dependencies [230664d]
- Updated dependencies [230664d]
  - @jig-ts/core@0.3.0
  - @jig-ts/ember@0.3.0

## 0.2.1

### Patch Changes

- 50fb403: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [50fb403]
  - @jig-ts/core@0.2.1
  - @jig-ts/ember@0.2.1

## 0.2.0

### Patch Changes

- f954d72: Harnessed mocks answer for the app's own origin only, by default. A request to another host,
  such as a Google Fonts stylesheet, is no longer blocked in a story with mocks. A story can set
  its own `scope` in `mockOptions`.
- Updated dependencies [f954d72]
  - @jig-ts/ember@0.2.0
  - @jig-ts/core@0.2.0

## 0.1.0

### Minor Changes

- ae1ca8c: Harnessed mocks: `harnessedMocks()` from `@jig-ts/harnessed/mock` installs the `mocks` of a
  story (the handlers of `@harnessed-ts/mock`) in the canvas before it renders. `scenarios` adds
  a `mockScenario` control, `play` receives the mock as `mocks`, and a Network panel lists each
  request. `startJig({ mocks })` and `jigStoryTests({ mocks })` give mocks to every story. A
  request that no handler answers goes to the network guard. A story with `mocks` and an
  `msw(...)` or `mirage(...)` setup fails with a clear message.
- f3d7a3f: Play functions with steps, and an Interactions panel. `@jig-ts/harnessed` gives a play
  function the story's harness, with each harness call as a step, and has harnesses for the
  Jig shell: `JigHarness`, `ControlsHarness`, `ActionsLogHarness` and `InteractionsHarness`.
- 2f984b7: Stories as tests: `jigStoryTests` from `@jig-ts/test` makes one QUnit test for each story,
  which fails on a story error, a failed play step or a request with no mock. A harness with
  `static states` adds a "Harness state" control that puts the component in each state.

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
- Updated dependencies [d8ab168]
- Updated dependencies [2f984b7]
- Updated dependencies [531002d]
- Updated dependencies [3c32f85]
  - @jig-ts/core@0.1.0
  - @jig-ts/ember@0.1.0
