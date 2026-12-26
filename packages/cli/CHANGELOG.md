# @jig-ts/cli

## 0.3.1

No changes in this release.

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

- 5ed3225: `npx @jig-ts/cli init` adds Jig to an Ember app on Embroider and Vite. `npx jig-skills`
  installs the story-authoring skill for coding agents.

### Patch Changes

- e539e26: `jig init` finds the lockfile of a workspace in a parent folder, keeps a one-line plugins
  list on one line, and names the right package manager in its hints.
- 6e3f486: Markdown pages are templates, and stories can be markdown. A `*.docs.md` page can use
  components and Handlebars, `<Story @name="..." />` to show a live story, and fences marked
  `live` that render their template and show their code. A `*.story.md` file is a story: the
  front matter holds the name, controls, actions and parameters, the first `gts` fence is the
  template, and the text around it is the story's docs.
