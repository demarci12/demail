// Usage: node scripts/check-port-coverage.mjs [manifestsDir]
// Lists manifest paths that no file under docs/port-map/ledger/ mentions.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const manifests = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? join(root, '..', '.agents', 'tasks', 'ledger', 'manifests')
const ledgerDir = join(root, 'docs/port-map/ledger')

const ledger = readdirSync(ledgerDir)
  .filter((f) => f.endsWith('.md'))
  .map((f) => readFileSync(join(ledgerDir, f), 'utf8'))
  .join('\n')

const paths = new Set()
for (const f of readdirSync(manifests).filter((f) => f.endsWith('.txt'))) {
  for (const line of readFileSync(join(manifests, f), 'utf8').split('\n')) {
    if (line.trim()) paths.add(line.trim())
  }
}

// Match full path tokens, allowing a leading slash in repository-relative headings.
const tokens = new Set((ledger.match(/[\w@.$+/[\]-]+/g) ?? []).map(p => p.replace(/^\//, '')))
const missing = [...paths].filter(p => !tokens.has(p)).sort()
const unresolved = [...paths].filter(p => !existsSync(join(p.startsWith('./ledger/') ? dirname(ledgerDir) : join(root, '..'), p)))
const base = (p) => p.slice(p.lastIndexOf('/') + 1)
const nameOnly = missing.filter((p) => ledger.includes(base(p)))
const absent = missing.filter((p) => !ledger.includes(base(p)))
const byDir = new Map()
for (const p of missing) {
  const d = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.'
  byDir.set(d, [...(byDir.get(d) ?? []), p])
}

console.log(`manifest files: ${paths.size}, covered: ${paths.size - missing.length}, missing: ${missing.length} (file name appears but not the full path: ${nameOnly.length}; name absent: ${absent.length})`)
if (process.argv.includes('--check') && (!paths.size || missing.length || unresolved.length)) {
  console.error('Missing ledger entries or source files', { missing: missing.slice(0, 10), unresolved: unresolved.slice(0, 10) })
  process.exitCode = 1
}
if (process.argv.includes('--write')) {
  const out = [`# Coverage gaps`, '', `Manifest files: ${paths.size}. Covered: ${paths.size - missing.length}. Missing full path: ${missing.length}. Of these, ${nameOnly.length} have their file name mentioned in a ledger (grouped entries) and ${absent.length} are not mentioned at all.`, '', 'Coverage measures exact path references under `docs/port-map/ledger/`. This inventory includes five documentation references. Implementation, review depth and executable test coverage are separate measures.', '']
  for (const [d, list] of [...byDir].sort()) {
    out.push(`## ${d} (${list.length})`, '', ...list.map((p) => `- \`${p}\`${ledger.includes(base(p)) ? ' (name only)' : ''}`), '')
  }
  writeFileSync(join(root, 'docs/port-map/COVERAGE_GAPS.md'), out.join('\n'))
}
