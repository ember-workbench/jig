---
title: Guide/Tests and screenshots
order: 5
---

## Stories as tests

```ts
// tests/stories-test.ts
import { jigStoryTests } from '@jig-ts/test'
import { harnessed } from '@jig-ts/harnessed'

jigStoryTests({
  stories: import.meta.glob('../app/**/*.story.gts', { eager: true }),
  plugins: [harnessed()],
  block: [/^\/api\//],
})
```

Each story is one QUnit test in the app's own test run. It fails when the story throws, when
a play step fails, or when the story sends a blocked request.

## Screenshots

```bash
pnpm build:jig
npx jig-snapshot dist-jig            # the first run adds the baselines
npx jig-snapshot dist-jig --update   # accept a change
```

A changed story keeps its baseline, and the new image and a diff go to
`__screenshots__/.new/`. Take the baselines on the computer that compares them: fonts differ
between operating systems.

## The `<jig-showcase>` element

`<jig-showcase>` from `@jig-ts/showcase` puts a story that plays itself in any page, as on
the [Jig home page](https://ember-workbench.dev/jig/).
