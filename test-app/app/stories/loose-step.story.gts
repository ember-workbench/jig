import type { PlayContext } from '@jig-ts/ember'
import Counter from 'test-app/components/counter'

export const story = {
  name: 'Examples/Step with no await',
  // Its step goes on after the play function ends: the story after it must not get an error.
  parameters: { snapshot: { skip: true } },
  play: ({ step }: PlayContext) => {
    void step('a slow step', () => new Promise(resolve => setTimeout(resolve, 1000)))
  },
}

export const template = <template><Counter /></template>
