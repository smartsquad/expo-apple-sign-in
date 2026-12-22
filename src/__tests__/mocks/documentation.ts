import { transformSync } from '@babel/core'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

export function guideSamples(file: string) {
  const source = readFileSync(file, 'utf8')
  const fences = source.matchAll(/^```(tsx?|json)\b([^\n]*)\n([\s\S]*?)^```/gm)

  return Array.from(fences, ([, language, label, code]) => ({
    language,
    filename: label.match(/\[(.+?)\]/)?.[1],
    code,
  }))
}

/** Run the snippet readers copy, with provider and network calls supplied by the test. */
export function guideExample<T>(
  page: string,
  filename: string,
  imports: Record<string, unknown>,
  globals: Record<string, unknown> = {}
): T {
  const matches = guideSamples('docs/' + page + '.md').filter(
    (sample) => sample.filename === filename
  )
  if (matches.length !== 1) {
    throw new Error('Expected one ' + filename + ' in ' + page + ', found ' + matches.length)
  }
  return runExample<T>(matches[0].code, filename, imports, globals)
}

export function runExample<T>(
  source: string,
  filename: string,
  imports: Record<string, unknown>,
  globals: Record<string, unknown>
): T {
  const code = transformSync(source, {
    filename,
    babelrc: false,
    configFile: false,
    presets: [['babel-preset-expo', { enableBabelRuntime: false }]],
  })!.code!
  const exports = {}
  vm.runInNewContext(
    code,
    {
      Error,
      URL,
      URLSearchParams,
      ...globals,
      exports,
      require(name: string) {
        if (Object.hasOwn(imports, name)) {
          return imports[name]
        }
        if (['node:crypto', 'react', 'react/jsx-runtime', 'react/jsx-dev-runtime'].includes(name)) {
          return require(name)
        }
        throw new Error('Unexpected import of ' + name + ' in ' + filename)
      },
    },
    { filename }
  )

  return exports as T
}
