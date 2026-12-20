import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SSEParser, ToolCallAccumulator } from '../src/main/brain/sse.ts'
import { rankMemories } from '../src/main/memory/rank.ts'
import { guardPath, isBlocked } from '../src/main/hands/pathGuard.ts'

test('SSE parser handles events split across chunks', () => {
  const p = new SSEParser()
  assert.deepEqual(p.push('data: {"a":1}\n\ndata: {"b"'), ['{"a":1}'])
  assert.deepEqual(p.push(':2}\r\n\r\ndata: [DONE]\n\n'), ['{"b":2}', '[DONE]'])
})

test('tool call fragments are stitched by index', () => {
  const a = new ToolCallAccumulator()
  a.add([{ index: 0, id: 'c1', function: { name: 'open_', arguments: '{"na' } }])
  a.add([{ index: 0, function: { name: 'app', arguments: 'me":"Spotify"}' } }, { index: 1, id: 'c2', function: { name: 'current_time' } }])
  const r = a.result()
  assert.equal(r[0].name, 'open_app'); assert.equal(r[0].arguments, '{"name":"Spotify"}'); assert.equal(r[1].arguments, '{}')
})

const mem = (text: string, category: 'profile' | 'project' | 'other', age = 0) =>
  ({ id: text, text, category, source: 'user' as const, createdAt: 0, updatedAt: Date.now() - age * 86_400_000 })
test('memory ranking prefers overlap, always keeps profile, drops unrelated', () => {
  const ms = [mem('User is called Sam', 'profile'), mem('Working on the garden shed project', 'project'), mem('Likes jazz', 'other')]
  const out = rankMemories(ms, 'how is the shed project going', 5).map((m) => m.text)
  assert.equal(out[0], 'Working on the garden shed project')
  assert.ok(out.includes('User is called Sam')); assert.ok(!out.includes('Likes jazz'))
})

test('path guard confines to roots and blocks secrets', () => {
  const roots = ['/home/u/Documents']
  assert.equal(guardPath('notes/a.txt', roots, '/home/u'), '/home/u/Documents/notes/a.txt')
  assert.throws(() => guardPath('../.ssh/id_rsa', roots, '/home/u'))
  assert.throws(() => guardPath('/etc/passwd', roots, '/home/u'))
  assert.throws(() => guardPath('~/Documents/.env', roots, '/home/u'))
  assert.ok(isBlocked('/home/u/Documents/server.pem'))
})

import { chunkForSynthesis, cleanForSpeech } from '../src/renderer/src/voice/text.ts'
import { mimeFor, resolveAsset } from '../src/main/assets.ts'

test('speech text is cleaned and chunked under the model limit', () => {
  assert.equal(cleanForSpeech('**Hi** there, see https://x.com/a `code` 😀'), 'Hi there, see link code')
  const long = 'word, '.repeat(120)
  const chunks = chunkForSynthesis(long.trim(), 260)
  assert.ok(chunks.length > 2 && chunks.every((c) => c.length <= 262)); assert.equal(chunkForSynthesis('short one', 70).length, 1)
})

test('app protocol only serves files inside the renderer folder', () => {
  const root = '/app/out/renderer'
  assert.equal(resolveAsset(root, '/'), '/app/out/renderer/index.html')
  assert.equal(resolveAsset(root, '/assets/a.wasm'), '/app/out/renderer/assets/a.wasm')
  assert.equal(resolveAsset(root, '/../main/index.js'), null)
  assert.equal(resolveAsset(root, '/%2e%2e/%2e%2e/etc/passwd'), null)
  assert.equal(mimeFor('x.wasm'), 'application/wasm'); assert.equal(mimeFor('y.mjs'), 'text/javascript')
})

import { matchApp } from '../src/main/hands/appMatch.ts'
const WIN = ['Sticky Notes', 'Notepad', 'Microsoft OneNote', 'Calculator', 'Spotify', 'Google Chrome', 'Microsoft Edge', 'Visual Studio Code', 'Word', 'Microsoft Teams', 'Camera'].map((name) => ({ name, id: name }))
test('app matching resolves natural names and refuses to guess', () => {
  const pick = (q: string) => { const m = matchApp(q, WIN); return m.kind === 'one' ? m.app.name : m.kind }
  assert.equal(pick('spotify'), 'Spotify'); assert.equal(pick('chrome'), 'Google Chrome'); assert.equal(pick('vs code'), 'none')
  assert.equal(pick('code'), 'Visual Studio Code'); assert.equal(pick('calc'), 'Calculator'); assert.equal(pick('notepad'), 'Notepad')
  assert.equal(pick('Windows Notes'), 'Sticky Notes'); assert.equal(pick('teams'), 'Microsoft Teams'); assert.equal(pick('photoshop'), 'none')
  const amb = matchApp('notes', [...WIN, { name: 'Apple Notes', id: 'n' }]); assert.equal(amb.kind, 'ambiguous')
})
