# @jig-ts/mirage

## 0.3.1

### Patch Changes

- Updated dependencies [fa6bfa9]
  - @jig-ts/core@0.3.1

## 0.3.0

### Patch Changes

- 125d57f: The homepage and the docs links are now on https://ember-workbench.dev/.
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

### Patch Changes

- @jig-ts/core@0.2.0

## 0.1.0

### Minor Changes

- b5edc7f: Story setups for data: `msw(...handlers)` answers requests in the page with MSW handlers,
  `mirage(makeServer)` runs a Mirage server for one story, and `storeRecords(...documents)`
  puts records in the WarpDrive store for one story.

### Patch Changes

- ae1ca8c: Harnessed mocks: `harnessedMocks()` from `@jig-ts/harnessed/mock` installs the `mocks` of a
  story (the handlers of `@harnessed-ts/mock`) in the canvas before it renders. `scenarios` adds
  a `mockScenario` control, `play` receives the mock as `mocks`, and a Network panel lists each
  request. `startJig({ mocks })` and `jigStoryTests({ mocks })` give mocks to every story. A
  request that no handler answers goes to the network guard. A story with `mocks` and an
  `msw(...)` or `mirage(...)` setup fails with a clear message.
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
