# jig

<img src="docs/logo.svg" width="64" height="64" alt="" align="right" />

A component workshop for Ember apps. Write `*.story.gts` files; Jig shows them in a shell with
a sidebar, an isolated canvas, controls and panels. The same stories run as tests.

```gts
import { createStoryProps } from '@jig-ts/ember'
import Button from 'my-app/components/button'

export const story = {
  name: 'UI/Button',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Save' },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
  }),
}

export const template = <template>
  <Button disabled={{story.props.disabled}}>{{story.props.label}}</Button>
</template>
```

> **Status: 0.x, on npm.** The API can change before 1.0. The plan, and what changed while it was built, is in
> [the plan](https://ember-workbench.dev/jig/docs/prd/2026-12-01-jig-plan/index.html), in the
> [knowledge base](https://ember-workbench.dev/jig/docs/index.html).

```bash
npx @jig-ts/cli init   # in an Ember app on Embroider and Vite
npm run jig            # the dev server, at /jig/
```

| Package                                                                                                         | For                                                                |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [`@jig-ts/ember`](packages/ember)                                                                               | The shell, the canvas, story helpers, docs pages                   |
| [`@jig-ts/vite`](packages/vite)                                                                                 | The Jig page on the dev server, the static build, story sources    |
| [`@jig-ts/core`](packages/core)                                                                                 | Controls, the registry, the Shell and Canvas machines (Switchyard) |
| [`@jig-ts/harnessed`](packages/harnessed)                                                                       | Play functions, harness states, shell harnesses, harnessed mocks   |
| [`@jig-ts/test`](packages/test)                                                                                 | One QUnit test for each story                                      |
| [`@jig-ts/snapshot`](packages/snapshot)                                                                         | `jig-snapshot`, `jig-design-system`: screenshots, a design system  |
| [`@jig-ts/showcase`](packages/showcase)                                                                         | `<jig-showcase>`: a story that plays itself, in any page           |
| [`@jig-ts/msw`](packages/msw), [`@jig-ts/mirage`](packages/mirage), [`@jig-ts/warp-drive`](packages/warp-drive) | Data for one story                                                 |
| [`@jig-ts/cli`](packages/cli)                                                                                   | `jig init`                                                         |
| [`@jig-ts/skills`](packages/skills)                                                                             | The story-authoring skill for coding agents                        |

Site and guide: **https://ember-workbench.dev/jig/**

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
