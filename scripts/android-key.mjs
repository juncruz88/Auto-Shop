// Writes the APK signing key and its password where Gradle can use them, from
// the project secrets. The key stays the same, so a new APK installs over the
// old one and keeps the shop's data; the repository holds no copy of it.
import { writeFileSync } from 'node:fs'

const base64 = (process.env.TALLY_KEYSTORE_BASE64 ?? '').replace(/\s+/g, '')
const storePassword = process.env.TALLY_STORE_PASSWORD
const keyAlias = process.env.TALLY_KEY_ALIAS || 'androiddebugkey'
const keyPassword = process.env.TALLY_KEY_PASSWORD || storePassword

if (!base64 || !storePassword) {
  const missing = [
    base64 ? null : 'TALLY_KEYSTORE_BASE64',
    storePassword ? null : 'TALLY_STORE_PASSWORD',
  ].filter(Boolean)
  console.error(`Tally cannot sign an APK: ${missing.join(' and ')} not set.`)
  console.error('Add the secrets listed under "Android app (APK)" in README.md,')
  console.error('then run `bun run android:apk` again.')
  process.exit(1)
}

const key = Buffer.from(base64, 'base64')
// A key store file starts with 0xFE 0xED (JKS) or 0x30 (PKCS#12).
if (key.length < 1024 || (key[0] !== 0xfe && key[0] !== 0x30)) {
  console.error('TALLY_KEYSTORE_BASE64 does not hold a Java key store file. Check the secret.')
  process.exit(1)
}

const android = new URL('../android/', import.meta.url)
writeFileSync(new URL('tally-signing.jks', android), key, { mode: 0o600 })
writeFileSync(
  new URL('keystore.properties', android),
  [
    'storeFile=tally-signing.jks',
    `storePassword=${storePassword}`,
    `keyAlias=${keyAlias}`,
    `keyPassword=${keyPassword}`,
    '',
  ].join('\n'),
  { mode: 0o600 },
)
console.log(`Tally signing key written from the project secrets (alias ${keyAlias})`)
