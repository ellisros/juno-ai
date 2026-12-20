// A tiny MCP server used by the tests: one "echo" tool.
import { createInterface } from 'node:readline'
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n')
process.stdout.write('not json, a stray log line\n')
createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l)
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } } })
  else if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: m.params?.cursor ? { tools: [{ name: 'boom', inputSchema: { type: 'object' } }] } : { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }], nextCursor: 'p2' } })
  else if (m.method === 'tools/call') send({ jsonrpc: '2.0', id: m.id, result: m.params.name === 'echo' ? { content: [{ type: 'text', text: `echo: ${m.params.arguments.text}` }, { type: 'image', data: 'xx' }] } : { content: [{ type: 'text', text: 'bad' }], isError: true } })
})
