// End-to-end check in real Electron against a local OpenAI-compatible mock. Run: node tests/e2e.cjs (needs a display or xvfb-run).
const { _electron } = require(process.env.PW || 'playwright')
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')

const MODEL = 'mock-flash'
const sse = (res, objs) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); for (const o of objs) res.write(`data: ${JSON.stringify(o)}\n\n`); res.end('data: [DONE]\n\n') }
const text = (t) => t.match(/.{1,6}/gs).map((c) => ({ choices: [{ delta: { content: c } }] })).concat([{ choices: [{ delta: {}, finish_reason: 'stop' }] }])
const call = (name, args) => [{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args).slice(0, 8) } }] } }] }, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args).slice(8) } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }]
const seen = []
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => (body += d)); req.on('end', () => {
    if (req.headers.authorization !== 'Bearer test-key-123') { res.writeHead(401); return res.end('{}') }
    if (req.url === '/v1/models') { res.writeHead(200); return res.end(JSON.stringify({ data: [{ id: MODEL }, { id: 'deepseek-flash-other' }] })) }
    const j = JSON.parse(body); seen.push(j)
    assert.equal(j.model, MODEL) // never substituted
    const last = j.messages.at(-1)
    if (last.role === 'tool') return sse(res, text(`Result: ${last.content.slice(0, 60)}`))
    if (/trash/.test(last.content)) return sse(res, call('move_to_trash', { path: '~/Documents/juno-e2e.txt' }))
    if (/passwd/.test(last.content)) return sse(res, call('read_text_file', { path: '/etc/passwd' }))
    if (/time/.test(last.content)) return sse(res, call('current_time', {}))
    sse(res, text('Hello there, I am Juno.'))
  })
}).listen(0, '127.0.0.1', async () => {
  const port = server.address().port
  const app = await _electron.launch({ executablePath: require('electron'), args: ['.', '--no-sandbox', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'juno-'))}`] })
  try {
    const win = await app.firstWindow(); await win.waitForLoadState('domcontentloaded'); await win.waitForSelector('.composer')
    const J = (fn, ...a) => win.evaluate(fn, ...a)
    assert.equal(await J(() => typeof window.juno.chat.send), 'function')
    assert.equal(await J(() => typeof require), 'undefined', 'renderer must not have node')

    // unconfigured → clear error, no network
    let c = await J(() => window.juno.chat.create())
    const waitEvt = (type) => win.evaluate((t) => new Promise((r) => { const off = window.juno.chat.onEvent((e) => { if (e.type === t) { off(); r(e) } }) }), type)
    let p = waitEvt('error'); await J(([i]) => window.juno.chat.send(i, 'hi', 'text'), [c.id]); let ev = await p
    assert.equal(ev.code, 'not_configured'); console.log('ok not_configured:', ev.message)

    await J(async ([b, m]) => { await window.juno.settings.update({ ai: { baseUrl: b, model: m } }); await window.juno.ai.saveKey('test-key-123') }, [`http://127.0.0.1:${port}/v1`, MODEL])
    const t = await J(() => window.juno.ai.test()); assert.ok(t.ok, t.message); console.log('ok test:', t.message)
    await J(() => window.juno.settings.update({ ai: { model: 'deepseek-flash' } }))
    const bad = await J(() => window.juno.ai.test()); assert.ok(!bad.ok && bad.availableModels.length); console.log('ok model mismatch refused:', bad.message)
    await J(([m]) => window.juno.settings.update({ ai: { model: m } }), [MODEL])

    // streaming reply
    c = await J(() => window.juno.chat.create())
    const deltas = await win.evaluate(async (id) => new Promise((r) => { let s = ''; const off = window.juno.chat.onEvent((e) => { if (e.type === 'delta') s += e.text; if (e.type === 'done') { off(); r(s) } }); window.juno.chat.send(id, 'hello', 'text') }), c.id)
    assert.equal(deltas, 'Hello there, I am Juno.'); console.log('ok streaming:', deltas)

    // safe tool executes without a prompt
    const t2 = await win.evaluate(async (id) => new Promise((r) => { const ev = []; const off = window.juno.chat.onEvent((e) => { ev.push(e.type); if (e.type === 'done') { off(); r(ev) } }); window.juno.chat.send(id, 'what time is it', 'text') }), c.id)
    assert.ok(t2.includes('tool_start') && t2.includes('tool_end') && !t2.includes('tool_confirm')); console.log('ok safe tool:', t2.join(','))

    // destructive tool: confirmation required; deny keeps the file
    const f = path.join(os.homedir(), 'Documents', 'juno-e2e.txt')
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'keep me')
    const dn = await win.evaluate(async (id) => new Promise((r) => { const out = {}; const off = window.juno.chat.onEvent((e) => { if (e.type === 'tool_confirm') { out.confirm = e.confirm; window.juno.hands.confirm(e.confirm.id, 'deny') } if (e.type === 'tool_end') out.end = e; if (e.type === 'done') { off(); r(out) } }); window.juno.chat.send(id, 'trash it', 'text') }), c.id)
    assert.equal(dn.confirm.risk, 'destructive'); assert.equal(dn.end.ok, false); assert.ok(fs.existsSync(f)); console.log('ok destructive denied, file kept:', dn.end.summary)

    // path guard
    const pg = await win.evaluate(async (id) => new Promise((r) => { const off = window.juno.chat.onEvent((e) => { if (e.type === 'tool_end') { off(); r(e) } }); window.juno.chat.send(id, 'read passwd', 'text') }), c.id)
    assert.equal(pg.ok, false); console.log('ok path guard:', pg.summary)
    await new Promise((r) => setTimeout(r, 500))

    const hist = await J(() => window.juno.hands.history()); assert.ok(hist.length >= 3); console.log('ok action history:', hist.map((h) => `${h.tool}:${h.status}`).join(' '))
    const msgs = (await J(([i]) => window.juno.chat.get(i), [c.id])).messages; assert.ok(msgs.some((m) => m.role === 'tool')); console.log('ok persisted', msgs.length, 'messages')
    const lastBody = seen.at(-1); assert.ok(lastBody.messages[0].content.includes('You are Juno')); assert.ok(lastBody.tools.length >= 8)
    // memory CRUD + secrets never exposed
    const m = await J(() => window.juno.memory.add('Likes jazz', 'preference')); await J(([i]) => window.juno.memory.update(i, 'Loves jazz', 'preference'), [m.id])
    assert.equal((await J(() => window.juno.memory.list()))[0].text, 'Loves jazz'); await J(([i]) => window.juno.memory.remove(i), [m.id]); assert.equal((await J(() => window.juno.memory.list())).length, 0); console.log('ok memory crud')
    assert.ok(!JSON.stringify(await J(() => window.juno.ai.status())).includes('test-key')); console.log('ok key not exposed')
    await win.screenshot({ path: process.env.SHOT || '/tmp/e2e.png' })
    console.log('ALL PASSED')
  } finally { await app.close(); server.close(); fs.rmSync(path.join(os.homedir(), 'Documents', 'juno-e2e.txt'), { force: true }) }
})
