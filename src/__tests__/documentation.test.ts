import { parseSync } from '@babel/core'
import { readFileSync, readdirSync } from 'node:fs'

import { AppleAuth, EAppleAuthErrorCode } from '../index'
import { guideSamples } from './mocks/documentation'

const read = (file: string) => readFileSync(file, 'utf8')
const api = 'docs/reference/api.md'
const pkg = JSON.parse(read('package.json'))
const example = JSON.parse(read('example/package.json'))
const pages = [
  'README.md',
  'example/README.md',
  'skills/expo-apple-sign-in/SKILL.md',
  ...readdirSync('docs', { recursive: true, encoding: 'utf8' })
    .filter((name) => !name.startsWith('.') && name.endsWith('.md'))
    .map((name) => 'docs/' + name),
]

function parse(source: string, file: string, jsx = false) {
  return parseSync(source, {
    filename: file,
    babelrc: false,
    configFile: false,
    parserOpts: {
      plugins: [['typescript', { dts: file === api }], ...(jsx ? ['jsx' as const] : [])],
    },
  })!.program.body
}

function exportedNames(path: string) {
  const names = new Set<string>()
  for (const node of parse(read(path), path)) {
    if (node.type !== 'ExportNamedDeclaration') {
      continue
    }
    for (const { exported } of node.specifiers) {
      names.add(exported.type === 'Identifier' ? exported.name : exported.value)
    }
    const value = node.declaration
    if (value?.type === 'VariableDeclaration') {
      for (const { id } of value.declarations) {
        if (id.type === 'Identifier') {
          names.add(id.name)
        }
      }
    } else if (value && 'id' in value && value.id?.type === 'Identifier') {
      names.add(value.id.name)
    }
  }

  return names
}

const entries = new Map<string, Set<string>>()
for (const [path, entry] of Object.entries(pkg.exports)) {
  if (typeof entry === 'string') {
    continue
  }
  const names = exportedNames((entry as { browser: string }).browser)
  if (path === '.') {
    for (const type of exportedNames('src/types.ts')) {
      names.add(type)
    }
  }
  entries.set(pkg.name + path.slice(1), names)
}

it('documents every public name, AppleAuth method and error constant', () => {
  const reference = read(api)
  const errors = read('docs/guides/errors.md')
  const methods = reference.match(/declare const AppleAuth: \{([^}]+)\}/)![1]
  expect(Array.from(methods.matchAll(/^  (\w+)\(/gm), (match) => match[1]).sort()).toEqual(
    Object.keys(AppleAuth).sort()
  )
  const declarations = guideSamples(api)
    .map(({ code }) => code)
    .join('\n')
  const documented = new Set(
    Array.from(
      declarations.matchAll(/^(?:declare )?(?:function|class|type|const|interface) (\w+)/gm),
      (match) => match[1]
    )
  )
  for (const [, alias, target] of reference.matchAll(/^\| `(\w+)` \| `([TI]\w+)` \|$/gm)) {
    expect(documented.has(target)).toBe(true)
    expect(entries.get(pkg.name)).toContain(alias)
    documented.add(alias)
  }
  for (const [path, names] of entries) {
    const row = reference.split('\n').find((line) => line.startsWith('| `' + path + '` |'))
    expect(row).toBeDefined()
    for (const name of names) {
      expect(documented).toContain(name)
      if (path !== pkg.name) {
        expect(row).toContain('`' + name + '`')
      }
    }
  }
  for (const [constant, code] of Object.entries(EAppleAuthErrorCode)) {
    expect(errors).toContain('| `' + constant + '` | `' + code + '` |')
  }
})

it('keeps the requirements table in sync with the Expo example and both lockfiles', () => {
  const requirements = read('docs/getting-started/requirements.md')
  const root = JSON.parse(read('package-lock.json')).packages
  const app = JSON.parse(read('example/package-lock.json')).packages
  for (const [name, version] of Object.entries({
    ...example.dependencies,
    ...example.devDependencies,
  })) {
    if (name in pkg.devDependencies) {
      expect(pkg.devDependencies[name]).toBe(version)
      expect(root['node_modules/' + name].version).toBe(app['node_modules/' + name].version)
    }
  }
  for (const name of [
    'expo',
    'react',
    'react-dom',
    'react-native',
    'react-native-web',
    'expo-modules-core',
  ]) {
    const row = requirements
      .split('\n')
      .find((line) => line.startsWith('|') && line.includes('`' + name + '`'))
    expect(row).toContain('`' + example.dependencies[name] + '`')
  }
})

const guides = pages
  .map((file) => ({ file, samples: guideSamples(file) }))
  .filter(({ samples }) => samples.length)

it.each(guides)('parses code samples and checks package imports in $file', ({ file, samples }) => {
  for (const { language, code } of samples) {
    if (language === 'json') {
      JSON.parse(code)
      continue
    }
    for (const node of parse(code, file, language === 'tsx')) {
      if (node.type !== 'ImportDeclaration') {
        continue
      }
      const path = node.source.value
      if (path !== pkg.name && !path.startsWith(pkg.name + '/')) {
        continue
      }
      const names = entries.get(path)
      expect(names).toBeDefined()
      for (const specifier of node.specifiers) {
        if (specifier.type === 'ImportNamespaceSpecifier') {
          continue
        }
        if (specifier.type === 'ImportDefaultSpecifier') {
          expect(names).toContain('default')
        } else {
          const { imported } = specifier
          expect(names).toContain(imported.type === 'Identifier' ? imported.name : imported.value)
        }
      }
    }
  }
})
