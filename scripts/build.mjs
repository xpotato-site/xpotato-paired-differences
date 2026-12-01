import { copyFile, lstat, mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../src/', import.meta.url));
const dist = fileURLToPath(new URL('../dist', import.meta.url));
const files = ['app.mjs', 'index.html', 'model.mjs', 'style.css'];

async function inspectOutputs(requireAll) {
  const info = await lstat(dist);
  if (!info.isDirectory()) throw new Error('dist must be a directory.');
  const entries = await readdir(dist, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !files.includes(entry.name)) throw new Error(`Unexpected output entry: ${entry.name}`);
  }
  if (requireAll && entries.length !== files.length) throw new Error('Missing runtime file in dist.');
}

async function verify() {
  await inspectOutputs(true);
  for (const name of files) {
    const [original, copy] = await Promise.all([readFile(join(source, name)), readFile(join(dist, name))]);
    if (!original.equals(copy)) throw new Error(`Byte mismatch: ${name}`);
  }
}

async function main(args) {
  const check = args.length === 1 && args[0] === '--check';
  if (args.length && !check) throw new Error('Usage: node scripts/build.mjs [--check]');
  if (!check) {
    try {
      await mkdir(dist);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    await inspectOutputs(false);
    for (const name of files) await copyFile(join(source, name), join(dist, name));
  }
  await verify();
  console.log('Verified four byte-identical runtime files.');
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
