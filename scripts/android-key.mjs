// Writes the APK signing key and its password where Gradle can use them, from
// the project secrets. The repository holds neither, so a copy of the repository
// cannot sign an update for the app on the phone. The key itself stays the same,
// so a new APK still installs over the old one and keeps the shop's data.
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
  console.error('Add these under Settings → Project settings → Secrets:')
  console.error('  TALLY_KEYSTORE_BASE64  the key file as base64: base64 -w0 tally-signing.jks')
  console.error('  TALLY_STORE_PASSWORD   the key store password')
  console.error('  TALLY_KEY_ALIAS        the key name inside the store (optional)')
  console.error('  TALLY_KEY_PASSWORD     the key password (optional, defaults to the store password)')
  process.exit(1)
}

const key = Buffer.from(base64, 'base64')
// A key store file starts with 0xFE 0xED (JKS) or 0x30 0x82 (PKCS#12).
const looksLikeKeyStore = (key[0] === 0xfe && key[1] === 0xed) || key[0] === 0x30
if (key.length < 1024 || !looksLikeKeyStore) {
  console.error('TALLY_KEYSTORE_BASE64 does not hold a Java key store file. Check the secret.')
  process.exit(1)
}

const android = new URL('../android/', import.meta.url)
writeFileSync(new URL('tally-signing.jks', android), key)
writeFileSync(
  new URL('keystore.properties', android),
  [
    'storeFile=tally-signing.jks',
    `storePassword=${storePassword}`,
    `keyAlias=${keyAlias}`,
    `keyPassword=${keyPassword}`,
    '',
  ].join('\n'),
)
console.log(`Tally signing key written from the project secrets (alias ${keyAlias})`)
