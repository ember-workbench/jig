# @jig-ts/snapshot

## 0.3.1

### Patch Changes

- 06b36fe: Fixes for the screenshots and the design system export:

  - The server gives only files of the build folder. A bad address, such as `//` or `/%`, does not stop it.
  - The server closes when the browser does not start.
  - The export takes a theme whose name has a space, and a story that links to an address with a bare `%`.
  - `components/bundle.css` keeps the tokens and the images that a component class sets for itself.
  - `jig-snapshot` refuses a `--max-diff` that is not a number from 0 to 1.

## 0.3.0

### Patch Changes

- 125d57f: The homepage and the docs links are now on https://ember-workbench.dev/.

## 0.2.1

### Patch Changes

- 50fb403: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.

## 0.2.0

No changes in this release.

## 0.1.0

### Minor Changes

- 714a83c: The docs page lists the actions of each story, with an optional description:
  `createStoryActions(actions, { descriptions: { onClick: '…' } })`. `jig-design-system` writes
  them in an "Actions" table in each component README. The cover of the design system is now a
  composition from the tokens: blocks of unequal size in the identity colours, one pattern that
  the radius chooses, and a name that fits.
- 1e38150: `jig-design-system dist-jig` exports the stories and CSS tokens of a static build as a design
  system for Claude (`project/`: tokens, static previews, READMEs), and writes
  `kitchen-sink.html`, one page with every story.
- d8ab168: `jig-snapshot` takes a screenshot of each story of a static build and compares it with its
  baseline. `<jig-showcase>` embeds a story that plays itself, with a caption and a cursor, in
  any page. The canvas page marks its phase on `<html>` for such tools.
