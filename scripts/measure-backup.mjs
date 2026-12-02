import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { decryptBackup, encryptBackup } from '../js/backup-crypto.mjs';

for (const mib of [1, 16, 32]) {
  const dummy = { bytes: 'x'.repeat(mib * 1048576) };
  const password = 'dummy-only-benchmark-password';
  const start = performance.now();
  const file = await encryptBackup(dummy, password);
  const encrypted = performance.now();
  const plain = JSON.parse(await (await decryptBackup(file, password)).text());
  assert.equal(plain.bytes, dummy.bytes);
  console.log(JSON.stringify({ mib, size: file.size,
    encryptMs: Math.round(encrypted - start), decryptAndParseMs: Math.round(performance.now() - encrypted),
    processPeakRSSKiB: process.resourceUsage().maxRSS }));
}
