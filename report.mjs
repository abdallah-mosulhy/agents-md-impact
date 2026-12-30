// HTML is standalone. Neither the document bodies nor any remote scripts are included.
function setup(data) {
  const $ = id => document.getElementById(id)
  const number = n => n.toLocaleString('en-US')
  const node = (tag, cls, text) => {
    const el = document.createElement(tag)
    el.className = cls
    el.textContent = text
    return el
  }
  const issues = data.rows.filter(r => r.regression)
  const worst = Math.max(0, ...data.rows.map(r => r.lost))
  $('limit').textContent = number(data.limit) + ' B per path'
  $('scopes').textContent = data.rows.length
  $('issues').textContent = issues.length
  $('change').textContent = data.compared ? 'Regressions' : 'Current issues'
  $('lost').textContent = number(worst) + ' B'
  $('fit').textContent = data.rows.filter(r => r.state === 'fits').length
  $('hint').textContent = worst
    ? number(worst) + ' bytes need trimming on the longest affected path. Check its parent files first.'
    : 'No nonblank instructions exceed this budget.'
  if (data.rows.some(r => r.state === 'masked')) $('hint').textContent += ' Check empty overrides separately.'
  let filter = 'all'
  const states = { fits: 'Fits', partial: 'Partial', skipped: 'Skipped', empty: 'Empty', masked: 'Masked' }
  function draw() {
    const query = $('search').value.toLowerCase().trim()
    const matches = data.rows.filter(r => (filter === 'all' || (filter === 'issues' ? r.regression : r.lost || r.state === 'masked'))
      && r.file.toLowerCase().includes(query))
    $('items').replaceChildren()
    $('shown').textContent = matches.length + ' of ' + data.rows.length + ' scopes'
    if (!matches.length) $('items').append(node('p', 'empty', data.rows.length ? 'No paths match these filters.' : 'No instruction files here.'))
    const scale = Math.max(1, data.limit, ...data.rows.map(r => r.inherited + r.size))
    const pct = n => n * 100 / scale + '%'
    for (const r of matches) {
      const row = node('details', 'row', '')
      const summary = node('summary', '', '')
      const title = node('span', 'path', r.file)
      const bar = node('span', 'bar', '')
      bar.setAttribute('aria-hidden', 'true')
      for (const [cls, width] of [['inherited', r.inherited], ['used', r.loaded], ['cut', r.lost]]) {
        const segment = node('span', cls, '')
        segment.style.width = pct(width)
        bar.append(segment)
      }
      const mark = node('span', 'mark', '')
      mark.style.left = pct(data.limit)
      bar.append(mark)
      const change = data.compared && r.delta ? ' (' + (r.delta > 0 ? '+' : '') + number(r.delta) + ')' : ''
      const hidden = r.state === 'masked'
      const status = node('span', 'badge ' + r.state, states[r.state])
      const lost = node('span', 'loss' + (r.regression ? ' warn' : ''), hidden ? 'Override' : number(r.lost) + change)
      summary.append(title, status, bar, lost)
      const below = node('div', 'below', '')
      below.append(node('div', 'chain', r.chain.join('  →  ')))
      const parts = [number(r.inherited) + ' B inherited', number(r.loaded) + ' of ' + number(r.size) + ' B loaded here']
      if (r.cutLine) parts.push('First missing byte on line ' + r.cutLine + (r.splitUtf8 ? ' (inside UTF-8 character)' : ''))
      if (r.hidden) parts.push('Hides ' + r.hidden)
      if (r.before !== null) parts.push(number(r.before) + ' B cut before')
      if (r.previousFile && r.previousFile !== r.file) parts.push('Previously ' + r.previousFile)
      below.append(node('p', '', parts.join('   ·   ')))
      if (hidden) below.append(node('p', '', 'A blank override suppresses a nonblank file. Review whether that was intentional.'))
      row.append(summary, below)
      $('items').append(row)
    }
  }
  for (const button of document.querySelectorAll('[data-filter]')) {
    button.addEventListener('click', () => {
      for (const b of document.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', b === button ? 'true' : 'false')
      filter = button.dataset.filter
      draw()
    })
  }
  $('search').addEventListener('input', draw)
  if (data.removed.length) $('removed').textContent = 'Removed scopes: ' + data.removed.join(' · ')
  draw()
}

export function render(result, demo = false) {
  const safe = JSON.stringify(result).replaceAll('<', '\\u003c')
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Instruction budget · agents-md-impact</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:light;--ink:#142723;--muted:#506662;--rule:#d8e1dd;--green:#087555;--paper:#f6f8f5;--warn:#a1391f}
body{margin:0;color:var(--ink);background:var(--paper);font:15px/1.55 system-ui,sans-serif}
main,header>div,footer{width:min(1120px,92vw);margin:auto}
header{background:#102e28;color:white}
header>div,nav,.key,.title,.tools,.foot,.logo,.tabs{display:flex;align-items:center;gap:14px}
header>div,.title,.tools,.foot{justify-content:space-between}
header>div{height:68px}
.logo{font:600 16px monospace}
.logo:before{content:"";width:22px;height:22px;background:linear-gradient(90deg,#9de4bc 24%,transparent 24% 38%,#9de4bc 38% 62%,transparent 62% 76%,#fbb690 76%);clip-path:polygon(0 50%,38% 50%,38% 25%,76% 25%,76% 0,100% 0,100% 100%,0 100%)}
.tag,#limit,.eyebrow{font:600 12px/1.4 monospace;letter-spacing:.05em}
.tag{color:#b6decf}
main{padding:42px 0 0}
.eyebrow{color:var(--green);text-transform:uppercase;letter-spacing:.15em}
h1{font-size:clamp(30px,4vw,46px);line-height:1.2;letter-spacing:-.045em;margin:7px 0 12px}
#limit{border:1px solid #cbd8d3;border-radius:6px;padding:8px 12px;background:white}
p{margin:0;color:var(--muted)}
.stats{display:grid;grid-template-columns:repeat(4,1fr);background:white;border:1px solid var(--rule);border-radius:14px;margin:26px 0 35px;padding:22px 0}
.stat{padding:0 26px;border-right:1px solid var(--rule);color:var(--muted);font-size:14px;font-weight:500}
.stat:last-child{border-right:0}
.stat strong{display:block;color:var(--ink);font-size:32px;line-height:1.3;letter-spacing:-.045em;font-variant-numeric:tabular-nums}
.stat #issues,.warn{color:var(--warn)}
.stat #fit{color:var(--green)}
.tabs{gap:3px}
button,input{font:inherit;border:1px solid var(--rule);border-radius:7px;background:white;padding:8px 13px;color:var(--ink)}
button{cursor:pointer;font-weight:550;font-size:14px;border-color:transparent;background:none}
button:hover{background:#e3eae7}
button[aria-pressed=true]{background:#163f36;color:white}
input{width:222px}
.tools,.foot,.title{flex-wrap:wrap}
.panel{background:white;border:1px solid var(--rule);border-radius:12px;margin:15px 0;overflow:hidden}
summary,.labels{display:grid;grid-template-columns:minmax(180px,1.28fr) 94px minmax(130px,1fr) 150px;align-items:center;column-gap:16px;padding:17px 22px}
.labels{font-size:12px;font-weight:600;color:var(--muted);background:#eef2ef;padding-block:12px}
.row{border-top:1px solid #e3e9e5}
summary{cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
summary:hover,.row[open]{background:#f6faf8}
summary:focus-visible{outline-offset:-3px}
.path,.loss,.chain{font:13px/1.5 ui-monospace,Consolas,monospace;overflow-wrap:anywhere}
.path{font-weight:600;display:flex;gap:10px}
.path:before{content:'›';font:18px/1 system-ui;color:var(--muted)}
details[open] .path:before{transform:rotate(90deg);align-self:flex-start}
.badge{border-radius:5px;justify-self:start;padding:3px 9px;font-size:12px;font-weight:650}
.fits{background:#dcf4e9;color:#096043}
.partial,.skipped{background:#ffebe1;color:#9c391e}
.masked,.empty{background:#efeafd;color:#5c4091}
.bar{display:flex;height:13px;background:#edf1ee;position:relative;border-radius:3px}
.inherited{background:#9eb2ae}.used{background:#138367}.cut{background:repeating-linear-gradient(120deg,#e8764d 0 3px,#ffb390 3px 6px)}
.mark{position:absolute;top:-4px;bottom:-4px;width:2px;background:#162d27}
.loss,.labels span:last-child{text-align:right}
.below{padding:2px 28px 18px 42px;font-size:13px;overflow-wrap:anywhere}
.chain{color:var(--green);margin-bottom:7px}
.foot,.key{font-size:13px;flex-wrap:wrap;color:var(--muted)}
.key span{display:flex;gap:6px;align-items:center}
i{width:12px;height:10px;border-radius:2px;display:inline-block}
i.cap{background:var(--ink);width:2px;height:14px}
footer{margin:34px auto;color:var(--muted);font-size:13px;border-top:1px solid var(--rule);padding-top:16px}
a{color:var(--green)}
#removed{overflow-wrap:anywhere;margin-top:12px}
.empty{padding:18px}
@media(max-width:820px){
  .stats{grid-template-columns:1fr 1fr;row-gap:18px}.stat:nth-child(2){border:0}
  .stat{padding:0 15px}.stat strong{font-size:24px}
  .labels{display:none}summary{grid-template-columns:1fr auto;padding:15px;gap:12px}
  .loss{font-size:12px}.loss:after{content:" B cut"}.masked+.bar+.loss:after{content:""}
  .below{padding:0 15px 14px}.badge{justify-self:end}.row:first-child{border-top:0}
  main{padding-top:25px}.logo{font-size:14px}.tag{font-size:10px}.tabs{flex-wrap:wrap}
  button{font-size:13px;padding:7px 10px}input{width:100%}
}
</style>
<header><div><div class="logo">agents-md-impact</div><span class="tag">${demo ? 'LIVE DEMO' : 'LOCAL REPORT'}</span></div></header>
<main>
<div class="eyebrow">${demo ? 'Example · root file grows by 6,500 bytes' : result.compared ? 'Git comparison' : 'Single snapshot'}</div>
<div class="title"><h1>Instruction budget</h1><span id="limit"></span></div>
<p id="hint"></p>
<div class="stats">
<div class="stat">Directory scopes<strong id="scopes"></strong></div>
<div class="stat" ><span id="change"></span><strong id="issues"></strong></div>
<div class="stat">Fully loaded<strong id="fit"></strong></div>
<div class="stat">Largest cut<strong id="lost"></strong></div>
</div>
<div class="tools">
<div class="tabs" role="group" aria-label="Filter by status">
<button data-filter="all" aria-pressed="true">All scopes</button>
<button data-filter="issues" aria-pressed="false">${result.compared ? 'Regressions' : 'Issues'}</button>
<button data-filter="cuts" aria-pressed="false">Cut or masked</button>
</div>
<input type="search" id="search" placeholder="Filter paths…" aria-label="Filter paths">
</div>
<div class="panel">
<div class="labels"><span>Path · expand for details</span><span>Status</span><span>Budget used</span><span>Cut bytes${result.compared ? ' (change)' : ''}</span></div>
<div id="items"></div>
</div>
<div class="foot"><div class="key">
<span><i class="inherited"></i>Inherited</span><span><i class="used"></i>Local</span><span><i class="cut"></i>Cut</span><span><i class="cap"></i>Limit</span>
</div><span id="shown" aria-live="polite"></span></div>
<p id="removed"></p>
</main>
<footer>Estimates Codex project file discovery for each directory. Expand a row to inspect its chain. <a href="https://github.com/abdallah-mosulhy/agents-md-impact">Source &amp; assumptions ↗</a></footer>
<script> (${setup.toString()})(${safe}) </script>
</html>`
}
