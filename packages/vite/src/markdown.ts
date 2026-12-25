import { Marked, type Token, type Tokens } from 'marked'
import { parse as parseYaml } from 'yaml'
import { plain, type Highlight } from './highlight.js'

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
/** A mustache, or the open or close tag of a component (a capital letter or a named block). */
const GLIMMER = /\{\{\{[\s\S]*?\}\}\}|\{\{[\s\S]*?\}\}|<\/?[A-Z:][^>]*>/
const GLIMMER_AT_START = new RegExp(`^(?:${GLIMMER.source})`)
const GLIMMER_LINE = new RegExp(`^ {0,3}(?:(?:${GLIMMER.source})[ \\t]*)+(?:\\n|$)`)
/** The start of a fence. Three backticks with a backtick after them are inline code. */
const FENCE_OPEN = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/
/** The end of a fence: it has no language. */
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/
/** The language of a fence, in a list or a quote too: the first word of its info string. */
const FENCE_LANGUAGE = /^(?:[ \t>]|[-*+][ \t]|\d+[.)][ \t])*(?:`{3,}|~{3,})[ \t]*([^\s`~]+)/gm
/** An import: one line, or an import whose names are on lines of their own. */
const IMPORT_LINE = /^import\s(?:[^'"\n]*\{[^'"}]*\}\s*from\s*['"])?[^\n]*$/gm

interface Front {
  data: Record<string, unknown>
  body: string
}

function frontMatter(markdown: string): Front {
  const match = FRONT_MATTER.exec(markdown)
  if (!match) return { data: {}, body: markdown }
  const data: unknown = parseYaml(match[1]!)
  return {
    data: data && typeof data === 'object' ? (data as Record<string, unknown>) : {},
    body: markdown.slice(match[0].length),
  }
}

/** A line that holds only mustaches and component tags is a block of its own: no `<p>`. */
function isolateGlimmerLines(body: string): string {
  let fence: string | undefined
  return body
    .split('\n')
    .map(line => {
      if (fence) {
        if (FENCE_CLOSE.exec(line)?.[1]?.startsWith(fence)) fence = undefined
        return line
      }
      const open = FENCE_OPEN.exec(line)?.[1]
      if (open) {
        fence = open
        return line
      }
      return GLIMMER_LINE.test(line) ? `\n${line.trim()}\n` : line
    })
    .join('\n')
}

/** The languages of the fences in a markdown file, so that the highlighter can load them. */
export function fenceLanguages(markdown: string): string[] {
  return [...new Set([...markdown.matchAll(FENCE_LANGUAGE)].map(match => match[1]!))]
}

/** The info string of a fence: `gts live` is the language `gts` with the flag `live`. */
function fenceInfo(token: Tokens.Code) {
  const [lang = '', ...flags] = (token.lang ?? '').trim().split(/\s+/)
  return { lang, flags: new Set(flags) }
}

/** The template of a `live` or `story` fence: its import lines go to the top of the module. */
function splitFence(text: string) {
  const imports = text.match(IMPORT_LINE) ?? []
  const rest = text.replace(IMPORT_LINE, '').trim()
  const inner = /^<template>([\s\S]*)<\/template>$/.exec(rest)?.[1]
  return { imports, template: inner ?? rest }
}

/**
 * Markdown to the parts of a gts module. Code is never in the template: each code text is a
 * constant of the module. The template shows inline code as text with `{{__jigCodeN}}`, and
 * the code of a fence as highlighted HTML with `{{{__jigCodeN}}}`.
 */
class Compiler {
  imports: string[] = []
  constants: string[] = []
  private marked: Marked

  constructor(highlight: Highlight) {
    const constant = (value: string) => {
      this.constants.push(`const __jigCode${this.constants.length} = ${JSON.stringify(value)}`)
      return `__jigCode${this.constants.length - 1}`
    }
    const code = (text: string) => `{{${constant(text)}}}`
    const html = (text: string, lang: string) => `{{{${constant(highlight(text, lang))}}}}`
    const glimmer = (level: 'block' | 'inline', rule: RegExp, start: RegExp) => ({
      name: `glimmer-${level}`,
      level,
      start: (src: string) => src.search(start),
      tokenizer: (src: string) => {
        const raw = rule.exec(src)?.[0]
        return raw ? { type: `glimmer-${level}`, raw, text: raw } : undefined
      },
      renderer: (token: Tokens.Generic) => (token['text'] as string).trimEnd(),
    })
    this.marked = new Marked({
      extensions: [
        // A block starts at the start of a line. Any other place would cut a paragraph in two.
        glimmer('block', GLIMMER_LINE, /(?<=\n) {0,3}(?:\{\{|<\/?[A-Z:])/),
        // A backtick stops the text too: code spans come first, and keep their mustaches.
        glimmer('inline', GLIMMER_AT_START, /`|\{\{|<\/?[A-Z:]/),
      ],
      renderer: {
        codespan: ({ text }) => `<code>${code(text)}</code>`,
        code: token => {
          const { lang, flags } = fenceInfo(token)
          if (flags.has('imports')) {
            this.imports.push(...(token.text.match(IMPORT_LINE) ?? []))
            return ''
          }
          const shown = `<pre><code class="language-${lang || 'text'}">${html(token.text, lang)}</code></pre>\n`
          if (!flags.has('live')) return shown
          const { imports, template } = splitFence(token.text)
          this.imports.push(...imports)
          return `<div class="jig-docs__live" data-jig-docs-live>${template}</div>\n${shown}`
        },
      },
    })
  }

  lex(body: string) {
    return this.marked.lexer(isolateGlimmerLines(body))
  }

  html(tokens: ReturnType<Marked['lexer']>) {
    return this.marked.parser(tokens).trim()
  }

  /** The head of the module: imports, then the code constants. */
  head(extra: string[] = []) {
    const lines = [...new Set([...extra, ...this.imports])]
    return [...lines, ...this.constants].join('\n')
  }
}

const storyImport = (html: string) =>
  /<Story[\s/>]/.test(html) ? ["import { Story } from '@jig-ts/ember'"] : []

/** A text of the front matter. Any other value, or none, is ''. */
const textField = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/**
 * A `*.docs.md` page as a gts module: `title`, `order`, and the page as its default export.
 * `highlight` gives the HTML of the code of each fence. Without it, the code is plain text.
 */
export function docsModule(markdown: string, file: string, highlight: Highlight = plain): string {
  const { data, body } = frontMatter(markdown)
  const title = textField(data['title'])
  if (!title)
    throw new Error(`${file} needs a title in its front matter: ---\ntitle: UI/Button\n---`)
  const compiler = new Compiler(highlight)
  const html = compiler.html(compiler.lex(body))
  // An empty `order:` is null, and Number(null) is 0.
  const order = Number(data['order'] ?? NaN)
  return [
    compiler.head(storyImport(html)),
    `export const title = ${JSON.stringify(title)}`,
    ...(Number.isInteger(order) ? [`export const order = ${order}`] : []),
    `export default <template>${html}</template>`,
  ].join('\n')
}

/** Whether a fence can be the template of a story that marks none. */
function isTemplateFence(token: Tokens.Code): boolean {
  const { lang, flags } = fenceInfo(token)
  return (lang === 'gts' || lang === 'hbs') && !flags.has('imports') && !flags.has('live')
}

/** The fence with the template: the one marked `story`, else the first `gts` or `hbs` fence. */
function storyFence(tokens: Token[]): Tokens.Code | undefined {
  const fences = tokens.filter((t): t is Tokens.Code => t.type === 'code')
  return fences.find(t => fenceInfo(t).flags.has('story')) ?? fences.find(isTemplateFence)
}

/** The fields of the `story` object of a module, as code. */
function storyFields(name: string, data: Front['data']): string[] {
  const actions = Array.isArray(data['actions']) ? (data['actions'] as unknown[]).map(String) : []
  const stubs = actions.map(a => `${JSON.stringify(a)}: () => undefined`).join(', ')
  return [
    `name: ${JSON.stringify(name)}`,
    `props: createStoryProps(${JSON.stringify(data['controls'] ?? {})})`,
    ...(actions.length ? [`actions: createStoryActions({${stubs}})`] : []),
    ...(data['parameters'] ? [`parameters: ${JSON.stringify(data['parameters'])}`] : []),
  ]
}

/**
 * A `*.story.md` story as a gts module, the same as a `*.story.gts` file. The front matter has
 * `name`, `controls`, `actions` and `parameters`. The fence marked `story`, else the first
 * `gts` or `hbs` fence, is the template. The prose around it is the story's `docs`. The Source
 * panel shows the file: `__jigSource` as text, and `__jigSourceHtml` with its highlight.
 */
export function storyModule(markdown: string, file: string, highlight: Highlight = plain): string {
  const { data, body } = frontMatter(markdown)
  const name = textField(data['name'])
  if (!name) throw new Error(`${file} needs a name in its front matter: ---\nname: UI/Badge\n---`)
  const compiler = new Compiler(highlight)
  const tokens = compiler.lex(body)
  const fence = storyFence(tokens)
  if (!fence) throw new Error(`${file} needs a \`\`\`gts fence with the story's template.`)
  const { imports, template } = splitFence(fence.text)
  tokens.splice(tokens.indexOf(fence), 1)
  const html = compiler.html(tokens)

  return [
    compiler.head([
      "import { createStoryActions, createStoryProps } from '@jig-ts/ember'",
      ...imports,
      ...storyImport(html),
    ]),
    `export const story = {\n  ${storyFields(name, data).join(',\n  ')},\n}`,
    `export const template = <template>${template}</template>`,
    ...(html ? [`export const docs = <template>${html}</template>`] : []),
    `export const __jigSource = ${JSON.stringify(markdown)}`,
    `export const __jigSourceHtml = ${JSON.stringify(highlight(markdown, 'markdown'))}`,
  ].join('\n')
}
