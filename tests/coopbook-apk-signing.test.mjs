/*
 * Coopbook's handed-out APK must carry the release certificate: a debug-signed
 * APK can never be replaced by a release build on a phone that installed it.
 * check:coopbook-apk reads the certificate out of the APK itself, with no
 * Android tools, so these tests cover both that parser and the pinned digest.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EXPECTED_CERT_SHA256,
  certificateFromPkcs7,
  certificateSha256,
  foreignCertificate,
  signatureFile,
} from '../scripts/check-coopbook-apk.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const apk = readFileSync(path.join(root, 'apps', 'coopbook', 'downloads', 'coopbook.apk'));

function der(tag, content) {
  if (content.length < 0x80) return Buffer.concat([Buffer.from([tag, content.length]), content]);
  const length = [];
  for (let value = content.length; value > 0; value = Math.floor(value / 256)) {
    length.unshift(value & 0xff);
  }
  return Buffer.concat([Buffer.from([tag, 0x80 | length.length, ...length]), content]);
}

// The signed-data shape apksigner writes: ContentInfo { OID, [0] SignedData },
// where SignedData carries the certificates in a context tag after its header.
function pkcs7(certificate) {
  const fields = [der(0x02, Buffer.from([2])), der(0x31, Buffer.alloc(0)), der(0x30, Buffer.alloc(0))];
  if (certificate) fields.push(der(0xa0, certificate));
  const signedData = der(0x30, Buffer.concat(fields));
  const oid = Buffer.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02]);
  return der(0x30, Buffer.concat([der(0x06, oid), der(0xa0, signedData)]));
}

describe('coopbook APK signing', () => {
  it('finds the JAR signature inside the handed-out APK', () => {
    expect(signatureFile(apk).subarray(0, 2).toString('hex')).toBe('3082');
  });

  it('accepts the handed-out APK as release-signed', () => {
    expect(foreignCertificate(apk)).toBeNull();
  });

  it('reads the certificate the release key signed with', () => {
    expect(certificateSha256(certificateFromPkcs7(signatureFile(apk)))).toBe(EXPECTED_CERT_SHA256);
  });

  it('names the certificate digest when another key signed the APK', () => {
    const other = der(0x30, Buffer.from('another key'));
    const extracted = certificateFromPkcs7(pkcs7(other));
    expect(certificateSha256(extracted)).toBe(certificateSha256(other));
    expect(certificateSha256(extracted)).not.toBe(EXPECTED_CERT_SHA256);
  });

  it('refuses a signature block that holds no certificate', () => {
    expect(() => certificateFromPkcs7(pkcs7(null))).toThrow(/no certificate/);
  });

  it('refuses bytes that are not a PKCS#7 block', () => {
    expect(() => certificateFromPkcs7(der(0x30, Buffer.alloc(0)))).toThrow(/truncated|PKCS#7/);
  });

  it('refuses bytes that are not an APK', () => {
    expect(() => signatureFile(Buffer.from('not a zip'))).toThrow(/not a zip/);
  });
});
