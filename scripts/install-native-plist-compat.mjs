// Capacitor/native-run still expect plist v3's Buffer results. Keep the fixed
// v5 parser intact; adapt only Node parse() output. Remove with upstream support.
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
const require = createRequire(import.meta.url);
let entry;
try { entry = require.resolve('plist'); } catch (error) {
  if (error.code === 'MODULE_NOT_FOUND') process.exit(0); // production-only install
  throw error;
}
const pkg = JSON.parse(await readFile(resolve(dirname(entry), '../package.json'), 'utf8'));
if (pkg.version !== '5.0.1') throw new Error('Review plist compatibility before changing its pinned version');
const original = "export { parse } from './parse.js';\nexport { parseOpenStep } from './parse-openstep.js';\nexport { parseBinary } from './parse-binary.js';\nexport { build } from './build.js';\nexport { buildBinary } from './build-binary.js';\n//# sourceMappingURL=index.js.map";
const adapter = `import { parse as upstreamParse } from './parse.js';
import { Buffer } from 'node:buffer';
export function parse(input) {
  const result = upstreamParse(input);
  // Iterative, identity-aware traversal preserves shared references and avoids
  // reintroducing exponential traversal or recursion after the upstream fix.
  if (result instanceof Uint8Array) return Buffer.from(result);
  const pending = [result];
  const seen = new WeakSet();
  const buffers = new WeakMap();
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object' || value instanceof Date || seen.has(value)) continue;
    seen.add(value);
    for (const key of Object.keys(value)) {
      const child = value[key];
      if (child instanceof Uint8Array) {
        if (!buffers.has(child)) buffers.set(child, Buffer.from(child));
        value[key] = buffers.get(child);
      } else if (child && typeof child === 'object') pending.push(child);
    }
  }
  return result;
}
`;
const patched = original.replace("export { parse } from './parse.js';\n", adapter);
const current = await readFile(entry, 'utf8');
if (current === patched) process.exit(0);
if (current !== original) throw new Error('Unexpected plist entry; refusing unreviewed patch');
await writeFile(entry, patched);
console.log('Applied plist 5.0.1 Node Buffer compatibility adapter');
