import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Preprocessor } from 'content-tag'
import { beforeAll, describe, expect, it } from 'vitest'
import { highlighter, type Highlight } from '../src/highlight'
import { docsModule, fenceLanguages, storyModule } from '../src/markdown'

const guide = join(import.meta.dirname, '../../../test-app/app')
const read = (file: string) => readFileSync(join(guide, file), 'utf8')

/** The `<template>` contents of a generated module, as one string. */
const templates = (code: string) =>
  [
    ...code
      .replace(/^(const __jigCode|export const __jigSource).*$/gm, '')
      .matchAll(/<template>([\s\S]*?)<\/template>/g),
  ]
    .map(m => m[1])
    .join('\n')

/** The generated module is valid gts: content-tag turns it into JS. */
const compiles = (code: string) =>
  expect(() => new Preprocessor().process(code, { filename: 'x.gts' })).not.toThrow()

/** The value of the code constant that the template shows with `{{{__jigCodeN}}}`. */
const shownCode = (code: string) => {
  const name = /\{\{\{(__jigCode\d+)\}\}\}/.exec(code)![1]!
  const line = new RegExp(`^const ${name} = (.*)$`, 'm').exec(code)![1]!
  return JSON.parse(line) as string
}

let highlight: Highlight
beforeAll(async () => {
  highlight = await highlighter(['gts', 'css', 'markdown'])
})

describe('a *.docs.md page as a template', () => {
  it('keeps a plain markdown page as it is', () => {
    const code = docsModule(read('stories/ui.docs.md'), 'ui.docs.md')
    expect(code).toContain('export const title = "UI"')
    expect(templates(code)).toContain('The <strong>UI</strong> components')
    compiles(code)
  })

  it('shows code fences and inline code as text, and never compiles them', () => {
    const code = docsModule(read('guide/2-stories.docs.md'), '2-stories.docs.md')
    expect(code).toContain('export const order = 2')
    expect(templates(code)).not.toContain('story.props.step')
    expect(templates(code)).toMatch(
      /<pre><code class="language-gts">\{\{\{__jigCode\d+\}\}\}<\/code><\/pre>/,
    )
    expect(code).toContain('@step={{story.props.step}}')
    const inline = docsModule('---\ntitle: A\n---\n\nUse `{{x}}` and `<Foo>`.\n', 'a.docs.md')
    expect(templates(inline)).not.toContain('{{x}}')
    expect(templates(inline)).not.toContain('<Foo>')
    expect(inline).toContain('"{{x}}"')
    expect(templates(inline)).toMatch(/<code>\{\{__jigCode\d+\}\}<\/code>/)
    compiles(code)
  })

  it('highlights the code of a fence, and shows it as HTML', () => {
    const md = '---\ntitle: A\n---\n\n```gts\n<b>{{x}}</b>\n```\n'
    const code = docsModule(md, 'a.docs.md', highlight)
    expect(shownCode(code)).toBe(highlight('<b>{{x}}</b>', 'gts'))
    expect(shownCode(code)).toContain('<span class="jig-code-')
    expect(templates(code)).not.toContain('{{x}}')
    compiles(code)
  })

  it('shows the code of a fence as escaped text when there is no highlighter', () => {
    const code = docsModule('---\ntitle: A\n---\n\n```\n<b> & </b>\n```\n', 'a.docs.md')
    expect(shownCode(code)).toBe('&lt;b&gt; &amp; &lt;/b&gt;')
  })

  it('finds the languages of the fences', () => {
    const md = '```gts live\nx\n```\n\n~~~css\ny\n~~~\n\n```\nz\n```\n\n  ```sh\nw\n  ```\n'
    expect(fenceLanguages(md)).toEqual(['gts', 'css', 'sh'])
    expect(fenceLanguages('- a\n\n    ```css\n    b\n    ```\n\n> ~~~ts\n> c\n> ~~~\n')).toEqual([
      'css',
      'ts',
    ])
    expect(fenceLanguages('1. ```sh\n   x\n   ```\n- ```js\n  y\n  ```\n')).toEqual(['sh', 'js'])
  })

  it('keeps component tags and Handlebars in the prose', () => {
    const md = [
      '---',
      'title: UI/Button',
      '---',
      '',
      'A button.',
      '',
      '<Story @name="UI/Button" />',
      '',
      '{{#if true}}',
      'Shown **always**.',
      '{{/if}}',
      '',
    ].join('\n')
    const code = docsModule(md, 'button.docs.md')
    expect(code).toContain("import { Story } from '@jig-ts/ember'")
    expect(templates(code)).toContain('<Story @name="UI/Button" />')
    expect(templates(code)).not.toContain('<p><Story')
    expect(templates(code)).toContain('{{#if true}}')
    expect(templates(code)).toContain('<strong>always</strong>')
    compiles(code)
  })

  it('keeps a mustache, a tag or inline code in the text of its paragraph', () => {
    const page = (body: string) => docsModule(`---\ntitle: A\n---\n\n${body}\n`, 'a.docs.md')
    expect(templates(page('Hello {{name}}\nand more'))).toBe('<p>Hello {{name}}\nand more</p>')
    expect(templates(page('Hello <Name />'))).toBe('<p>Hello <Name /></p>')
    const code = page('Use `x` - or ```y``` here.\n{{z}} too.')
    expect(templates(code)).toBe(
      '<p>Use <code>{{__jigCode0}}</code> - or <code>{{__jigCode1}}</code> here.\n{{z}} too.</p>',
    )
    expect(code).toContain('const __jigCode0 = "x"\nconst __jigCode1 = "y"')
    // A line of its own is still a block, in a quote too.
    expect(templates(page('> text\n> <Foo />\n> more'))).toBe(
      '<blockquote>\n<p>text</p>\n<Foo /><p>more</p>\n</blockquote>',
    )
  })

  it('renders a live fence and shows its source under it', () => {
    const md = [
      '---',
      'title: Guide/Live',
      '---',
      '',
      '```gts imports',
      "import DemoButton from 'test-app/components/demo-button'",
      '```',
      '',
      '```gts live',
      "import { on } from '@ember/modifier'",
      '',
      '<template>',
      '  <DemoButton>Hi</DemoButton>',
      '</template>',
      '```',
      '',
    ].join('\n')
    const code = docsModule(md, 'live.docs.md')
    expect(code).toContain("import DemoButton from 'test-app/components/demo-button'")
    expect(code).toContain("import { on } from '@ember/modifier'")
    expect(templates(code)).toContain('<div class="jig-docs__live" data-jig-docs-live>')
    expect(templates(code)).toContain('<DemoButton>Hi</DemoButton>')
    expect(shownCode(code)).toBe(
      "import { on } from '@ember/modifier'\n\n&lt;template&gt;\n  &lt;DemoButton&gt;Hi&lt;/DemoButton&gt;\n&lt;/template&gt;",
    )
    expect(code).not.toContain(
      JSON.stringify("import DemoButton from 'test-app/components/demo-button'"),
    )
    compiles(code)
  })

  it('takes an import over many lines to the top of the module', () => {
    const many = "import {\n  DemoButton,\n  other as DemoBadge,\n} from 'test-app/components/demo'"
    const md = [
      '---\ntitle: A\n---\n',
      `\`\`\`gts imports\n${many}\nimport 'side-effect'\nimport One from 'one'; // why\n\`\`\`\n`,
      `\`\`\`gts live\nimport type {\n  Two,\n} from "two"\n<DemoButton />\n\`\`\`\n`,
    ].join('\n')
    const code = docsModule(md, 'a.docs.md')
    expect(code.split('const __jigCode0')[0]).toBe(
      `${many}\nimport 'side-effect'\nimport One from 'one'; // why\nimport type {\n  Two,\n} from "two"\n`,
    )
    expect(templates(code)).toContain('data-jig-docs-live><DemoButton /></div>')
    compiles(code)
  })

  it('changes no line inside a fence', () => {
    const page = (body: string) => docsModule(`---\ntitle: A\n---\n\n${body}\n`, 'a.docs.md')
    // A line with a language does not close a fence.
    expect(shownCode(page('```md\n```gts\n<Foo />\nx\n```'))).toBe('```gts\n&lt;Foo /&gt;\nx')
    expect(shownCode(page('~~~\n```\n<Foo />\nx\n~~~'))).toBe('```\n&lt;Foo /&gt;\nx')
    expect(shownCode(page('````\n```\n<Foo />\nx\n````'))).toBe('```\n&lt;Foo /&gt;\nx')
    // Inline code with three backticks does not open one.
    expect(templates(page('```a``` b\n\n<Foo />\nmore'))).toContain('<Foo /><p>more</p>')
  })

  it('has an order only when the front matter gives a whole number', () => {
    const order = (line: string) =>
      /^export const order = .*$/m.exec(
        docsModule(`---\ntitle: A\n${line}\n---\n`, 'a.docs.md'),
      )?.[0]
    expect(order('order: 0')).toBe('export const order = 0')
    expect(order('order: "3"')).toBe('export const order = 3')
    expect(order('order: 1.5')).toBeUndefined()
    expect(order('order: last')).toBeUndefined()
    expect(order('')).toBeUndefined()
    expect(order('order:')).toBeUndefined()
  })

  it('names the file when it has no title', () => {
    expect(() => docsModule('# Hi', '/app/x.docs.md')).toThrow(/x\.docs\.md.*title/)
  })
})

describe('a *.story.md story', () => {
  const md = [
    '---',
    'name: UI/Badge',
    'controls:',
    '  label: { type: string, label: Label, defaultValue: New }',
    '  tone: { type: select, label: Tone, defaultValue: info, options: [info, warn] }',
    'actions: [onDismiss]',
    'parameters:',
    '  layout: centered',
    '---',
    '',
    'A **badge** marks a thing.',
    '',
    '```gts',
    "import DemoBadge from 'test-app/components/demo-badge'",
    '',
    '<template>',
    '  <DemoBadge @tone={{story.props.tone}}>{{story.props.label}}</DemoBadge>',
    '</template>',
    '```',
    '',
    'Use it in a list.',
    '',
  ].join('\n')
  const plainMd = md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  it('makes the story, its template, its docs and its source', () => {
    const code = storyModule(md, 'badge.story.md')
    expect(code).toContain("import { createStoryActions, createStoryProps } from '@jig-ts/ember'")
    expect(code).toContain("import DemoBadge from 'test-app/components/demo-badge'")
    expect(code).toContain('name: "UI/Badge"')
    expect(code).toContain('props: createStoryProps({"label":{"type":"string"')
    expect(code).toContain('"options":["info","warn"]')
    expect(code).toContain('actions: createStoryActions({"onDismiss": () => undefined})')
    expect(code).toContain('parameters: {"layout":"centered"}')
    expect(code).toMatch(
      /export const template = <template>\s*<DemoBadge @tone=\{\{story.props.tone\}\}>\{\{story.props.label\}\}<\/DemoBadge>\s*<\/template>/,
    )
    expect(code).toContain(`export const __jigSource = ${JSON.stringify(md)}`)
    expect(code).toContain(`export const __jigSourceHtml = ${JSON.stringify(plainMd)}`)
    const docs = /export const docs = <template>([\s\S]*?)<\/template>/.exec(code)![1]!
    expect(docs).toContain('<strong>badge</strong>')
    expect(docs).toContain('Use it in a list.')
    expect(docs).not.toContain('DemoBadge')
    compiles(code)
  })

  it('highlights its source as markdown', () => {
    const code = storyModule(md, 'badge.story.md', highlight)
    expect(code).toContain(
      `export const __jigSourceHtml = ${JSON.stringify(highlight(md, 'markdown'))}`,
    )
    expect(highlight(md, 'markdown')).toContain('<span class="jig-code-')
    compiles(code)
  })

  it('takes the fence marked story over the first one', () => {
    const marked = md.replace('```gts\n', '```gts\n<i>first</i>\n```\n\n```gts story\n')
    const code = storyModule(marked, 'badge.story.md')
    const template = /^export const template = <template>([\s\S]*?)<\/template>/m.exec(code)![1]!
    expect(template).toContain('<DemoBadge')
    expect(template).not.toContain('first')
  })

  it('leaves out each part that the file does not give', () => {
    const small = '---\nname: A\n---\n```gts\n<b/>\n```\n'
    expect(storyModule(small, 'a.story.md')).toBe(
      [
        "import { createStoryActions, createStoryProps } from '@jig-ts/ember'",
        'export const story = {\n  name: "A",\n  props: createStoryProps({}),\n}',
        'export const template = <template><b/></template>',
        `export const __jigSource = ${JSON.stringify(small)}`,
        `export const __jigSourceHtml = ${JSON.stringify(small.replace('<b/>', '&lt;b/&gt;'))}`,
      ].join('\n'),
    )
  })

  it('keeps the order of the parts, and imports Story for its docs', () => {
    const full = [
      '---\nname: " A "\nactions: [a, 2]\ncontrols: { x: 1 }\nparameters: { y: 2 }\n---',
      '```gts imports\nimport X from "x"\n```',
      '```gts\nimport Z from "z"\n<Z/>\n```',
      '<Story @name="B" />\n',
    ].join('\n\n')
    expect(storyModule(full, 'a.story.md').split('\nexport const __jigSource')[0]).toBe(
      [
        "import { createStoryActions, createStoryProps } from '@jig-ts/ember'",
        'import Z from "z"',
        "import { Story } from '@jig-ts/ember'",
        'import X from "x"',
        'export const story = {\n  name: "A",\n  props: createStoryProps({"x":1}),',
        '  actions: createStoryActions({"a": () => undefined, "2": () => undefined}),',
        '  parameters: {"y":2},\n}',
        'export const template = <template><Z/></template>',
        'export const docs = <template><Story @name="B" /></template>',
      ].join('\n'),
    )
  })

  it('takes the first gts or hbs fence that is not for imports and not live', () => {
    const template = (...fences: string[]) => {
      const body = fences.map(info => `\`\`\`${info}\n<i>${info}</i>\n\`\`\`\n`).join('\n')
      const code = storyModule(`---\nname: A\n---\n${body}`, 'a.story.md')
      return /^export const template = <template><i>(.*)<\/i>/m.exec(code)?.[1]
    }
    expect(template('ts', 'hbs', 'gts')).toBe('hbs')
    expect(template('gts imports', 'gts live', 'gts')).toBe('gts')
    expect(template('gts', 'css story')).toBe('css story')
    expect(() => template('ts', 'gts live')).toThrow(/a\.story\.md/)
  })

  it('takes only a text as the name, and only a list as the actions', () => {
    const fence = '```gts\n<b/>\n```\n'
    expect(() => storyModule(`---\nname: 4\n---\n${fence}`, 'a.story.md')).toThrow(/needs a name/)
    expect(() => storyModule(`---\njust text\n---\n${fence}`, 'a.story.md')).toThrow(/needs a name/)
    const code = storyModule(`---\nname: A\nactions: onClick\n---\n${fence}`, 'a.story.md')
    expect(code).not.toContain('actions: createStoryActions(')
  })

  it('names the file when it has no name or no template', () => {
    expect(() => storyModule('---\ncontrols: {}\n---\n', '/app/x.story.md')).toThrow(
      /x\.story\.md.*name/,
    )
    expect(() => storyModule('---\nname: A\n---\n\nText.\n', '/app/y.story.md')).toThrow(
      /y\.story\.md.*gts/,
    )
  })
})
