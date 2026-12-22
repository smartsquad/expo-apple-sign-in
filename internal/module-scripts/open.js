#!/usr/bin/env node
const { spawn, spawnSync } = require('node:child_process')
const { existsSync } = require('node:fs')
const { homedir } = require('node:os')
const { join } = require('node:path')

const target = process.argv[2]
const project = join(process.cwd(), 'example', target)
const mac = process.platform === 'darwin'
const android = target === 'android'

function fail(message) {
  console.error(message)
  process.exit(1)
}

function linuxStudio() {
  const home = homedir()
  const toolbox = join(home, '.local/share/JetBrains/Toolbox/apps/android-studio')
  const flatpak = 'flatpak/app/com.google.AndroidStudio/current/active/files/extra/android-studio'
  const studio = [
    join(home, 'android-studio'),
    '/opt/android-studio',
    '/usr/local/android-studio',
    '/snap/android-studio/current',
    toolbox,
    join(toolbox, 'ch-0'),
    join(home, '.local/share', flatpak),
    join('/var/lib', flatpak),
  ]
    .map((root) => join(root, 'bin/studio.sh'))
    .find(existsSync)
  if (studio) {
    return studio
  }
  for (const command of ['studio.sh', 'android-studio', 'studio']) {
    const result = spawnSync('sh', ['-c', 'command -v ' + command], { encoding: 'utf8' })
    if (result.status === 0 && result.stdout.trim()) {
      return result.stdout.trim()
    }
  }
}

function studioPath() {
  const win = process.platform === 'win32'
  const root =
    process.env.ANDROID_STUDIO ||
    (win && join(process.env.ProgramFiles || 'C:\\Program Files', 'Android', 'Android Studio'))
  const path = root ? join(root, 'bin', win ? 'studio64.exe' : 'studio.sh') : linuxStudio()
  if (!path || !existsSync(path)) {
    fail('Android Studio not found. Set ANDROID_STUDIO or open ' + project + ' manually.')
  }

  return path
}

if (!android && target !== 'ios') {
  fail('Expected android or ios.')
}
if (!mac && (!android || !['win32', 'linux'].includes(process.platform))) {
  fail(android ? 'Unsupported platform: ' + process.platform : 'Xcode requires macOS.')
}

const command = mac ? (android ? 'open' : 'xed') : studioPath()
const args = mac && android ? ['-a', 'Android Studio', project] : [project]
const child = spawn(command, args, { detached: !mac, stdio: mac ? 'inherit' : 'ignore' })
child.once('error', (error) => fail('Could not open ' + project + ': ' + error.message))
if (!mac) {
  child.once('spawn', () => child.unref())
}
