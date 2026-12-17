import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { main, page, welcome } from './templates.js'

export interface InitReport {
  /** The files that init wrote or changed, from the app root. */
  written: string[]
  /** Steps that init could not do, for the person to do. */
  manual: string[]
  /** The command that installs the new dependencies. */
  install: string
}

const VITE_CONFIGS = ['vite.config.mjs', 'vite.config.js', 'vite.config.mts', 'vite.config.ts']

/** The version of this package: the Jig packages that init adds have the same version. */
function ownVersion(): string {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')
  return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version
}

/** The lockfiles that show the package manager, with the install command of each. */
const LOCKFILES: [file: string, command: string][] = [
  ['pnpm-lock.yaml', 'pnpm install'],
  ['yarn.lock', 'yarn install'],
  ['package-lock.json', 'npm install'],
]

/** The install command of the package manager whose lockfile is here or in a parent folder. */
function installCommand(root: string): string {
  for (let dir = root; ; dir = dirname(dir)) {
    const found = LOCKFILES.find(([file]) => existsSync(join(dir, file)))
    if (found) return found[1]
    if (dirname(dir) === dir) return 'npm install'
  }
}

interface PackageJson {
  name: string
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

/** Writes a file that is not there yet, and records it in the report. */
function writeNew(root: string, report: InitReport, file: string, content: string): void {
  const path = join(root, file)
  if (existsSync(path)) return
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  report.written.push(file)
}

/** Puts `jig()` first in the plugins list of the Vite config, and adds its import. */
function addVitePlugin(root: string, viteConfig: string, report: InitReport): void {
  const vitePath = join(root, viteConfig)
  const vite = readFileSync(vitePath, 'utf8')
  if (vite.includes('@jig-ts/vite')) return
  const semi = /from ['"]vite['"];/.test(vite) ? ';' : ''
  // A list on several lines gets a line of its own; a one-line list stays on one line.
  const withPlugin = vite.replace(/plugins:\s*\[(\s*)/, (match, space: string) =>
    space.includes('\n') ? `${match}jig(),${space}` : `${match}jig(), `,
  )
  if (withPlugin === vite) {
    report.manual.push(`Add jig() from '@jig-ts/vite' first in the plugins of ${viteConfig}.`)
    return
  }
  const lastImport = [...withPlugin.matchAll(/^import .*$/gm)].at(-1)
  const at = lastImport ? lastImport.index + lastImport[0].length : 0
  const line = `import { jig } from '@jig-ts/vite'${semi}`
  writeFileSync(vitePath, `${withPlugin.slice(0, at)}\n${line}${withPlugin.slice(at)}`)
  report.written.push(viteConfig)
}

/** Adds the two Jig packages and the two scripts to package.json, when they are not there. */
function addPackageEntries(
  pkgFile: string,
  pkg: PackageJson,
  deps: Record<string, string>,
  report: InitReport,
): void {
  const version = `^${ownVersion()}`
  const before = JSON.stringify(pkg)
  pkg.devDependencies = { ...pkg.devDependencies }
  for (const name of ['@jig-ts/ember', '@jig-ts/vite']) {
    if (!deps[name]) pkg.devDependencies[name] = version
  }
  pkg.devDependencies = Object.fromEntries(
    Object.entries(pkg.devDependencies).sort(([a], [b]) => a.localeCompare(b)),
  )
  pkg.scripts = { ...pkg.scripts }
  pkg.scripts['jig'] ??= 'vite --open /jig/'
  pkg.scripts['build:jig'] ??= 'JIG_BUILD=1 vite build'
  if (JSON.stringify(pkg) !== before) {
    writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`)
    report.written.push('package.json')
  }
}

/** Adds the jig folder to the include list of tsconfig.json, when there is one. */
function addTsconfigInclude(root: string, report: InitReport): void {
  const tsconfigPath = join(root, 'tsconfig.json')
  if (!existsSync(tsconfigPath)) return
  try {
    const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf8')) as { include?: string[] }
    if (tsconfig.include && !tsconfig.include.includes('jig')) {
      tsconfig.include.push('jig')
      writeFileSync(tsconfigPath, `${JSON.stringify(tsconfig, null, 2)}\n`)
      report.written.push('tsconfig.json')
    }
  } catch {
    report.manual.push('Add "jig" to the include list of tsconfig.json.')
  }
}

/** Reads package.json and the name of the Vite config, and refuses an app that is not fit. */
function readApp(root: string): {
  pkg: PackageJson
  deps: Record<string, string>
  viteConfig: string
} {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as PackageJson
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  if (!deps['ember-source'])
    throw new Error(`${root} is not an Ember app: ember-source is not in package.json.`)
  const viteConfig = VITE_CONFIGS.find(file => existsSync(join(root, file)))
  if (!viteConfig) {
    throw new Error(`${root} has no vite.config: Jig needs an Ember app on Embroider and Vite.`)
  }
  return { pkg, deps, viteConfig }
}

/**
 * Adds Jig to the Ember app in `root`. It changes nothing that is there already, so it is safe
 * to run again.
 */
export function init(root: string): InitReport {
  const report: InitReport = { written: [], manual: [], install: installCommand(root) }
  const { pkg, deps, viteConfig } = readApp(root)

  writeNew(root, report, 'jig/index.html', page)
  writeNew(root, report, 'jig/main.ts', main(pkg.name))
  writeNew(root, report, 'app/stories/welcome.story.gts', welcome)
  addVitePlugin(root, viteConfig, report)
  addPackageEntries(join(root, 'package.json'), pkg, deps, report)
  addTsconfigInclude(root, report)
  return report
}
