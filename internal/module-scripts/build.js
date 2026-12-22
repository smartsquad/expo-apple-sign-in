#!/usr/bin/env node
const { spawnSync } = require('node:child_process')
const { rmSync } = require('node:fs')
const { join } = require('node:path')

const [action, ...options] = process.argv.slice(2)
if (!['build', 'clean', 'prepare'].includes(action)) {
  throw new Error('Expected build, clean or prepare.')
}

for (const target of ['.', 'plugin']) {
  if (action !== 'build') {
    rmSync(join(__dirname, '../..', target, 'build'), { recursive: true, force: true })
  }
  if (action === 'clean') {
    continue
  }

  // npm forwards extra arguments to the last command, the plugin build.
  const args = target === '.' ? [] : ['--build', target, ...options]
  const result = spawnSync('tsc', args, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.error) {
    console.error(`tsc could not start: ${result.error.message}`)
  }
  if (result.error || result.status !== 0) {
    process.exit(result.status || 1)
  }
}
