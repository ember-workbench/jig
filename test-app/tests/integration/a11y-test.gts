import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { getRootElement, render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { checkA11y, highlight } from '@jig-ts/ember'
import { ParagraphHarness } from 'test-app/harnesses/story-view.harness'

module('Integration | checkA11y', function (hooks) {
  setupRenderingTest(hooks)

  test('it lists the problems in an element, with selectors for their targets', async function (assert) {
    await render(
      <template>
        <div data-testid="root">
          <button type="button" data-testid="nameless"></button>
          <button type="button">Named</button>
        </div>
      </template>,
    )
    const violations = await checkA11y(getRootElement() as HTMLElement)
    const rule = violations.find(v => v.id === 'button-name')
    assert.ok(rule, 'button-name is reported')
    assert.strictEqual(rule?.targets.length, 1)
    // A target is a CSS selector: the test checks that it finds the element.
    assert.strictEqual(document.querySelector(rule!.targets[0]!)?.getAttribute('data-testid'), 'nameless')
    assert.true(rule!.helpUrl.startsWith('https://'))
  })

  test('a known exception is kept apart, with its reason, and the other targets stay problems', async function (assert) {
    await render(
      <template>
        <div data-testid="root">
          <button type="button" class="upstream"></button>
          <button type="button" data-testid="nameless"></button>
        </div>
      </template>,
    )
    const known = [{ rule: 'button-name', selector: '.upstream', reason: 'Upstream draws it so.' }]
    const violations = await checkA11y(getRootElement() as HTMLElement, known)
    const rules = violations.filter(v => v.id === 'button-name')
    const open = rules.find(v => !v.known)
    const kept = rules.find(v => v.known)
    assert.strictEqual(open?.targets.length, 1)
    assert.strictEqual(document.querySelector(open!.targets[0]!)?.getAttribute('data-testid'), 'nameless')
    assert.strictEqual(kept?.known, 'Upstream draws it so.')
    assert.true(document.querySelector(kept!.targets[0]!)?.classList.contains('upstream'))
  })

  test('two checks at the same time both give their result', async function (assert) {
    await render(<template><button type="button"></button></template>)
    const root = getRootElement() as HTMLElement
    const results = await Promise.all([checkA11y(root), checkA11y(root)])
    for (const violations of results) assert.true(violations.some(v => v.id === 'button-name'))
  })

  test('an element with no problems gives an empty list', async function (assert) {
    await render(<template><div data-testid="ok"><button type="button">Save</button></div></template>)
    const violations = await checkA11y(getRootElement() as HTMLElement)
    assert.deepEqual(violations.map(v => v.id), [])
  })

  test('highlight marks the elements of a selector, and null removes the mark', async function (assert) {
    await render(<template><p data-testid="a">A</p><p data-testid="b">B</p></template>)
    const paragraphs = new ParagraphHarness(ember())
    const marks = () => paragraphs.map(paragraph => paragraph.isMarked())
    highlight(document, '[data-testid="a"]')
    await marks().should.eql([true, false])
    highlight(document, '[data-testid="b"]')
    await marks().should.eql([false, true])
    highlight(document, null)
    await marks().should.eql([false, false])
    // A bad selector marks nothing.
    highlight(document, '((not a selector')
    await marks().should.eql([false, false])
  })
})
