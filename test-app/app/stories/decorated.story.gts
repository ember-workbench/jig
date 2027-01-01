import type { TOC } from '@ember/component/template-only'
import DemoButton from 'test-app/components/demo-button'

const Card: TOC<{ Blocks: { default: [] } }> = <template>
  <div data-testid="card" class="demo-frame">
    {{yield}}
  </div>
</template>

export const story = {
  name: 'Examples/Decorated',
  decorators: [Card],
}

export const template = <template><DemoButton>Inside a decorator</DemoButton></template>
