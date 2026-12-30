import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyze, compare, demo, format } from './impact.mjs'
import { render } from './report.mjs'

const cli = fileURLToPath(new URL('./impact.mjs', import.meta.url))
const docs = files => new Map(Object.entries(files).map(([file, text]) => [file, Buffer.from(text)]))

test('demo reports only two new cuts and one new mask', () => {
  const result = compare(...demo())
  assert.deepEqual(result.rows.filter(r => r.regression).map(r => r.delta), [2932, 2732, 0])
  assert.equal(result.rows.length, 7)
})

test('siblings get independent budgets and gaps in the tree are allowed', () => {
  const rows = analyze(docs({
    'AGENTS.md': 'abcd', 'a/b/c/AGENTS.md': 'abc', 'x/AGENTS.md': 'ab'
  }), 6)
  assert.equal(rows.get('a/b/c').lost, 1)
  assert.equal(rows.get('x').state, 'fits')
  assert.deepEqual(rows.get('a/b/c').chain, ['AGENTS.md', 'a/b/c/AGENTS.md'])
})

test('when an ancestor consumes the cap the child is skipped', () => {
  const r = analyze(docs({'a/AGENTS.md': 'abcd', 'a/b/AGENTS.md': 'xyz'}), 3)
  assert.equal(r.get('a/b').state, 'skipped')
  assert.equal(r.get('a/b').lost, 3)
  assert.equal(r.get('a/b').cutLine, 1)
})

test('same size cuts do not trigger a new failure and shrinkage improves coverage', () => {
  const base = docs({'AGENTS.md':'abcdef'})
  assert.equal(compare(base, base, 3).rows[0].regression, false)
  assert.equal(compare(docs({'AGENTS.md':'abcd'}), base, 3).rows[0].delta, -2)
})

test('blank override hides only its own directory and consumes no budget', () => {
  const head = docs({'AGENTS.md':'abcd','AGENTS.override.md':'  \n','a/AGENTS.md':'1234'})
  const r = compare(head, docs({'AGENTS.md':'abcd'}), 4)
  assert.equal(r.rows[0].state, 'masked')
  assert.equal(r.rows[0].regression, true)
  assert.equal(r.rows[1].loaded, 4)
  assert.equal(compare(head, head, 4).rows.some(x => x.regression), false)
})

test('a nonblank override is selected before the ordinary file', () => {
  const row = compare(docs({'AGENTS.md':'long rules', 'AGENTS.override.md':'hi'}), null, 3).rows[0]
  assert.equal(row.state, 'fits')
  assert.equal(row.size, 2)
  assert.equal(row.hidden, 'AGENTS.md')
})

test('the prefix uses bytes and warns about split UTF-8', () => {
  const row = compare(docs({'AGENTS.md':'ok\nمرحبا'}), null, 4).rows[0]
  assert.equal(row.lost, 9)
  assert.equal(row.splitUtf8, true)
  assert.equal(row.cutLine, 2)
})

test('removed scopes are separate from regressions', () => {
  assert.deepEqual(compare(new Map(), docs({'AGENTS.md':'gone'})).removed, ['AGENTS.md'])
})

test('reports keep instruction content out and escape file names', () => {
  const result = compare(docs({'</script><img onerror=x>|/AGENTS.md': 'do-not-print-this'}))
  const page = render(result)
  const md = format(result, true)
  assert.equal(page.match(/<\/script>/g).length, 1)
  assert.ok(!page.includes('<img'))
  assert.ok(!md.includes('<img'))
  for (const s of [page, md, JSON.stringify(result), format(result)]) assert.ok(!s.includes('do-not-print-this'))
})

test('zero budget and empty inputs', () => {
  assert.equal(compare(docs({'AGENTS.md':'abc'}), null, 0).rows[0].lost, 3)
  assert.equal(compare(new Map()).rows.length, 0)
})

test('reject invalid UTF-8 and invalid flags', () => {
  assert.throws(() => analyze(new Map([['AGENTS.md', Buffer.from([255])]]), 4))
  for (const args of [['--limit','-1'], ['--json','--markdown'], ['--demo','--base','HEAD']]) {
    assert.equal(spawnSync(process.execPath, [cli, ...args]).status, 2)
  }
})

test('real git changes, untracked files, ignored files, historical refs and exclusive HTML writes', t => {
  const root = mkdtempSync(join(tmpdir(), 'impact-test-'))
  t.after(() => rmSync(root, { recursive:true, force:true }))
  const git = (...args) => execFileSync('git', ['-c','core.autocrlf=false','-c','commit.gpgsign=false',
    '-c','user.name=Tester','-c','user.email=tester@example.invalid',...args], {cwd:root})
  const run = (...args) => spawnSync(process.execPath, [cli, '--json', '--check', '--limit', '8', ...args],
    {cwd:root, encoding:'utf8'})
  git('init','-q')
  mkdirSync(join(root, 'a b'))
  writeFileSync(join(root,'AGENTS.md'), '1234')
  writeFileSync(join(root,'a b','AGENTS.md'), 'xyzz')
  writeFileSync(join(root,'.gitignore'), 'ignored/\n')
  git('add','.')
  git('commit','-qm','base')
  writeFileSync(join(root,'AGENTS.md'), '123456')
  writeFileSync(join(root,'a b','AGENTS.override.md'), '  ')
  mkdirSync(join(root, 'ignored'))
  writeFileSync(join(root,'ignored','AGENTS.md'), 'ignored')
  const working = run('--base','HEAD','--html','test.html')
  assert.equal(working.status, 1, working.stderr)
  const rows = JSON.parse(working.stdout).rows
  assert.equal(rows.length, 2)
  assert.equal(rows[0].state, 'masked')
  assert.ok(readFileSync(join(root,'test.html'),'utf8').includes('Instruction budget'))
  assert.equal(run('--html','test.html').status, 2)
  git('add','AGENTS.md')
  git('commit','-qm','increase')
  const refs = run('--base','HEAD~1','--head','HEAD')
  assert.equal(refs.status, 1, refs.stderr)
  assert.equal(JSON.parse(refs.stdout).rows[0].delta, 2)
  assert.equal(run('--head','HEAD~1').status, 0)
  assert.equal(run('--base','HEAD','--head','HEAD').status, 0)
})
