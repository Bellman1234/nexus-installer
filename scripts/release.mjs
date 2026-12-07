// Signs release/NEXUS-Installer.exe and writes release/latest.json, which installed copies of NEXUS read to find updates.
// With --publish, it also creates the release on GitHub. Run it through "npm run release", which builds first.
import { execFileSync } from 'node:child_process'
import { createHash, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readRelease, repository } from '../electron/services/updater.ts'

const file = (name) => path.join(import.meta.dirname, '..', name)
const { version } = JSON.parse(readFileSync(file('package.json'), 'utf8'))
const section = readFileSync(file('CHANGELOG.md'), 'utf8').split(/^## /m).find((part) => part.split(/\s/, 1)[0] === version)
const notes = [...(section ?? '').matchAll(/^- (.+)$/gm)].map((match) => match[1].trim())
if (notes.length === 0) throw new Error(`CHANGELOG.md has no list of changes for ${version}`)

const exe = readFileSync(file('release/NEXUS-Installer.exe'))
const manifest = JSON.stringify({
  version,
  notes,
  sha256: createHash('sha256').update(exe).digest('hex'),
  size: exe.length,
})
const key = readFileSync(path.join(os.homedir(), '.nexus', 'update-key.pem'))
const latest = JSON.stringify({ manifest, signature: sign(null, Buffer.from(manifest), key).toString('base64') })
// Fails here, instead of on everyone's PC, when the key does not belong to the one built into NEXUS.
readRelease(latest)
writeFileSync(file('release/latest.json'), latest)
console.log(`Signed ${version}, ${exe.length} bytes`)

if (process.argv.includes('--publish')) {
  execFileSync(
    'gh',
    [
      'release', 'create', `v${version}`, file('release/NEXUS-Installer.exe'), file('release/latest.json'),
      '--repo', repository, '--title', `NEXUS Installer ${version}`, '--notes', notes.map((note) => `- ${note}`).join('\n'),
    ],
    { stdio: 'inherit' },
  )
}
