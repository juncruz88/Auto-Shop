#!/usr/bin/env node
/**
 * Checks the tracked Coopbook APKs were signed with the release key. The build
 * refuses to sign with the debug key unless COOPBOOK_ALLOW_DEBUG_SIGNING=1, and
 * staging withholds a debug build, but neither stops a debug-signed APK being
 * committed by hand, and a phone that installed one can never take a release
 * build afterwards. The certificate inside the APK answers it: the build targets
 * minSdk 23, so apksigner always writes a JAR signature (META-INF/*.RSA), and
 * its PKCS#7 block holds the signer's certificate. No Android tools are needed.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

/** SHA-256 of the release certificate's DER: C=PH, O=Coopbook, CN=Coopbook. */
export const EXPECTED_CERT_SHA256 = '731f802adbbb3b3f28ae21567df6b12d72ad702890085bc1153620c3c0f707e9';

/** The build output stage:coopbook-downloads copies, then what the site serves. */
export const APK_FILES = ['downloads/coopbook.apk', 'apps/coopbook/downloads/coopbook.apk'];

const ZIP_EOCD = 0x06054b50;
const ZIP_CENTRAL = 0x02014b50;

function tlv(bytes, offset) {
  const tag = bytes[offset];
  if (tag === undefined) throw new Error('the signature is truncated');
  let length = bytes[offset + 1];
  let start = offset + 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    length = 0;
    for (let i = 0; i < count; i += 1) length = length * 256 + bytes[start + i];
    start += count;
  }
  if (start + length > bytes.length) throw new Error('the signature is truncated');
  return { tag, start, end: start + length };
}

/** The JAR signature file (META-INF/*.RSA, .DSA or .EC) as the bytes inside the zip. */
export function signatureFile(apk) {
  let eocd = -1;
  for (let i = apk.length - 22; i >= 0; i -= 1) {
    if (apk.readUInt32LE(i) === ZIP_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('the file is not a zip archive');

  const count = apk.readUInt16LE(eocd + 10);
  let offset = apk.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i += 1) {
    if (apk.readUInt32LE(offset) !== ZIP_CENTRAL) throw new Error('the zip directory is broken');
    const method = apk.readUInt16LE(offset + 10);
    const compressedSize = apk.readUInt32LE(offset + 20);
    const nameLength = apk.readUInt16LE(offset + 28);
    const extraLength = apk.readUInt16LE(offset + 30);
    const commentLength = apk.readUInt16LE(offset + 32);
    const localOffset = apk.readUInt32LE(offset + 42);
    const name = apk.toString('utf8', offset + 46, offset + 46 + nameLength);

    if (/^META-INF\/[^/]+\.(?:RSA|DSA|EC)$/.test(name)) {
      const localNameLength = apk.readUInt16LE(localOffset + 26);
      const localExtraLength = apk.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const data = apk.subarray(start, start + compressedSize);
      return method === 0 ? Buffer.from(data) : inflateRawSync(data);
    }

    offset += 46 + nameLength + extraLength + commentLength;
  }

  throw new Error('the APK has no META-INF/*.RSA signature');
}

/** The signer's certificate (its DER bytes) from a PKCS#7 signed-data block. */
export function certificateFromPkcs7(der) {
  const contentInfo = tlv(der, 0);
  const oid = tlv(der, contentInfo.start);
  const explicit = tlv(der, oid.end);
  if (explicit.tag !== 0xa0) throw new Error('the signature is not a PKCS#7 block');

  const signedData = tlv(der, explicit.start);
  let cursor = signedData.start;
  while (cursor < signedData.end) {
    const field = tlv(der, cursor);
    if (field.tag === 0xa0) {
      const certificate = tlv(der, field.start);
      if (certificate.tag !== 0x30) break;
      return der.subarray(field.start, certificate.end);
    }
    cursor = field.end;
  }

  throw new Error('the signature block holds no certificate');
}

export function certificateSha256(certificate) {
  return createHash('sha256').update(certificate).digest('hex');
}

/** The signer's certificate digest, or null when the release key signed the APK. */
export function foreignCertificate(apk) {
  const digest = certificateSha256(certificateFromPkcs7(signatureFile(apk)));
  return digest === EXPECTED_CERT_SHA256 ? null : digest;
}

async function main() {
  let checked = 0;
  let failed = false;

  for (const file of APK_FILES) {
    const apk = await readFile(path.join(process.cwd(), file)).catch(() => null);
    if (apk === null) continue;
    checked += 1;

    let digest;
    try {
      digest = foreignCertificate(apk);
    } catch (error) {
      failed = true;
      console.error(`::error::${file} cannot be read as a signed APK: ${error.message}.`);
      continue;
    }

    if (digest === null) {
      console.log(`OK ${file} is signed with the release key`);
      continue;
    }

    failed = true;
    console.error(
      `::error::${file} is signed with another key (certificate SHA-256 ${digest}, expected ${EXPECTED_CERT_SHA256}). ` +
        'A debug-signed APK can never be replaced by a release build on a phone that installed it, so rebuild it with ' +
        'COOPBOOK_KEYSTORE and the other COOPBOOK_* key variables before handing it out.',
    );
  }

  if (checked === 0) console.log('No Coopbook APK is tracked, so there is nothing to check.');
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
