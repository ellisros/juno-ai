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
