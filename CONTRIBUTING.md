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

A release starts with a tag. Nothing publishes on merge.

1. A PR that changes a published package has a changeset (`pnpm changeset`).
2. Merge the "chore: version packages" PR.
3. Tag the merge commit with the new version and push the tag.

`release.yml` checks that the tag is on `main` and matches every public package's version,
publishes whatever is not already on npm through `scripts/release-kit/publish.mjs` (OIDC trusted
publishing with provenance; an optional `NPM_TOKEN` secret publishes a package that has no trust setting yet), then creates the GitHub release. If a run
fails, re-run it: it skips what is already published.

`release.yml` and `scripts/release-kit/` come from the Ember Workbench release kit. Do not edit
them. Change `release-kit.json`, then run `node scripts/release-kit/release-kit.mjs`. The test
`scripts/release-kit.test.mjs` fails when they are not current. `scripts/release-kit/README.md`
has the details.

**A new package** cannot publish through OIDC until its name is on npm: npm sets a trusted
publisher only for a name that exists. Before the version PR that adds the package merges, claim
the name from your laptop with `node scripts/release-kit/claim.mjs <name> --yes`. It publishes a
deprecated 0.0.0 stub with 2FA, and sets `ember-workbench/jig` / `release.yml` as the trusted
publisher. The tag release then publishes the first real version through OIDC.
