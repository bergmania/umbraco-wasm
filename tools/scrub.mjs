// Replaces this computer's paths in the build output, and fails if any other trace of the computer is left.
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dist = path.resolve('artifacts/dist'), framework = path.join(dist, '_framework');
const root = Buffer.from(process.cwd()), neutral = Buffer.from('/src'.padEnd(root.length, '_'));
const integrity = content => `sha256-${createHash('sha256').update(content).digest('base64')}`;
const loader = path.join(framework, 'dotnet.js');
let boot = await readFile(loader, 'utf8');

for (const name of await readdir(framework)) {
  const file = path.join(framework, name), content = await readFile(file);
  if (file === loader || !content.includes(root)) continue;
  const before = integrity(content);
  // The same length keeps every offset in the binary files valid.
  for (let at = content.indexOf(root); at >= 0; at = content.indexOf(root, at)) neutral.copy(content, at);
  await writeFile(file, content);
  // .NET lists no hash for its JavaScript modules.
  if (!boot.includes(before) && !name.endsWith('.js')) throw new Error(`No integrity hash found for ${name}.`);
  boot = boot.replaceAll(before, integrity(content));
  console.log(`Scrubbed ${name}`);
}
await writeFile(loader, boot);

// The names on a build server are generic words, such as "runner", that also occur in the packages.
const traces = process.env.CI ? [] : [os.userInfo().username, os.hostname().split('.')[0]].flatMap(t => [Buffer.from(t), Buffer.from(t, 'utf16le')]);
for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = path.join(entry.parentPath, entry.name), content = await readFile(file);
  if (traces.some(t => content.includes(t))) { console.error(`${path.relative(dist, file)} contains the name of this user or computer.`); process.exit(1); }
}
