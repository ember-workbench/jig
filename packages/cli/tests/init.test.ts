import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { init } from '../src/index'

const BLUEPRINT_VITE = `import { defineConfig } from 'vite';
import { extensions, classicEmberSupport, ember } from '@embroider/vite';
import { babel } from '@rollup/plugin-babel';

export default defineConfig({
  plugins: [
    classicEmberSupport(),
    ember(),
    babel({ babelHelpers: 'runtime', extensions }),
  ],
});
`

function app({ vite = BLUEPRINT_VITE, lock = 'pnpm-lock.yaml' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jig-init-'))
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name: 'my-app',
        scripts: { start: 'vite' },
        devDependencies: { 'ember-source': '~6.8.0', vite: '^7.0.0' },
      },
      null,
      2,
    ),
  )
  writeFileSync(join(dir, 'vite.config.mjs'), vite)
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({ include: ['app', 'tests', 'types'] }, null, 2),
  )
  writeFileSync(join(dir, lock), '')
  mkdirSync(join(dir, 'app'))
  return dir
}

const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8')

describe('jig init', () => {
  it('adds the page, the entry, a first story, the plugin, scripts and dependencies', () => {
    const dir = app()
    const report = init(dir)
    expect(read(dir, 'jig/index.html')).toContain(
      '<script type="module" src="/jig/main.ts"></script>',
    )
    const main = read(dir, 'jig/main.ts')
    expect(main).toContain("import App from 'my-app/app'")
    expect(main).toContain("import config from 'my-app/config/environment'")
    expect(main).toContain("import.meta.glob('../app/**/*.story.{gts,md}', { eager: true })")
    expect(existsSync(join(dir, 'app/stories/welcome.story.gts'))).toBe(true)

    const vite = read(dir, 'vite.config.mjs')
    expect(vite).toContain("import { jig } from '@jig-ts/vite';")
    expect(vite).toMatch(/plugins: \[\s*jig\(\),\s*classicEmberSupport\(\)/)

    const pkg = JSON.parse(read(dir, 'package.json'))
    expect(pkg.devDependencies['@jig-ts/ember']).toMatch(/^\^/)
    expect(pkg.devDependencies['@jig-ts/vite']).toMatch(/^\^/)
    expect(pkg.scripts['jig']).toBe('vite --open /jig/')
    expect(pkg.scripts['build:jig']).toBe('JIG_BUILD=1 vite build')
    expect(JSON.parse(read(dir, 'tsconfig.json')).include).toContain('jig')
    expect(report.install).toBe('pnpm install')
    expect(report.manual).toEqual([])
  })

  it('changes nothing the second time', () => {
    const dir = app()
    init(dir)
    const before = ['vite.config.mjs', 'package.json', 'jig/main.ts', 'tsconfig.json'].map(f =>
      read(dir, f),
    )
    const report = init(dir)
    expect(
      ['vite.config.mjs', 'package.json', 'jig/main.ts', 'tsconfig.json'].map(f => read(dir, f)),
    ).toEqual(before)
    expect(report.written).toEqual([])
  })

  it('says what to do by hand when it cannot find the plugins list', () => {
    const dir = app({ vite: 'export default makeConfig()\n', lock: 'package-lock.json' })
    const report = init(dir)
    expect(read(dir, 'vite.config.mjs')).toBe('export default makeConfig()\n')
    expect(report.manual.join('\n')).toMatch(/jig\(\)/)
    expect(report.install).toBe('npm install')
  })

  it('refuses a folder that is not an Ember app on Vite', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jig-init-'))
    writeFileSync(join(dir, 'package.json'), '{"name":"x"}')
    expect(() => init(dir)).toThrow(/ember-source/)
  })

  it('keeps a one-line plugins list on one line', () => {
    const dir = app({
      vite: "import { defineConfig } from 'vite'\nimport { ember } from '@embroider/vite'\n\nexport default defineConfig({\n  plugins: [ember()],\n})\n",
    })
    init(dir)
    expect(read(dir, 'vite.config.mjs')).toContain('  plugins: [jig(), ember()],')
    expect(read(dir, 'vite.config.mjs')).toContain(
      "import { ember } from '@embroider/vite'\nimport { jig } from '@jig-ts/vite'\n",
    )
  })

  it('finds the lockfile of a workspace in a parent folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'jig-workspace-'))
    writeFileSync(join(root, 'pnpm-lock.yaml'), '')
    const dir = join(root, 'apps', 'web')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'web', devDependencies: { 'ember-source': '~6.8.0' } }),
    )
    writeFileSync(join(dir, 'vite.config.mjs'), BLUEPRINT_VITE)
    expect(init(dir).install).toBe('pnpm install')
  })
  it('refuses a folder with no vite.config', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jig-init-'))
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'x', devDependencies: { 'ember-source': '~6.8.0' } }),
    )
    expect(() => init(dir)).toThrow(
      `${dir} has no vite.config: Jig needs an Ember app on Embroider and Vite.`,
    )
    expect(existsSync(join(dir, 'jig'))).toBe(false)
  })

  it('names the folder when ember-source is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jig-init-'))
    writeFileSync(join(dir, 'package.json'), '{"name":"x"}')
    expect(() => init(dir)).toThrow(
      `${dir} is not an Ember app: ember-source is not in package.json.`,
    )
  })

  it('finds ember-source in dependencies as well as devDependencies', () => {
    const dir = app()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'my-app', dependencies: { 'ember-source': '~6.8.0' } }),
    )
    init(dir)
    expect(JSON.parse(read(dir, 'package.json')).devDependencies['@jig-ts/vite']).toMatch(/^\^/)
  })

  it('adds the import at the top when the Vite config has no import', () => {
    const dir = app({ vite: 'export default { plugins: [ember()] }\n' })
    init(dir)
    expect(read(dir, 'vite.config.mjs')).toBe(
      "\nimport { jig } from '@jig-ts/vite'export default { plugins: [jig(), ember()] }\n",
    )
  })

  it('keeps the semicolon style of a Vite config that uses them', () => {
    const dir = app({
      vite: "import { defineConfig } from 'vite';\n\nexport default defineConfig({ plugins: [] });\n",
    })
    init(dir)
    expect(read(dir, 'vite.config.mjs')).toContain(
      "import { defineConfig } from 'vite';\nimport { jig } from '@jig-ts/vite';\n",
    )
    expect(read(dir, 'vite.config.mjs')).toContain('plugins: [jig(), ]')
  })

  it('does not change a Vite config that has the plugin already', () => {
    const vite = "import { jig } from '@jig-ts/vite'\nexport default { plugins: [jig()] }\n"
    const dir = app({ vite })
    const report = init(dir)
    expect(read(dir, 'vite.config.mjs')).toBe(vite)
    expect(report.written).not.toContain('vite.config.mjs')
  })

  it('uses the first Vite config that exists, in order', () => {
    const dir = app()
    writeFileSync(join(dir, 'vite.config.ts'), BLUEPRINT_VITE)
    const report = init(dir)
    expect(report.written).toContain('vite.config.mjs')
    expect(report.written).not.toContain('vite.config.ts')
    expect(read(dir, 'vite.config.ts')).toBe(BLUEPRINT_VITE)
  })

  it('does not overwrite a file that is there already', () => {
    const dir = app()
    mkdirSync(join(dir, 'jig'))
    writeFileSync(join(dir, 'jig/main.ts'), 'mine\n')
    const report = init(dir)
    expect(read(dir, 'jig/main.ts')).toBe('mine\n')
    expect(report.written).toContain('jig/index.html')
    expect(report.written).not.toContain('jig/main.ts')
  })

  it('lists the written files in order', () => {
    const report = init(app())
    expect(report.written).toEqual([
      'jig/index.html',
      'jig/main.ts',
      'app/stories/welcome.story.gts',
      'vite.config.mjs',
      'package.json',
      'tsconfig.json',
    ])
  })

  it('keeps the dependencies, the scripts and the sort order of package.json', () => {
    const dir = app()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        name: 'my-app',
        scripts: { jig: 'mine' },
        dependencies: { '@jig-ts/ember': '1.0.0' },
        devDependencies: { zeta: '1', 'ember-source': '~6.8.0', alpha: '1' },
      }),
    )
    init(dir)
    const pkg = JSON.parse(read(dir, 'package.json'))
    expect(pkg.scripts).toEqual({ jig: 'mine', 'build:jig': 'JIG_BUILD=1 vite build' })
    expect(Object.keys(pkg.devDependencies)).toEqual([
      '@jig-ts/vite',
      'alpha',
      'ember-source',
      'zeta',
    ])
    expect(pkg.dependencies).toEqual({ '@jig-ts/ember': '1.0.0' })
    expect(read(dir, 'package.json').endsWith('}\n')).toBe(true)
  })

  it('does not write package.json when nothing changes in it', () => {
    const dir = app()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        name: 'my-app',
        scripts: { jig: 'a', 'build:jig': 'b' },
        devDependencies: { '@jig-ts/ember': '1', '@jig-ts/vite': '1', 'ember-source': '1' },
      }),
    )
    const before = read(dir, 'package.json')
    const report = init(dir)
    expect(read(dir, 'package.json')).toBe(before)
    expect(report.written).not.toContain('package.json')
  })

  it('says what to do by hand when tsconfig.json is not JSON', () => {
    const dir = app()
    writeFileSync(join(dir, 'tsconfig.json'), '{ // comment\n "include": [] }')
    const report = init(dir)
    expect(report.manual).toEqual(['Add "jig" to the include list of tsconfig.json.'])
    expect(read(dir, 'tsconfig.json')).toBe('{ // comment\n "include": [] }')
    expect(report.written).not.toContain('tsconfig.json')
  })

  it('leaves tsconfig.json alone when it has jig, has no include or is not there', () => {
    const withJig = app()
    writeFileSync(join(withJig, 'tsconfig.json'), '{"include":["jig"]}')
    expect(init(withJig).written).not.toContain('tsconfig.json')
    expect(read(withJig, 'tsconfig.json')).toBe('{"include":["jig"]}')

    const noInclude = app()
    writeFileSync(join(noInclude, 'tsconfig.json'), '{"files":[]}')
    expect(init(noInclude).written).not.toContain('tsconfig.json')
    expect(read(noInclude, 'tsconfig.json')).toBe('{"files":[]}')

    const none = app()
    rmSync(join(none, 'tsconfig.json'))
    const report = init(none)
    expect(report.written).not.toContain('tsconfig.json')
    expect(report.manual).toEqual([])
  })

  it('uses yarn when a yarn.lock is there', () => {
    expect(init(app({ lock: 'yarn.lock' })).install).toBe('yarn install')
  })

  it('prefers pnpm, then yarn, then npm in one folder', () => {
    const dir = app({ lock: 'package-lock.json' })
    writeFileSync(join(dir, 'yarn.lock'), '')
    expect(init(dir).install).toBe('yarn install')
    writeFileSync(join(dir, 'pnpm-lock.yaml'), '')
    expect(init(dir).install).toBe('pnpm install')
  })
})
