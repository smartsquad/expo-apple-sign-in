import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function createFixture(prefix) {
  const root = resolve('agent-tools/release-check')
  mkdirSync(root, { recursive: true })

  return mkdtempSync(join(root, prefix + '-'))
}

export function npm(cwd, ...args) {
  return execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd, encoding: 'utf8' }
  )
}

export function pack(app) {
  const [archive] = JSON.parse(npm(process.cwd(), 'pack', '--json', '--pack-destination', app))

  return archive
}
