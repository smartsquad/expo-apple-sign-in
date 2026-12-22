import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const projects = ['.', 'example']
const npm = process.env.npm_execpath
if (process.argv.includes('--update')) {
  for (const cwd of projects) {
    execFileSync(process.execPath, [npm, 'update', '--ignore-scripts', '--no-fund', '--no-audit'], {
      cwd,
      stdio: 'inherit',
    })
  }
}

for (const cwd of projects) {
  console.log('Checking ' + cwd)
  execFileSync(process.execPath, [npm, 'ls', '--all'], {
    cwd,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const cli = resolve(cwd, 'node_modules/expo/bin/cli')
  execFileSync(process.execPath, [cli, 'install', '--check'], {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, CI: '1', EXPO_NO_DOTENV: '1' },
  })
}
