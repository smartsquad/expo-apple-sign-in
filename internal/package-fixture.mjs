import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'

export function createFixture(prefix, directory = 'release-check') {
  const root = resolve('agent-tools', directory)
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

export function pack(app, ...packages) {
  const [archive] = JSON.parse(
    npm(process.cwd(), 'pack', '--json', '--pack-destination', app, ...packages)
  )

  return archive
}
