// Raises the APK version code by one and the patch number with it, so a new
// build always installs over the last one instead of asking for an uninstall.
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../android/version.properties', import.meta.url)
const values = {}
for (const line of readFileSync(file, 'utf8').split('\n')) {
  const match = /^\s*([\w.]+)\s*=\s*(.+?)\s*$/.exec(line)
  if (match) values[match[1]] = match[2]
}

const code = (Number(values.versionCode) || 0) + 1
const parts = String(values.versionName ?? '1.0.0')
  .split('.')
  .map((n) => Number(n) || 0)
const name = `${parts[0] || 1}.${parts[1] || 0}.${(parts[2] || 0) + 1}`

writeFileSync(file, `versionCode=${code}\nversionName=${name}\n`)
console.log(`Tally APK version ${name} (code ${code})`)
