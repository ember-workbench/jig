import TrafficLightView from 'test-app/components/traffic-light'
import { TrafficLight } from 'test-app/machines/traffic-light'

// An object holds the machine: a template reads a changed property, and not a changed `let`.
const machines = { light: new TrafficLight() }

export const story = {
  name: 'Examples/Machine',
  // A new machine for each render: the story starts at red.
  setup: () => {
    machines.light = new TrafficLight().start()
  },
  // The Machines panel shows these machines, live, and can send their events.
  machines: () => ({ light: machines.light }),
}

export const template = <template><TrafficLightView @light={{machines.light}} /></template>
