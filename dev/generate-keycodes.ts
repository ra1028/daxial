import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Evaluates every object-like macro in ZMK's keys.h with the C compiler, so the
// table carries the exact values the firmware compares against, aliases and
// modifier-wrapped keys included.
const [zmkDir, out] = process.argv.slice(2)
if (!zmkDir || !out) throw new Error('usage: tsx dev/generate-keycodes.ts <zmk checkout> <out.json>')

const include = join(zmkDir, 'app/include')
const header = readFileSync(join(include, 'dt-bindings/zmk/keys.h'), 'utf8')
const names = [...header.matchAll(/^#define (\w+) \(/gm)].map((match) => match[1])

const work = mkdtempSync(join(tmpdir(), 'daxial-keycodes-'))
try {
  const source = [
    '#include <stdio.h>',
    '#include <dt-bindings/zmk/keys.h>',
    'int main(void) {',
    ...names.map((name) => `  printf("${name} %u\\n", (unsigned)(${name}));`),
    '  return 0;',
    '}',
  ].join('\n')
  writeFileSync(join(work, 'keys.c'), source)
  execFileSync('cc', ['-I', include, '-o', join(work, 'keys'), join(work, 'keys.c')])
  const lines = execFileSync(join(work, 'keys'), { encoding: 'utf8' }).trim().split('\n')

  const byValue = new Map<number, string[]>()
  for (const line of lines) {
    const [name, value] = line.split(' ')
    const aliases = byValue.get(Number(value)) ?? []
    byValue.set(Number(value), [...aliases, name])
  }
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: zmkDir, encoding: 'utf8' }).trim()
  const keycodes = [...byValue].map(([value, aliases]) => ({ value, names: aliases }))
  writeFileSync(out, `${JSON.stringify({ source: 'app/include/dt-bindings/zmk/keys.h', commit, keycodes })}\n`)
  console.log(`wrote ${keycodes.length} keycodes (${names.length} names) to ${out}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
