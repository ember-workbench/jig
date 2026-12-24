import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  coverPlan,
  mapTokens,
  writeDesignSystem,
  type DesignSystemModel,
  type Token,
  type TokenInput,
  type TokenSource,
} from '../src/index'

const source = (name: string, light: string, extra: Partial<TokenSource> = {}): TokenSource => ({
  name,
  declared: light,
  values: { light },
  ...extra,
})

const stable = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (_key, item: unknown) => (item === undefined ? '#undefined' : item)),
  )

function mapped(input: TokenInput) {
  const result = mapTokens(input)
  return stable({
    ...result,
    tokens: { ...result.tokens, meta: { ...result.tokens.meta, exported: 'T' } },
  })
}

describe('mapTokens, whole output', () => {
  const base: TokenInput = {
    name: 'Acme',
    themes: ['light', 'dark', 'night'],
    variables: [],
    families: {},
    textStyles: [],
  }

  it('maps colours: aliases, themes with no value, bad values and equal values', () => {
    expect(
      mapped({
        ...base,
        variables: [
          source('--a', '#ABC', { values: { light: '#ABC', dark: '#abc', night: 'red' } }),
          source('--b', 'var(--a)', { values: { light: '#ABC', dark: '#000' } }),
          source('--c', 'var(--missing)', {
            values: { light: 'oklch(1 0 0)', dark: 'oklch(0 0 0)' },
          }),
          source('--d', '#fff', { values: { light: '#fff', night: '#000000' }, usage: 'Used.' }),
          source('--e', 'x', { values: { light: 'blue' } }),
          source('--', '#123'),
          source('---', '#123'),
          source('--a!', '#123'),
        ],
      }),
    ).toMatchSnapshot()
  })

  it('maps the other families by the words of the name', () => {
    expect(
      mapped({
        ...base,
        themes: [],
        variables: [
          source('--font-sans', 'Inter, sans-serif'),
          source('--font-bad', 'a;b'),
          source('--font-size', '12px'),
          source('--font-weight-bold', '700'),
          source('--font-height', '1'),
          source('--font-leading', '1'),
          source('--font-tracking', '1'),
          source('--shadow-a', '0 1px 2px #000'),
          source('--shadow-b', ''),
          source('--shadow-c', 'var(--x)', { values: { light: 'var(--x)' }, px: '3px' }),
          source('--shadow-d', 'url(x)'),
          source('--radius-a', '4px'),
          source('--rounded-b', '0.5rem'),
          source('--radius-c', 'calc(1px * 2)', { values: { light: 'calc(1px * 2)' }, px: '2px' }),
          source('--radius-d', 'calc(1px * 2)', { values: { light: 'calc(1px * 2)' } }),
          source('--radius-e', 'big'),
          source('--space-1', '-2'),
          source('--gap-x', '1.5em'),
          source('--pad', '5%'),
          source('--spacing', '1'),
          source('--spacing', '2'),
          source('--zindex', '4'),
          { name: '--novalue', declared: 'x', values: {} },
        ],
        families: { sans: 'Inter', bad: 'a{b}', long: 'x'.repeat(201), mono: 'ui-monospace' },
      }),
    ).toMatchSnapshot()
  })

  it('groups the text styles by family', () => {
    expect(
      mapped({
        ...base,
        variables: [],
        families: { sans: 'Inter', mono: 'Fira', h1: 'Serif', big: 'x' },
        textStyles: [
          { name: 'body', family: 'sans', fontSize: '16px', lineHeight: '24px', fontWeight: '400' },
          { name: 'h1', family: 'h1', fontSize: '32px', lineHeight: 'normal', fontWeight: '0' },
          { name: 'code', family: 'mono', fontSize: '13px', lineHeight: '1.5', fontWeight: '1000' },
          { name: 'small', family: 'sans', fontSize: '12px', lineHeight: '-1', fontWeight: '1001' },
          { name: 'x', family: 'nope', fontSize: '1px', lineHeight: '1px', fontWeight: '400' },
          { name: 'y', family: 'big', fontSize: '1px', lineHeight: '1', fontWeight: 'bold' },
        ],
      }),
    ).toMatchSnapshot()
  })
})

const color = (name: string, value: Token['value'], usage = 'Used.'): Token => ({
  name,
  value,
  usage,
})

function model(over: Partial<DesignSystemModel> = {}): DesignSystemModel {
  return {
    title: 'Acme UI',
    tokens: {
      name: 'Acme',
      version: 1,
      meta: { source: 'jig', exported: 'T' },
      color: { themes: [{ id: 'light', name: 'Light' }], tokens: [] },
      type: { fonts: [], families: {}, groups: [] },
      spacing: { tokens: [] },
      radius: { tokens: [] },
      shadow: { tokens: [] },
    },
    notExported: [],
    css: '',
    pageCss: '',
    fonts: [],
    themes: [{ id: 'light' }],
    storyCount: 1,
    components: [],
    ...over,
  }
}

const withTokens = (
  tokens: Partial<DesignSystemModel['tokens']>,
  over: Partial<DesignSystemModel> = {},
) => {
  const base = model()
  return model({ ...over, tokens: { ...base.tokens, ...tokens } })
}

function written(m: DesignSystemModel): string {
  const dir = mkdtempSync(join(tmpdir(), 'jig-golden-'))
  const files = writeDesignSystem(dir, m, new Date('2026-12-01T00:00:00Z'))
  return files.map(file => `=== ${file}\n${readFileSync(join(dir, file), 'utf8')}`).join('\n')
}

describe('the README of the system', () => {
  it('has no colour, no family and no component, and says all was exported', () => {
    expect(written(model({ storyCount: 2 }))).toMatchSnapshot()
  })

  it('lists colours by theme, other families, type styles, components and what was not exported', () => {
    const m = withTokens(
      {
        color: {
          themes: [
            { id: 'light', name: 'Light' },
            { id: 'dark', name: 'Dark' },
          ],
          tokens: [
            color('a', '#fff'),
            color('b', { light: '#fff', dark: '#000' }),
            color('c', { dark: '#111' }),
          ],
        },
        spacing: { tokens: [color('s|1', '4px')] },
        radius: { tokens: [] },
        shadow: { tokens: [color('sh', '0 0 1px #000')] },
        type: {
          fonts: [],
          families: { sans: 'Inter', mono: 'Fira' },
          groups: [
            {
              name: 'Text',
              family: 'sans',
              styles: [
                { name: 'body', fontSize: '16px', lineHeight: '24px', fontWeight: 400 },
                { name: 'bare', fontSize: '10px' },
              ],
            },
            { name: 'Mono', family: 'mono', styles: [] },
          ],
        },
      },
      {
        notExported: ['One thing.', 'Two things.'],
        components: [
          {
            name: 'Button',
            group: 'UI',
            path: 'UI/Button',
            summary: 'A button.',
            stories: [],
            controls: [],
            actions: [],
          },
          {
            name: 'Card',
            group: 'UI',
            path: 'UI/Card',
            stories: [{ name: 'UI/Card', html: '<i></i>', height: 5 }],
            controls: [],
            actions: [],
          },
        ],
      },
    )
    expect(written(m)).toMatchSnapshot()
  })

  it('has an empty theme list and a theme that a token does not set', () => {
    const m = withTokens({
      color: { themes: [], tokens: [color('a', { dark: '#000' })] },
    })
    expect(written(m)).toMatchSnapshot()
  })
})

describe('coverPlan, whole output', () => {
  const light = (
    tokens: Token[],
    rest: Partial<DesignSystemModel['tokens']> = {},
    over: Partial<DesignSystemModel> = {},
  ) =>
    withTokens(
      {
        color: {
          themes: [
            { id: 'light', name: 'Light' },
            { id: 'dark', name: 'Dark' },
          ],
          tokens,
        },
        ...rest,
      },
      over,
    )

  const cases: [string, DesignSystemModel][] = [
    ['no tokens', model()],
    [
      'states only',
      light([
        color('error', '#f00'),
        color('success', '#0f0'),
        color('warning', '#ff0'),
        color('danger', '#e00'),
      ]),
    ],
    [
      'the page colour in one theme',
      light([
        color('background', { light: '#fff', dark: '#000' }),
        color('foreground', { light: '#000', dark: '#fff' }),
        color('card', { light: '#fff', dark: '#222' }),
        color('primary', { light: '#00f', dark: '#33f' }),
        color('primary-foreground', '#fff'),
        color('muted', '#eee'),
        color('border', '#ddd'),
        color('ring', { light: '#a0a', dark: '#a0a' }),
        color('chart-1', '#123'),
        color('chart-2', '#456'),
        color('chart-3', '#789'),
        color('x-alias', '{primary}'),
        color('loop-a', '{loop-b}'),
        color('loop-b', '{loop-a}'),
      ]),
    ],
    [
      'brand, accent, tint and state colours, a deep alias chain',
      light(
        [
          color('brand', '#111'),
          color('accent', '{brand}'),
          color('fg', '#222'),
          color('bg', '#fff'),
          color('subtle', '#333'),
          color('danger', '#e00'),
          color('secondary', '#444'),
          color('info', '#555'),
          color('link', '#666'),
        ],
        {
          spacing: {
            tokens: [
              color('s2', '2px'),
              color('s1', '1px'),
              color('s3', '40rem'),
              color('sx', 'huge'),
            ],
          },
          radius: {
            tokens: [
              color('r1', '16px'),
              color('r2', '-4px'),
              color('r3', '1rem'),
              color('r4', 'x'),
            ],
          },
        },
        { title: 'A very long design system name' },
      ),
    ],
    [
      'a long alias chain and a large radius',
      light(
        [
          ...Array.from({ length: 11 }, (_, i) => color(`link-${i}`, `{link-${i + 1}}`)),
          color('link-11', { light: '#123', dark: '#456' }),
          color('primary', '#00f'),
          color('foreground', '#000'),
          color('secondary', '{link-0}'),
        ],
        { radius: { tokens: [color('r', '40px')] }, spacing: { tokens: [color('s', '8px')] } },
      ),
    ],
    [
      'an alias chain of nine links that ends at the page colour',
      light([
        color('background', '#fff'),
        color('foreground', '#000'),
        color('primary', '#00f'),
        ...Array.from({ length: 8 }, (_, i) => color(`step-${i}`, `{step-${i + 1}}`)),
        color('step-8', '{background}'),
      ]),
    ],
    [
      'small radius and one long word',
      light(
        [color('primary', '#00f'), color('foreground', '#000')],
        { radius: { tokens: [color('r', '2px')] }, spacing: { tokens: [color('s', '100px')] } },
        { title: 'Supercalifragilistic Name' },
      ),
    ],
  ]

  it.each(cases)('plans %s', (_name, m) => {
    expect(stable(coverPlan(m))).toMatchSnapshot()
  })

  it('writes a cover for each case', () => {
    for (const [, m] of cases) {
      const text = written(m)
      expect(
        text.slice(text.indexOf('=== project/components/Cover/preview.html')),
      ).toMatchSnapshot()
    }
  })
})

describe('the preview of a component', () => {
  const component = (heights: number[], html = '<i></i>') => ({
    name: 'Card',
    group: 'A "B"',
    path: 'UI/Card',
    stories: heights.map((height, i) => ({ name: `UI/Card/Story ${i}`, html, height })),
    controls: [],
    actions: [],
  })
  const read = (m: DesignSystemModel, file: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'jig-golden-'))
    writeDesignSystem(dir, m)
    return readFileSync(join(dir, file), 'utf8')
  }
  const marker = (heights: number[]) =>
    read(model({ components: [component(heights)] }), 'project/components/Card/preview.html').split(
      '\n',
    )[0]!

  it('starts with the group, the height within its limits, and a short subtitle', () => {
    expect(marker([10.4])).toBe(
      '<!-- @dsCard group="A &quot;B&quot;" height=66 subtitle="Story 0" -->',
    )
    expect(marker([])).toContain('height=40 subtitle=""')
    expect(marker([5000])).toContain('height=4000 ')
    const long = /subtitle="(.*)"/.exec(marker(Array.from({ length: 30 }, () => 1)))![1]!
    expect(long).toHaveLength(120)
    expect(long.startsWith('Story 0, Story 1, ')).toBe(true)
  })

  it('leaves out a story that has no room, and says so in the README', () => {
    const full = component([1, 1], 'x'.repeat(200 * 1024))
    const m = model({ components: [full] })
    const text = read(m, 'project/components/Card/preview.html')
    expect(text.match(/jig-ds-story/g)).toHaveLength(1)
    expect(text.split('\n')[0]).toContain('height=57 subtitle="Story 0"')
    expect(read(m, 'project/README.md')).toContain(
      '- The story "UI/Card/Story 1": the preview of Card has no room for it.',
    )
    expect(m.notExported).toEqual([])
  })

  it('shows the tagline of the cover in the muted text colour, else in the text colour', () => {
    const tagline = (tokens: Token[]) =>
      /\.cover-tagline .* color: (.*); \}/.exec(
        read(
          withTokens({ color: { themes: [{ id: 'light', name: 'Light' }], tokens } }),
          'project/components/Cover/preview.html',
        ),
      )![1]
    expect(tagline([color('fg', '#000'), color('muted-fg', '#777')])).toBe('var(--muted-fg)')
    expect(tagline([color('fg', '#000')])).toBe('var(--fg)')
    expect(tagline([])).toBe('CanvasText')
  })
})
