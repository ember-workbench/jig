import type { A11yViolation, KnownA11yIssue } from '@jig-ts/core'

/**
 * Rules about a whole page. A story is one part of a page, so they only add noise: a
 * component is not "outside a landmark" in the app that uses it.
 */
const PAGE_RULES = ['region', 'landmark-one-main', 'page-has-heading-one', 'bypass']

/** The end of the last check. axe runs one check at a time, and refuses a second one. */
let last: Promise<unknown> = Promise.resolve()

/** Runs axe on an element, after the check that is in progress. */
function runAxe(element: HTMLElement) {
  const next = last.then(async () => {
    const { default: axe } = await import('axe-core')
    return axe.run(element, {
      rules: Object.fromEntries(PAGE_RULES.map(id => [id, { enabled: false }])),
      resultTypes: ['violations'],
    })
  })
  last = next.catch(() => {})
  return next
}

/**
 * Checks an element with axe-core. axe loads on the first call, in the canvas only. A target
 * that matches a `known` issue of the same rule comes back apart, with `known` set to the
 * reason, so that the shell does not count it.
 */
export async function checkA11y(
  element: HTMLElement,
  known: KnownA11yIssue[] = [],
): Promise<A11yViolation[]> {
  const results = await runAxe(element)
  return results.violations.flatMap(violation => {
    const base = {
      id: violation.id,
      impact: violation.impact ?? 'minor',
      help: violation.help,
      helpUrl: violation.helpUrl,
    }
    const open: string[] = []
    const kept = new Map<string, string[]>()
    for (const node of violation.nodes) {
      // The last selector of a target is the one in the element's own document.
      const target = String(node.target.at(-1))
      const issue = known.find(k => k.rule === violation.id && matches(element, target, k.selector))
      if (issue) kept.set(issue.reason, [...(kept.get(issue.reason) ?? []), target])
      else open.push(target)
    }
    return [
      ...(open.length ? [{ ...base, targets: open }] : []),
      ...[...kept].map(([reason, targets]) => ({ ...base, targets, known: reason })),
    ]
  })
}

/** Whether the element of `target` matches `selector`. A bad selector matches nothing. */
function matches(root: HTMLElement, target: string, selector: string): boolean {
  try {
    return root.ownerDocument.querySelector(target)?.matches(selector) ?? false
  } catch {
    return false
  }
}

const MARK = 'data-jig-highlight'
const STYLE_ID = 'jig-highlight-style'

/** Marks the elements of `selector` with an outline, and removes the mark before. */
export function highlight(doc: Document, selector: string | null): void {
  for (const element of doc.querySelectorAll(`[${MARK}]`)) element.removeAttribute(MARK)
  if (!selector) return
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style')
    style.id = STYLE_ID
    style.textContent = `[${MARK}] { outline: 3px solid #f59e0b !important; outline-offset: 2px !important; }`
    doc.head.append(style)
  }
  let elements: Element[]
  try {
    elements = [...doc.querySelectorAll(selector)]
  } catch {
    return
  }
  for (const element of elements) element.setAttribute(MARK, '')
  elements[0]?.scrollIntoView({ block: 'nearest' })
}
