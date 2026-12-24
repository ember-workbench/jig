import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// The format is Claude's "Design System" artifact: a `project/` folder of plain files.

/** One CSS custom property of the page, as the browser gives it. */
export interface TokenSource {
  /** The name with its dashes: `--primary`. */
  name: string
  /** The text in the `:root` rule: `var(--primary)` or `oklch(1 0 0)`. */
  declared: string
  /** The computed value in each theme, by theme id. */
  values: Record<string, string>
  /** The value as a length in px, when the computed value is a `calc()` or a `var()`. */
  px?: string
  /** Where the page uses it. */
  usage?: string
}

export interface TextStyle {
  name: string
  /** The key of its family in `families`. */
  family: string
  fontSize: string
  lineHeight: string
  fontWeight: string
}

export interface TokenInput {
  name: string
  /** Theme ids. The first is the theme of the page as it loads. */
  themes: string[]
  variables: TokenSource[]
  /** Font stacks by name, from the computed styles: `{ sans: 'Inter, sans-serif' }`. */
  families: Record<string, string>
  textStyles: TextStyle[]
}

export interface Token {
  name: string
  value: string | Record<string, string>
  usage: string
}

export interface TokensJson {
  name: string
  version: 1
  meta: { source: 'jig'; exported: string }
  color: { themes: { id: string; name: string }[]; tokens: Token[] }
  type: {
    fonts: never[]
    families: Record<string, string>
    groups: {
      name: string
      family: string
      styles: { name: string; fontSize: string; lineHeight?: string; fontWeight?: number }[]
    }[]
  }
  spacing: { tokens: Token[] }
  radius: { tokens: Token[] }
  shadow: { tokens: Token[] }
}

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const COLOR_FUNCTION = /^(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(([^()]*)\)$/i
const NUMBER = /^[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?(?:%|deg|rad|grad|turn)?$/i
const LENGTH = /^-?(?:\d*\.)?\d+(?:px|rem|em|%)?$/
const NOT_LITERAL = /var\(|calc\(|color-mix\(|url\(/i

/** A colour value that the format takes: hex, or a colour function with plain numbers. */
export function isColor(value: string): boolean {
  if (HEX.test(value)) return true
  const match = COLOR_FUNCTION.exec(value.trim())
  if (!match) return false
  // `color()` names its colour space first.
  const args = match[1]!.trim().replace(/^[a-z][a-z0-9-]*\s+/i, '')
  const parts = args.split(/[\s,/]+/).filter(Boolean)
  return parts.length >= 3 && parts.every(part => part === 'none' || NUMBER.test(part))
}

const colorValue = (value: string) => (HEX.test(value) ? value.toLowerCase() : value)

/** A custom property name as a token name: `--space/4` is `space-4`. */
export function tokenName(property: string): string {
  return property
    .replace(/[^A-Za-z0-9_.-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 64)
}

/** A PascalCase identifier: `Acme UI` is `AcmeUI`, `3 columns` is `C3Columns`. */
export function identifier(text: string): string {
  const name = text
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map(word => word[0]!.toUpperCase() + word.slice(1))
    .join('')
  if (!name) return 'Component'
  return /^\d/.test(name) ? `C${name}` : name
}

/** The component name of a story folder: the identifier of its last segment. */
export function componentName(path: string): string {
  return identifier(path.slice(path.lastIndexOf('/') + 1))
}

const FAMILY_STACK = /^[^;{}<>\\()]{1,200}$/
const ALIAS = /^var\(\s*(--[\w-]+)\s*\)$/
const title = (id: string) => id[0]!.toUpperCase() + id.slice(1)
const used = (source: TokenSource) => source.usage ?? 'Declared on :root.'

/** What the mapping steps share: the theme ids, the names in use and the list of problems. */
interface MapContext {
  first: string
  others: string[]
  notExported: string[]
  unique: (property: string) => string
  lists: LengthFamilies
  families: Record<string, string>
  /** The ids of the themes that change the value of a colour. */
  changed: Set<string>
}

function uniqueNamer(): (property: string) => string {
  const names = new Set<string>()
  return property => {
    const base = tokenName(property) || 'token'
    let name = base
    for (let n = 2; names.has(name); n++) name = `${base}-${n}`
    names.add(name)
    return name
  }
}

/** The token of a colour that is not an alias. Records the themes whose value differs. */
function colorValues(
  property: string,
  source: TokenSource,
  context: MapContext,
): Record<string, string> {
  const { first, others, notExported, changed } = context
  const base = colorValue(source.values[first]!)
  const value: Record<string, string> = { [first]: base }
  for (const theme of others) {
    const other = source.values[theme]
    if (other === undefined) continue
    if (!isColor(other)) {
      notExported.push(`\`${property}\` in the ${theme} theme: \`${other}\` is not a valid colour.`)
    } else if (colorValue(other) !== base) {
      value[theme] = colorValue(other)
      changed.add(theme)
    }
  }
  return value
}

/** The alias of a colour that is `var()` of another colour: `{primary}`. */
function aliasValue(source: TokenSource, tokenNames: Map<string, string>): string | undefined {
  const alias = ALIAS.exec(source.declared)?.[1]
  return alias && tokenNames.has(alias) ? `{${tokenNames.get(alias)}}` : undefined
}

/** A token with a value for the first theme only has that value, and no list of themes. */
function flattenValue(token: Token, first: string): void {
  if (typeof token.value !== 'string' && Object.keys(token.value).length === 1) {
    token.value = token.value[first]!
  }
}

/** The colour tokens, and the ids of the themes that change a value. */
function mapColors(
  colors: Map<string, TokenSource>,
  context: MapContext,
): { color: Token[]; themes: string[] } {
  const { first, others, unique } = context
  const tokenNames = new Map<string, string>()
  for (const property of colors.keys()) tokenNames.set(property, unique(property))

  const { changed } = context
  const color: Token[] = []
  for (const [property, source] of colors) {
    const name = tokenNames.get(property)!
    const value = aliasValue(source, tokenNames) ?? colorValues(property, source, context)
    color.push({ name, value, usage: used(source) })
  }
  for (const token of color) flattenValue(token, first)
  return { color, themes: [first, ...others.filter(theme => changed.has(theme))] }
}

/** The font stacks that the format takes. The others go to `notExported`. */
function mapFamilies(input: TokenInput, { families, notExported }: MapContext): void {
  for (const [key, stack] of Object.entries(input.families)) {
    if (FAMILY_STACK.test(stack)) families[key] = stack
    else notExported.push(`The font family "${key}": \`${stack}\` is not a plain font stack.`)
  }
}

interface LengthFamilies {
  spacing: Token[]
  radius: Token[]
  shadow: Token[]
}

/** The family of a custom property that is not a colour, by the words of its name. */
function familyOf(name: string, lists: LengthFamilies): Token[] | undefined {
  if (/shadow/.test(name)) return lists.shadow
  if (/radius|rounded/.test(name)) return lists.radius
  if (/space|gap|pad|spacing/.test(name)) return lists.spacing
  return undefined
}

/** A font stack in a custom property: `--font-sans`, but not `--font-size`. */
const isFontName = (name: string) =>
  /^font-/.test(name) && !/size|weight|height|leading|tracking/.test(name)

/** The literal value of a custom property: its px value when the text is a `calc()` or a `var()`. */
const literalOf = (source: TokenSource, value: string) =>
  NOT_LITERAL.test(value) ? (source.px ?? value) : value

/** A shadow is any literal text. The other families take a length. */
const isValidLength = (isShadow: boolean, literal: string) =>
  isShadow ? literal !== '' && !NOT_LITERAL.test(literal) : LENGTH.test(literal)

/** Sorts one custom property that is not a colour into a family, or into `notExported`. */
function mapOther(source: TokenSource, context: MapContext): void {
  const { notExported, lists, families } = context
  const property = source.name
  const value = source.values[context.first] ?? ''
  const literal = literalOf(source, value)
  const name = property.replace(/^--/, '')
  if (isFontName(name)) {
    if (FAMILY_STACK.test(value)) families[name.slice(5)] = value
    else notExported.push(`\`${property}\`: \`${value}\` is not a plain font stack.`)
    return
  }
  const family = familyOf(name, lists)
  const valid = isValidLength(family === lists.shadow, literal)
  if (family && valid)
    family.push({ name: context.unique(property), value: literal, usage: used(source) })
  else if (family) notExported.push(`\`${property}\`: \`${value}\` is not a valid value.`)
  else
    notExported.push(
      `\`${property}\`: \`${value}\` is not a valid colour, and has no token family.`,
    )
}

type TextGroup = TokensJson['type']['groups'][number]

/** A text style with the line height and the weight that the format takes. */
function groupStyle(style: TextStyle): TextGroup['styles'][number] {
  const weight = Number(style.fontWeight)
  return {
    name: style.name,
    fontSize: style.fontSize,
    ...(LENGTH.test(style.lineHeight) ? { lineHeight: style.lineHeight } : {}),
    ...(weight >= 1 && weight <= 1000 ? { fontWeight: weight } : {}),
  }
}

/** The text styles, grouped by the family that the format knows. */
function mapGroups(input: TokenInput, families: Record<string, string>): TextGroup[] {
  const groups: TextGroup[] = []
  for (const style of input.textStyles) {
    if (!families[style.family]) continue
    const name = style.family === 'sans' ? 'Text' : title(style.family)
    let group = groups.find(item => item.family === style.family)
    if (!group) groups.push((group = { name, family: style.family, styles: [] }))
    group.styles.push(groupStyle(style))
  }
  return groups
}

function newContext(first: string, others: string[]): MapContext {
  return {
    first,
    others,
    notExported: [],
    unique: uniqueNamer(),
    lists: { spacing: [], radius: [], shadow: [] },
    families: {},
    changed: new Set<string>(),
  }
}

/**
 * Maps the custom properties and computed styles of a page to the token families of the
 * format. What has no valid value or no family goes to `notExported`, with the reason.
 */
export function mapTokens(input: TokenInput): { tokens: TokensJson; notExported: string[] } {
  const [first = 'light', ...others] = input.themes
  const context = newContext(first, others)
  const colors = new Map<string, TokenSource>()
  for (const source of input.variables) {
    if (isColor(source.values[first] ?? '')) colors.set(source.name, source)
  }
  const { color, themes } = mapColors(colors, context)

  mapFamilies(input, context)
  for (const source of input.variables) {
    if (!colors.has(source.name)) mapOther(source, context)
  }
  const { families, lists, notExported } = context
  const groups = mapGroups(input, families)
  return {
    tokens: {
      name: input.name,
      version: 1,
      meta: { source: 'jig', exported: new Date().toISOString() },
      color: { themes: themes.map(id => ({ id, name: title(id) })), tokens: color },
      type: { fonts: [], families, groups },
      spacing: { tokens: lists.spacing },
      radius: { tokens: lists.radius },
      shadow: { tokens: lists.shadow },
    },
    notExported,
  }
}

export interface ComponentStory {
  /** The full story name: `UI/Button/Primary`. */
  name: string
  /** The rendered HTML of the story. */
  html: string
  /** Its height in px. */
  height: number
}

export interface ComponentControl {
  story: string
  name: string
  type: string
  defaultValue: string
  description: string
  /** The values of a `select` control. */
  options?: string[]
}

export interface ComponentAction {
  story: string
  name: string
  description: string
}

export interface ComponentModel {
  name: string
  group: string
  /** The story folder, or the story when it is a leaf: `UI/Button`. */
  path: string
  /** The first sentence of its docs. */
  summary?: string
  stories: ComponentStory[]
  controls: ComponentControl[]
  /** The actions of its stories, from the docs pages. */
  actions: ComponentAction[]
}

export interface DesignSystemModel {
  title: string
  tokens: TokensJson
  notExported: string[]
  /** `components/bundle.css`: the app's CSS without the exported tokens and Jig's own rules. */
  css: string
  /** The app's CSS with the tokens, for the kitchen sink. */
  pageCss: string
  /** Google Fonts stylesheet URLs. */
  fonts: string[]
  /** The themes for the kitchen sink switch. `className` is a class the theme puts on `<html>`. */
  themes: { id: string; className?: string }[]
  storyCount: number
  components: ComponentModel[]
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ')
const caption = (component: ComponentModel, story: string) =>
  story === component.path ? component.name : story.slice(component.path.length + 1)
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
const plural = (n: number, word: string) =>
  `${n} ${n === 1 ? word : word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`}`
const summaryOf = (component: ComponentModel) =>
  component.summary ?? `${component.name}: ${plural(component.stories.length, 'story')}.`
const fontLinks = (fonts: string[]) =>
  fonts.map(href => `<link rel="stylesheet" href="${escape(href)}">`).join('\n')

const MAX_PREVIEW = 256 * 1024

const BACKGROUND = /^(?:[\w.]+-)?(?:background|bg)$/
const INK = /^(?:[\w.]+-)?(?:foreground|fg|ink)$/

/** The token with the shortest name that matches: `fw-fg` before `fw-accent-fg`. */
function shortest(names: string[], pattern: RegExp): string | undefined {
  return names.filter(name => pattern.test(name)).sort((a, b) => a.length - b.length)[0]
}

/**
 * The page colours: the `background` and `foreground` tokens (or `*-bg` and `*-fg`), else the
 * system colours.
 */
function pageColors(tokens: TokensJson): { background: string; foreground: string } {
  const names = tokens.color.tokens.map(token => token.name)
  const background = shortest(names, BACKGROUND)
  const foreground = shortest(names, INK)
  return {
    background: background ? `var(--${background})` : 'Canvas',
    foreground: foreground ? `var(--${foreground})` : 'CanvasText',
  }
}

function previewHead(component: ComponentModel, model: DesignSystemModel): string {
  const { background, foreground } = pageColors(model.tokens)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(component.name)}</title>
${fontLinks(model.fonts)}
<style>
body { margin: 0; padding: 8px 16px; background: ${background}; color: ${foreground}; }
.jig-ds-caption { margin: 16px 0 8px; font: 600 12px/16px system-ui, sans-serif; }
</style>
</head>
<body>
`
}

/** The first line of a preview: the format reads the group, the height and the subtitle. */
function previewMarker(group: string, height: number, subtitle: string): string {
  const px = Math.min(4000, Math.max(40, Math.round(height)))
  return `<!-- @dsCard group="${escape(group)}" height=${px} subtitle="${escape(subtitle)}" -->`
}

function preview(
  component: ComponentModel,
  model: DesignSystemModel,
  notExported: string[],
): string {
  const head = previewHead(component, model)
  const parts: string[] = []
  let size = head.length
  let height = 16
  const shown: string[] = []
  for (const story of component.stories) {
    const part = `<p class="jig-ds-caption">${escape(caption(component, story.name))}</p>
<div class="jig-ds-story">${story.html}</div>
`
    if (size + part.length > MAX_PREVIEW - 1024) {
      notExported.push(
        `The story "${story.name}": the preview of ${component.name} has no room for it.`,
      )
      continue
    }
    size += part.length
    height += story.height + 40
    parts.push(part)
    shown.push(caption(component, story.name))
  }
  const marker = previewMarker(component.group, height, shown.join(', ').slice(0, 120))
  return `${marker}\n${head}${parts.join('')}</body>\n</html>\n`
}

/** The controls table of a component README. */
function controlLines(component: ComponentModel): string[] {
  if (!component.controls.length) return []
  return [
    '',
    '## Controls',
    '',
    '| Story | Control | Type | Default | Options | Description |',
    '|---|---|---|---|---|---|',
    ...component.controls.map(
      control =>
        `| ${cell(caption(component, control.story))} | \`${cell(control.name)}\` | \`${cell(control.type)}\` | \`${cell(control.defaultValue)}\` | ${cell((control.options ?? []).join(', '))} | ${cell(control.description)} |`,
    ),
  ]
}

/** The actions table of a component README. */
function actionLines(component: ComponentModel): string[] {
  if (!component.actions.length) return []
  return [
    '',
    '## Actions',
    '',
    '| Story | Action | Description |',
    '|---|---|---|',
    ...component.actions.map(
      action =>
        `| ${cell(caption(component, action.story))} | \`${cell(action.name)}\` | ${cell(action.description)} |`,
    ),
  ]
}

function componentReadme(component: ComponentModel): string {
  return [
    `# ${component.name}`,
    '',
    summaryOf(component),
    '',
    '## Stories',
    '',
    ...component.stories.map(story => `- ${caption(component, story.name)}`),
    ...controlLines(component),
    ...actionLines(component),
    '',
    `Static rendition of the Jig stories: ${component.stories.map(story => story.name).join(', ')}.`,
    'The preview is the rendered HTML of each story, with the classes of `components/bundle.css`.',
    '',
  ].join('\n')
}

const valueText = (value: Token['value'], theme: string, first: string) =>
  typeof value === 'string' ? value : (value[theme] ?? value[first] ?? '')

/** The colour table of the README: one column for each theme. */
function colorSection(tokens: TokensJson): string[] {
  if (!tokens.color.tokens.length) return []
  const themes = tokens.color.themes
  const first = themes[0]?.id ?? 'light'
  const lines = [
    `### Colour (${themes.map(theme => theme.name).join(', ')})`,
    '',
    `| Token | ${themes.map(theme => theme.name).join(' | ')} | Usage |`,
    `|---|${themes.map(() => '---|').join('')}---|`,
  ]
  for (const token of tokens.color.tokens) {
    const values = themes.map(theme => `\`${valueText(token.value, theme.id, first)}\``)
    lines.push(`| \`${token.name}\` | ${values.join(' | ')} | ${cell(token.usage)} |`)
  }
  lines.push('')
  return lines
}

/** The tables of the spacing, radius and shadow tokens that the system has. */
function lengthSections(tokens: TokensJson): string[] {
  const lines: string[] = []
  for (const family of ['spacing', 'radius', 'shadow'] as const) {
    const list = tokens[family].tokens
    if (!list.length) continue
    lines.push(`### ${title(family)}`, '', '| Token | Value | Usage |', '|---|---|---|')
    for (const token of list)
      lines.push(`| \`${token.name}\` | \`${cell(String(token.value))}\` | ${cell(token.usage)} |`)
    lines.push('')
  }
  return lines
}

/** The font families and the text styles. */
function typeSection(tokens: TokensJson): string[] {
  const lines = ['### Type', '']
  for (const [name, stack] of Object.entries(tokens.type.families))
    lines.push(`- \`${name}\`: ${stack}`)
  for (const group of tokens.type.groups) {
    for (const style of group.styles) {
      const parts = [
        style.fontSize,
        style.lineHeight && `line height ${style.lineHeight}`,
        style.fontWeight && `weight ${style.fontWeight}`,
      ]
      lines.push(`- ${group.name} \`${style.name}\`: ${parts.filter(Boolean).join(', ')}`)
    }
  }
  return lines
}

function readme(model: DesignSystemModel): string {
  const { tokens } = model
  const lines = [
    `# ${model.title}`,
    '',
    `${model.title} is a design system that Jig exported from ${plural(model.storyCount, 'story')}. ` +
      'The tokens come from the CSS custom properties of the app, and each component preview is a static rendition of its Jig stories.',
    '',
    '## Use the tokens',
    '',
    'Use a token by its name. In CSS, the token `primary` is `var(--primary)`. ' +
      'Use the tokens, not literal values, so that each theme applies.',
    '',
    ...colorSection(tokens),
    ...lengthSections(tokens),
    ...typeSection(tokens),
    '',
    '## Components',
    '',
    ...model.components.map(
      component => `- **${component.name}** (${component.group}): ${summaryOf(component)}`,
    ),
    '',
    '## Not exported',
    '',
    ...(model.notExported.length
      ? model.notExported.map(item => `- ${item}`)
      : ['All tokens and stories were exported.']),
    '',
  ]
  return lines.join('\n')
}

const STATE = /destructive|error|danger|warning|success/
const TEXT = /(?:^|-)(?:foreground|fg)$/
const PRIMARY = [/^(?:[\w.]+-)?primary$/, /^(?:[\w.]+-)?brand$/, /^(?:[\w.]+-)?accent$/]
const ACCENT = /(?:^|-)(?:accent|secondary|ring|focus|highlight|info|link|chart-\d+)$/
const TINT = /(?:^|-)(?:muted|tint|subtle|card|surface|border|input)$/

/** A length token in px: `0.625rem` is 10. A value that is not a length is NaN. */
function px(value: Token['value']): number {
  const text = String(value).trim()
  const n = parseFloat(text)
  return /r?em$/.test(text) ? n * 16 : /(?:px|\d)$/.test(text) ? n : NaN
}

/** A rectangle of the cover, in the 960 × 288 layout. */
export interface CoverShape {
  x: number
  y: number
  w: number
  h: number
  rx: number
}

export interface CoverPlan {
  /** The colour blocks, largest first. `token` is a colour token. */
  blocks: (CoverShape & { token: string; role: string })[]
  arrangement: string
  pattern: {
    kind: 'pills' | 'dots'
    token: string
    step: number
    why: string
    units: CoverShape[]
  }
  /** The spacing step that the sides are multiples of, in px. */
  unit: number
  /** The corner radius of the blocks, in px. */
  radius: number
  /** The lines of the name, its size in px, and the width of one character in em. */
  name: { lines: string[]; fontSize: number; em: number }
}

// The slots of "a tall slab with satellites", largest first, for a unit of 8px. The slab
// bleeds off the top edge. The last slot bleeds off the top and the right edges.
const SLOTS = [
  { x: 528, y: -24, w: 192, h: 280 },
  { x: 744, y: 40, w: 144, h: 128 },
  { x: 744, y: 192, w: 88, h: 72 },
  { x: 904, y: -24, w: 96, h: 56 },
]
// The pattern is in this box, below the second block.
const PATTERN_BOX = { x: 848, y: 192, w: 104, h: 80 }
const NAME_WIDTH = 440
// A wide estimate of the width of one bold character, in em, so that the name fits.
const NAME_EM = 0.62

function patternUnits(kind: 'pills' | 'dots', step: number): CoverShape[] {
  const units: CoverShape[] = []
  const { x, y, w, h } = PATTERN_BOX
  if (kind === 'dots') {
    const d = Math.max(2, Math.round(step / 4))
    for (let top = 0; top + d <= h; top += step)
      for (let left = 0; left + d <= w; left += step)
        units.push({ x: x + left, y: y + top, w: d, h: d, rx: d / 2 })
  } else {
    // Rows of pills. Each second row moves one step to the right.
    const ph = Math.round(step / 2)
    const pw = Math.round(step * 1.5)
    for (let row = 0, top = 0; top + ph <= h; row++, top += step)
      for (let left = (row % 2) * step; left + pw <= w; left += step * 2)
        units.push({ x: x + left, y: y + top, w: pw, h: ph, rx: ph / 2 })
  }
  return units
}

/** Puts the words of the name in lines of `max` characters or fewer. */
function wrap(text: string, max: number): string[] {
  const lines: string[] = []
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1)
    if (last !== undefined && last.length + 1 + word.length <= max)
      lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines.length ? lines : [text]
}

/** Follows the aliases of a colour token (`{primary}`) to its value, at most 8 levels deep. */
function colorResolver(
  tokens: Token[],
): (name: string, depth?: number) => Token['value'] | undefined {
  const byName = new Map(tokens.map(token => [token.name, token]))
  const resolve = (name: string, depth = 0): Token['value'] | undefined => {
    const value = byName.get(name)?.value
    const alias = typeof value === 'string' ? /^\{(.+)\}$/.exec(value)?.[1] : undefined
    return alias && depth < 8 ? resolve(alias, depth + 1) : value
  }
  return resolve
}

/** The colour tokens that can be blocks: not the page colour, and not a text colour. */
function usableColors(model: DesignSystemModel): {
  names: string[]
  usable: string[]
  ink: string | undefined
} {
  const tokens = model.tokens.color.tokens
  const resolve = colorResolver(tokens)
  const themes = model.tokens.color.themes.map(theme => theme.id)
  const inTheme = (name: string, theme: string) => {
    const value = resolve(name)
    return typeof value === 'string' ? value : (value?.[theme] ?? value?.[themes[0] ?? ''])
  }
  const names = tokens.map(token => token.name)
  const ink = shortest(names, INK)
  const page = shortest(names, BACKGROUND)
  // The page colour and the text colour of another colour (`primary-foreground`) are not
  // identity colours.
  // A block in the colour of the page, in one of the themes, does not show.
  const onPage = (name: string) =>
    page !== undefined && themes.some(theme => inTheme(name, theme) === inTheme(page, theme))
  const usable = names.filter(
    name => name !== page && !onPage(name) && !(TEXT.test(name) && name !== ink),
  )
  return { names, usable, ink }
}

/** The colours of the blocks, with their roles, largest slot first. */
function pickColors(model: DesignSystemModel): {
  picked: { token: string; role: string }[]
  ink: string | undefined
} {
  const resolve = colorResolver(model.tokens.color.tokens)
  const valueOf = (name: string) => JSON.stringify(resolve(name))
  const { usable, ink } = usableColors(model)
  const plain = usable.filter(name => !STATE.test(name))
  const primary = PRIMARY.map(pattern => shortest(plain, pattern)).find(Boolean)
  const picked: { token: string; role: string }[] = []
  const seen = new Set<string>()
  const add = (token: string | undefined, role: string) => {
    if (!token || picked.length >= SLOTS.length || seen.has(valueOf(token))) return
    seen.add(valueOf(token))
    picked.push({ token, role })
  }
  add(primary, 'primary')
  add(ink, 'ink')
  add(
    plain.find(name => ACCENT.test(name) && !seen.has(valueOf(name))),
    'accent',
  )
  add(
    plain.find(name => TINT.test(name) && !seen.has(valueOf(name))),
    'tint',
  )
  for (const name of plain) add(name, 'other')
  // A state colour is on the cover only when there are too few other colours. Then it is
  // last, in the smallest slot.
  for (const name of usable.filter(name => STATE.test(name)))
    if (picked.length < 3) add(name, 'state')
  return { picked, ink }
}

/** The spacing steps in px, the unit of the grid and the largest corner radius. */
function coverScale(model: DesignSystemModel): { steps: number[]; unit: number; radius: number } {
  const steps = model.tokens.spacing.tokens
    .map(token => px(token.value))
    .filter(n => n >= 2)
    .sort((a, b) => a - b)
  let unit = steps[0] ?? 8
  while (unit > 24) unit /= 2
  const radii = model.tokens.radius.tokens.map(token => px(token.value)).filter(n => n >= 0)
  return { steps, unit, radius: radii.length ? Math.max(...radii) : 0 }
}

/** The blocks of the cover: each colour in its slot, on the grid of `unit`. */
function coverBlocks(
  picked: { token: string; role: string }[],
  { unit, radius }: { unit: number; radius: number },
): CoverPlan['blocks'] {
  const snap = (n: number) => Math.max(unit, Math.round(n / unit) * unit)
  return picked.map(({ token, role }, i) => {
    const slot = SLOTS[i]!
    const w = snap(slot.w)
    const h = snap(slot.h)
    return {
      token,
      role,
      x: Math.ceil(slot.x / unit) * unit,
      y: Math.round(slot.y / unit) * unit,
      w,
      h,
      rx: Math.min(radius, w / 2, h / 2),
    }
  })
}

/** The lines of the name and its size, so that the longest line fits. */
function coverName(text: string): CoverPlan['name'] {
  const lines = wrap(text, Math.floor(NAME_WIDTH / (NAME_EM * 64)))
  const longest = Math.max(...lines.map(line => line.length))
  // shortcut: a word of more than 11 characters stays at 64px and can be wider than 440px.
  // Break the word if a system has such a name.
  const fontSize = Math.min(120, Math.max(64, Math.floor(NAME_WIDTH / (NAME_EM * longest))))
  return { lines, fontSize, em: NAME_EM }
}

/**
 * The cover, from the tokens: the identity colours as blocks of unequal size, one pattern
 * that the radius chooses, and the size of the name. The renderer only draws this plan.
 */
export function coverPlan(model: DesignSystemModel): CoverPlan {
  const { picked, ink } = pickColors(model)
  const { steps, unit, radius } = coverScale(model)
  const blocks = coverBlocks(picked, { unit, radius })

  const kind = radius >= 12 ? 'pills' : 'dots'
  const fits = (step: number) => {
    const count = patternUnits(kind, step).length
    return count >= 12 && count <= 60
  }
  const step = [...steps, 16].find(fits) ?? 16
  return {
    blocks,
    arrangement: 'a tall slab with satellites',
    pattern: {
      kind,
      token: ink ?? blocks[0]?.token ?? '',
      step,
      why: `the largest radius is ${radius}px, so the corners are ${kind === 'pills' ? 'round' : 'small'}`,
      units: patternUnits(kind, step),
    },
    unit,
    radius,
    name: coverName(model.title),
  }
}

const fillClass = (token: string) => `c-${token.replace(/[^A-Za-z0-9_-]/g, '-')}`
const shape = (box: CoverShape, token: string) =>
  `<rect class="${fillClass(token)}" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${box.rx}"/>`

/** The comment of the cover: how the plan came from the tokens. */
function coverDerivation(model: DesignSystemModel, plan: CoverPlan): string {
  const { pattern } = plan
  return [
    'Cover derivation (Jig).',
    `Blocks, largest first: ${plan.blocks.map(block => `${block.token} (${block.role}, ${block.w}x${block.h})`).join(', ')}.`,
    `Arrangement: ${plan.arrangement}, right of x = 480. The slab and the last block bleed off the edges.`,
    `Pattern: ${pattern.kind === 'pills' ? 'rows of pills' : 'a dot grid'}, ${pattern.units.length} units in ${pattern.token}, at a step of ${pattern.step}px, because ${pattern.why}.`,
    `Scales: the sides are multiples of ${plan.unit}px (${model.tokens.spacing.tokens.length ? 'the smallest spacing token' : 'there are no spacing tokens, so 8px'}). The corners are ${plan.radius}px (the largest radius token).`,
    `Name: ${plan.name.fontSize}px, so that its longest line fits in 440px.`,
  ]
    .join('\n')
    .replace(/--/g, '-')
}

/** The CSS of the cover: the colour of each block, and the text. */
function coverCss(model: DesignSystemModel, plan: CoverPlan): string {
  const { background, foreground } = pageColors(model.tokens)
  const names = model.tokens.color.tokens.map(token => token.name)
  const muted = shortest(names, /^(?:[\w.]+-)?muted-(?:foreground|fg)$/)
  const used = [...new Set([...plan.blocks.map(block => block.token), plan.pattern.token])].filter(
    Boolean,
  )
  const classes = used.map(token => `.${fillClass(token)} { fill: var(--${token}); }`).join('\n')
  const { families } = model.tokens.type
  return `body { margin: 0; width: 960px; height: 288px; position: relative; overflow: hidden; background: ${background}; }
svg { position: absolute; left: 0; top: 0; }
${classes}
.cover-pattern { opacity: 0.5; }
.cover-text { font-family: ${families.display ?? families.sans ?? 'system-ui, sans-serif'}; position: absolute; left: 40px; bottom: 32px; max-width: 440px; }
.cover-name { margin: 0; font-size: ${plan.name.fontSize}px; line-height: 1; font-weight: 700; letter-spacing: -0.02em; white-space: nowrap; color: ${foreground}; }
.cover-tagline { margin: 12px 0 0; font-size: 14px; line-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: ${muted ? `var(--${muted})` : foreground}; }`
}

/** The drawing of the cover: the blocks and the pattern. */
const coverArt = ({ blocks, pattern }: CoverPlan) =>
  `<svg width="960" height="288" viewBox="0 0 960 288" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
${blocks.map(block => shape(block, block.token)).join('\n')}
<g class="cover-pattern">
${pattern.units.map(unit => shape(unit, pattern.token)).join('\n')}
</g>
</svg>`

function cover(model: DesignSystemModel): string {
  const plan = coverPlan(model)
  return `<!-- @dsCard height=288 -->
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(model.title)}</title>
${fontLinks(model.fonts)}
<style>
${coverCss(model, plan)}
</style>
</head>
<body>
<!-- ${coverDerivation(model, plan)} -->
${coverArt(plan)}
<div class="cover-text">
<h1 class="cover-name">${plan.name.lines.map(escape).join('<br>')}</h1>
<p class="cover-tagline">${escape(`${plural(model.components.length, 'component')} and ${plural(model.tokens.color.tokens.length, 'colour token')}, exported by Jig.`)}</p>
</div>
</body>
</html>
`
}

const KITCHEN_CSS = `
.jig-ks { display: grid; grid-template-columns: 240px 1fr; gap: 32px; min-height: 100vh; font-family: system-ui, sans-serif; }
.jig-ks-toc { position: sticky; top: 0; align-self: start; height: 100vh; overflow: auto; padding: 24px 16px; box-sizing: border-box; border-right: 1px solid rgb(128 128 128 / 30%); font-size: 14px; }
.jig-ks-toc h1 { margin: 0 0 12px; font-size: 18px; }
.jig-ks-toc h2 { margin: 16px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; }
.jig-ks-toc ul { margin: 0; padding: 0; list-style: none; }
.jig-ks-toc a { display: block; padding: 2px 0; color: inherit; }
.jig-ks-main { padding: 24px 32px 64px 0; min-width: 0; }
.jig-ks-group > h2 { margin: 32px 0 8px; font-size: 24px; }
.jig-ks-component { margin: 24px 0; scroll-margin-top: 16px; }
.jig-ks-component > h3 { margin: 0 0 4px; font-size: 18px; }
.jig-ks-component > p { margin: 0 0 12px; }
.jig-ks-story { contain: layout; transform: translateZ(0); margin: 0 0 16px; border: 1px solid rgb(128 128 128 / 30%); border-radius: 8px; overflow: auto; }
.jig-ks-story > figcaption { padding: 6px 12px; font-size: 12px; font-weight: 600; border-bottom: 1px solid rgb(128 128 128 / 30%); }
@media (max-width: 720px) { .jig-ks { grid-template-columns: 1fr; } .jig-ks-toc { position: static; height: auto; border-right: 0; } .jig-ks-main { padding: 0 16px 48px; } }
`

const sinkToc = (groups: Map<string, ComponentModel[]>) =>
  [...groups]
    .map(
      ([group, components]) =>
        `<h2>${escape(group)}</h2>\n<ul>${components.map(c => `<li><a href="#${slug(c.path)}">${escape(c.name)}</a></li>`).join('')}</ul>`,
    )
    .join('\n')

function sinkSection(component: ComponentModel): string {
  const stories = component.stories
    .map(
      story =>
        `<figure class="jig-ks-story" data-jig-ks-story="${escape(story.name)}"><figcaption>${escape(caption(component, story.name))}</figcaption><div style="padding: 16px;">${story.html}</div></figure>`,
    )
    .join('\n')
  return `<section class="jig-ks-component" id="${slug(component.path)}"><h3>${escape(component.name)}</h3><p>${escape(summaryOf(component))}</p>\n${stories}</section>`
}

const sinkMain = (groups: Map<string, ComponentModel[]>) =>
  [...groups]
    .map(
      ([group, components]) =>
        `<section class="jig-ks-group"><h2>${escape(group)}</h2>\n${components.map(sinkSection).join('\n')}</section>`,
    )
    .join('\n')

const sinkThemeSwitch = (themes: DesignSystemModel['themes']) =>
  themes.length > 1
    ? `<label>Theme <select data-jig-ks-theme>${themes.map(theme => `<option value="${escape(theme.id)}">${escape(title(theme.id))}</option>`).join('')}</select></label>`
    : ''

function sinkScript(themes: DesignSystemModel['themes'], classes: unknown[]): string {
  if (themes.length <= 1) return ''
  return `<script>
const classes = ${JSON.stringify(Object.fromEntries(themes.map(theme => [theme.id, theme.className ?? ''])))};
document.querySelector('[data-jig-ks-theme]').addEventListener('change', event => {
  const theme = event.target.value
  const root = document.documentElement
  root.dataset.theme = theme
  root.style.colorScheme = theme === 'dark' ? 'dark' : 'light'
  for (const name of ${JSON.stringify(classes)}) root.classList.toggle(name, name === classes[theme])
})
</script>`
}

/** The start of the kitchen sink, to the end of `<head>`. */
function sinkHead(model: DesignSystemModel): string {
  const first = model.themes[0]?.id ?? 'light'
  const colors = pageColors(model.tokens)
  return `<!doctype html>
<html lang="en" data-theme="${escape(first)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(model.title)}: kitchen sink</title>
${fontLinks(model.fonts)}
<style>
${model.pageCss}
</style>
<style>${KITCHEN_CSS}
.jig-ks { background: ${colors.background}; color: ${colors.foreground}; }
</style>
</head>`
}

/** One HTML page that shows every exported story, with a table of contents. */
export function kitchenSink(model: DesignSystemModel): string {
  const groups = new Map<string, ComponentModel[]>()
  for (const component of model.components) {
    groups.set(component.group, [...(groups.get(component.group) ?? []), component])
  }
  // The class names are read for each model, also when the page has one theme.
  const classes = model.themes.map(theme => theme.className).filter(Boolean)
  return `${sinkHead(model)}
<body style="margin: 0;">
<div class="jig-ks">
<nav class="jig-ks-toc" aria-label="Components">
<h1>${escape(model.title)}</h1>
${sinkThemeSwitch(model.themes)}
${sinkToc(groups)}
</nav>
<main class="jig-ks-main">
${sinkMain(groups)}
</main>
</div>
${sinkScript(model.themes, classes)}
</body>
</html>
`
}

/** `design-system.json`: the index of the format. */
const indexOf = (model: DesignSystemModel, at: string) => ({
  v: 3,
  layout: 'files',
  createdOnFiles: { v: 1, at },
  title: model.title,
  namespace: identifier(model.title),
  libraries: [],
  sections: {},
  groups: [],
  assetGroups: {},
  blobs: {},
  docs: { readme: 'project/README.md', sections: [] },
  lastChange: { by: 'Claude', at, via: 'Jig', note: `exported from ${model.storyCount} stories` },
})

/**
 * Writes the design system to `<out>/project/` and the kitchen sink to
 * `<out>/kitchen-sink.html`, and returns the paths it wrote. The index is the last file.
 */
export function writeDesignSystem(
  out: string,
  model: DesignSystemModel,
  now = new Date(),
): string[] {
  const at = now.toISOString()
  rmSync(join(out, 'project'), { recursive: true, force: true })
  const written: string[] = []
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(out, path)), { recursive: true })
    writeFileSync(join(out, path), text)
    written.push(path)
  }
  const notExported = [...model.notExported]
  const previews = model.components.map(component => preview(component, model, notExported))
  const full = { ...model, notExported }

  const tokens = { ...model.tokens, name: model.title, meta: { source: 'jig', exported: at } }
  write('project/tokens.json', `${JSON.stringify(tokens, null, 2)}\n`)
  const imports = model.fonts.map(href => `@import url("${href}");\n`).join('')
  write('project/components/bundle.css', `${imports}${model.css}\n`)
  model.components.forEach((component, i) => {
    write(`project/components/${component.name}/README.md`, componentReadme(component))
    write(`project/components/${component.name}/preview.html`, previews[i]!)
  })
  write('project/components/Cover/preview.html', cover(full))
  write('project/README.md', readme(full))
  write('kitchen-sink.html', kitchenSink(full))
  write('project/design-system.json', `${JSON.stringify(indexOf(model, at), null, 2)}\n`)
  return written
}
