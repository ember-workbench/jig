# Contributing

pnpm workspace, Node >= 22.12. Packages import each other's **built** output, so run
`pnpm build` after you change a package and before you test a package that depends on it.

## The gate

Run all of these before you push. CI runs the same.

```bash
pnpm install
pnpm format:check
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm test:ember   # QUnit in headless Chrome, through test-app/
pnpm test:e2e     # the static build of test-app's stories, in Chromium (Playwright)
```

## Layout

- `packages/core` has no Ember: story types, controls, the registry, the channel protocol and
  the shell machine. Its tests run in Vitest.
- `packages/ember` is a v2 addon built with `@embroider/addon-dev`: the shell and the canvas.
- `packages/vite` is the Vite plugin: the `/jig/` page in dev and the static build.
- `test-app/` is an Ember app with stories. It hosts the QUnit suites.

## One page, two modes

An app has one `jig/index.html` page, with its entry `jig/main.ts` outside `app/`. Without a query it starts the **shell**. The shell puts the
same page in an iframe with `?jig-canvas`, and that copy starts the **canvas**: the host
app's modules without its routes, plus the story. The two sides exchange only messages
(`packages/core/src/channel.ts`).

## The website

`docs/site` is the landing page. `pnpm site:build` makes the guide (a Jig static build of
`test-app`'s stories) in `docs/site/guide`. It then runs `scripts/guide-site.mjs`, which writes
each `*.docs.md` file of `test-app/app/guide` as a static page too, at `guide/<page>/`. The static
pages have the shared Workbench header, footer and search. `pages.yml` deploys the site to
https://ember-workbench.dev/jig/. It also writes the skillsaw knowledge base (`docs/prd/` and
`docs/index.html`, see AGENTS.md, "Plans and decisions") as one bundle to `docs/` of the site, at
https://ember-workbench.dev/jig/docs/index.html. An old page address opens the page in its viewer.

The header, the footer and each `workbench-*.css` file come from the Ember Workbench kit in
`scripts/workbench-footer/`. Do not edit them. Change `workbench-footer.json`, then run
`node scripts/workbench-footer/footer.mjs`. `site.css` and `guide.css` have the rules of this site.

The search opens the palette of the Workbench on ember-workbench.dev. In other places `site.js`
opens the Scribe command palette of this site. The bundle is a copy
in `docs/site/vendor/scribe-palette/`. `pages.yml` runs `node scripts/scribe-palette/index.mjs`,
which writes `search-index.json` from the landing page and the static guide pages.
`scripts/scribe-palette/README.md` tells how to update the bundle.

To preview it as Pages serves it:

```bash
pnpm build && pnpm site:build && node scripts/scribe-palette/index.mjs
rm -rf _site && cp -R docs/site _site
npx @skillsaw/cli@0.6 publish tree --assets files --out _site/docs
python3 -m http.server 8767 --directory _site   # http://localhost:8767/
```

## Releasing

The [release kit](https://github.com/ember-workbench/release-kit) manages releases through `.github/workflows/release.yml`.
Each push to `main` starts Changesets and CI in parallel.
Changesets opens a draft version PR when changesets are pending. Updates preserve its draft or ready state.

1. Add a changeset with `pnpm changeset` for each change to a published package.
2. Review the proposed versions and changelogs in the version PR.
3. Select **Ready for review** to run product tests. All draft PRs skip these tests.
4. Merge the version PR after the checks pass.

After CI passes on the merge commit, the release App verifies the version changes and creates the tag.
The tag starts automatic publication. You can ignore the generic Changesets suggestion to publish manually.
The npm job uses trusted publishing with provenance and skips published versions.
The optional `NPM_TOKEN` supports packages without trusted publishing.

For the local tools, install dependencies in an adjacent `release-kit` checkout with `npm ci`.

**A new package** cannot publish through OIDC until its name is on npm: npm sets a trusted
publisher only for a name that exists. Before the version PR that adds the package merges, claim
the name from your laptop with `node ../release-kit/tools/claim.mjs <name> --yes`. It publishes a
deprecated 0.0.0 stub with 2FA, and sets `ember-workbench/jig` / `release.yml` as the trusted
publisher. The tag release then publishes the first real version through OIDC.
