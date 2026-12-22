import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createFixture, npm, pack } from './package-fixture.mjs'

const app = createFixture('device-app')
const archive = pack(app)

for (const name of [
  'App.tsx',
  'app.json',
  'babel.config.js',
  'package-lock.json',
  'tsconfig.json',
]) {
  copyFileSync(join('example', name), join(app, name))
}
const pkg = JSON.parse(readFileSync('example/package.json', 'utf8'))
pkg.dependencies[archive.name] = 'file:./' + archive.filename
writeFileSync(join(app, 'package.json'), JSON.stringify(pkg, null, 2))
copyFileSync('internal/fixtures/hermes-entry.js', join(app, 'index.js'))

// A second installed package would autolink a second native module.
const input = execFileSync('git', ['archive', 'v1.2.0', 'src'])
execFileSync('tar', ['-xf', '-'], { cwd: app, input })
renameSync(join(app, 'src'), join(app, 'baseline'))
npm(app, 'install')
console.log('Hermes benchmark app: ' + app)
