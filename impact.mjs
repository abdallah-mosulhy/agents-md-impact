#!/usr/bin/env node
/** Compare Codex project instruction budgets across a Git tree. */
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { render } from './report.mjs'

const names = ['AGENTS.override.md', 'AGENTS.md']
const maxFile = 16 * 1024 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const dirname = name => path.posix.dirname(name)
const label = str => str.replace(/[\p{Cc}\p{Cf}]/gu, '?')
const md = str => label(str).replace(/[^a-zA-Z0-9._ /-]/gu, c => '&#' + c.codePointAt(0) + ';')

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' }
  })
}

function tree(root, ref) {
  const oid = git(root, 'rev-parse', '--verify', '--end-of-options', ref + '^{tree}').toString().trim()
  const listing = git(root, 'ls-tree', '-rlz', oid)
  const docs = new Map()
  for (const line of decoder.decode(listing).split('\0')) {
    const tab = line.indexOf('\t')
    if (tab === -1) continue
    const file = line.slice(tab + 1)
    if (!names.includes(path.posix.basename(file))) continue
    const [mode, kind, hash, size] = line.slice(0, tab).trim().split(/\s+/)
    if (kind !== 'blob' || !/^100(644|755)$/.test(mode)) throw Error('Unsupported entry: ' + label(file))
    if (+size > maxFile) throw Error('Instruction file exceeds 16 MiB: ' + label(file))
    docs.set(file, git(root, 'cat-file', 'blob', hash))
  }
  return docs
}

function working(root) {
  const files = git(root, 'ls-files', '-coz', '--exclude-standard')
  const docs = new Map()
  for (const file of decoder.decode(files).split('\0')) {
    if (!names.includes(path.posix.basename(file))) continue
    let full = root
    try {
      for (const part of file.split('/')) {
        full = path.join(full, part)
        if (lstatSync(full).isSymbolicLink()) throw Error('Symlink in path: ' + label(file))
      }
      const st = lstatSync(full)
      if (!st.isFile() || st.size > maxFile) throw Error('Expected regular file up to 16 MiB: ' + label(file))
      docs.set(file, readFileSync(full))
    } catch (err) {
      if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err
    }
  }
  return docs
}

export function readDocs(ref) {
  const root = decoder.decode(git(process.cwd(), 'rev-parse', '--show-toplevel')).replace(/\r?\n$/, '')
  return ref ? tree(root, ref) : working(root)
}

// Each row describes the instruction file in its own directory, using
// the budget left over after consuming the selected ancestors.
export function analyze(docs, limit) {
  const groups = new Map()
  for (const [file, data] of docs) {
    const dir = dirname(file)
    if (!groups.has(dir)) groups.set(dir, new Map())
    groups.get(dir).set(path.posix.basename(file), { file, data })
  }
  const rows = new Map()
  const depth = d => d === '.' ? 0 : d.split('/').length
  const dirs = [...groups.keys()].sort((a, b) => depth(a) - depth(b) || a.localeCompare(b, 'en'))
  for (const dir of dirs) {
    let parent = dirname(dir)
    while (parent !== '.' && !groups.has(parent)) parent = dirname(parent)
    const prior = dir === '.' ? null : rows.get(parent)
    const inherited = prior?.used ?? 0
    const group = groups.get(dir)
    const [winner, hidden] = names.map(n => group.get(n)).filter(Boolean)
    const { file, data } = winner
    const size = data.length
    const read = Math.min(size, limit - inherited)
    const prefix = data.subarray(0, read)
    const blank = !/\P{White_Space}/u.test(decoder.decode(data))
    const loaded = /\P{White_Space}/u.test(prefix.toString('utf8')) ? read : 0
    const lost = blank ? 0 : size - read
    const masked = Boolean(blank && hidden && /\P{White_Space}/u.test(decoder.decode(hidden.data)))
    const state = masked ? 'masked' : blank ? 'empty' : lost === 0 ? 'fits' : read ? 'partial' : 'skipped'
    const cutLine = lost ? 1 + (prefix.toString('utf8').match(/\n/g) || []).length : null
    const splitUtf8 = Boolean(lost && read > 0 && (data[read] & 0xc0) === 0x80)
    rows.set(dir, {
      dir, file, hidden: hidden?.file ?? null, state, size, inherited, loaded,
      used: inherited + loaded, lost, cutLine, splitUtf8,
      chain: [...(prior?.chain ?? []), file]
    })
  }
  return rows
}

export function compare(current, previous, limit = 32768) {
  const head = analyze(current, limit)
  const base = previous ? analyze(previous, limit) : new Map()
  const rows = []
  for (const [dir, item] of head) {
    const old = base.get(dir)
    const delta = item.lost - (old?.lost ?? 0)
    const newMask = item.state === 'masked' && old?.state !== 'masked'
    rows.push({ ...item, before: old?.lost ?? null, previousFile: old?.file ?? null,
      delta, regression: delta > 0 || newMask })
  }
  rows.sort((a, b) => Number(b.regression) - Number(a.regression) ||
    b.delta - a.delta || b.lost - a.lost || a.dir.localeCompare(b.dir, 'en'))
  return { limit, compared: Boolean(previous), rows,
    removed: [...base.values()].filter(b => !head.has(b.dir)).map(b => b.file) }
}

export function demo() {
  const base = new Map([
    ['AGENTS.md', Buffer.alloc(18500, 'a')],
    ['apps/api/AGENTS.md', Buffer.alloc(10500, 'b')],
    ['apps/web/AGENTS.md', Buffer.alloc(6500, 'c')],
    ['apps/web/editor/AGENTS.md', Buffer.alloc(4200, 'd')],
    ['packages/ui/AGENTS.md', Buffer.alloc(5400, 'e')],
    ['packages/ui/icons/AGENTS.md', Buffer.alloc(1000, 'f')],
    ['tools/AGENTS.md', Buffer.alloc(2400, 'g')]
  ])
  const head = new Map(base)
  head.set('AGENTS.md', Buffer.alloc(25000, 'a'))
  head.set('tools/AGENTS.override.md', Buffer.alloc(0))
  return [head, base]
}

export function format(result, markdown = false) {
  const { rows, removed, limit, compared } = result
  const lines = [`AGENTS.md  /  ${limit} bytes  /  ${rows.length} scopes  /  ${rows.filter(r => r.regression).length} ${compared ? 'regressions' : 'issues'}`]
  if (markdown) lines.push('', '| File | Status | Inherited | Loaded / size | Cut | First lost line |', '| --- | --- | ---: | ---: | ---: | ---: |')
  for (const r of rows) {
    const change = compared && r.delta ? ' (' + (r.delta > 0 ? '+' : '') + r.delta + ')' : ''
    const where = r.cutLine ? r.cutLine + (r.splitUtf8 ? ' (split UTF-8)' : '') : '-'
    const columns = [(markdown ? md : label)(r.file), r.state + (r.regression ? ' !' : ''), r.inherited,
      r.loaded + '/' + r.size, r.lost + change, where]
    lines.push(markdown ? '| ' + columns.join(' | ') + ' |' : columns.join('   '))
  }
  for (const r of rows) {
    if (r.hidden) lines.push('', 'Override hides ' + (markdown ? md : label)(r.hidden))
  }
  for (const file of removed) lines.push('', 'Removed scope ' + (markdown ? md : label)(file))
  if (!rows.length) lines.push('No AGENTS.md or AGENTS.override.md files found.')
  return lines.join('\n')
}

function run() {
  const { values: v } = parseArgs({ options: {
    base: { type: 'string' }, head: { type: 'string' }, limit: { type: 'string', default: '32768' },
    json: { type: 'boolean' }, markdown: { type: 'boolean' }, html: { type: 'string' },
    check: { type: 'boolean' }, demo: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
  } })
  if (v.help) {
    console.log(`agents-md-impact [--base REF] [--head REF] [--limit BYTES]
                 [--html NEW_FILE] [--markdown | --json] [--check] [--demo]

Default head is your working tree, including non-ignored untracked files.
--base compares with an earlier Git tree. Without it, report all current issues.
--check exits 1 for new or increased cuts and newly masked instructions.
--demo runs a built-in comparison without accessing a repository.`)
    return
  }
  if (!/^\d+$/.test(v.limit) || !Number.isSafeInteger(+v.limit)) throw Error('Use whole nonnegative bytes for --limit')
  if (v.demo && (v.base || v.head)) throw Error('Choose either --demo or Git revisions')
  if (v.json && v.markdown) throw Error('Choose one output format')
  if (v.base === '' || v.head === '') throw Error('A revision cannot be empty')
  const [current, previous] = v.demo ? demo() : [readDocs(v.head), v.base ? readDocs(v.base) : null]
  const result = compare(current, previous, +v.limit)
  if (v.html !== undefined) writeFileSync(v.html, render(result, v.demo), { flag: 'wx' })
  console.log(v.json ? JSON.stringify(result, null, 2) : format(result, v.markdown))
  if (v.check && result.rows.some(r => r.regression)) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { run() } catch (err) {
    console.error('agents-md-impact:', label(err.message))
    process.exitCode = 2
  }
}
