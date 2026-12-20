import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createSocket } from 'node:dgram'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { htmlToText, isPrivateAddress, parseDuckDuckGo } from '../src/main/hands/net.ts'
import { browserCommand, searchUrl } from '../src/main/hands/browserLaunch.ts'
import { matchLights, parseColor, rgbToHsv, udpRequest, wizPilot } from '../src/main/integrations/lightsCore.ts'
import { authorizeUrl, controlRequest, pickDevice, pkce, SpotifyClient } from '../src/main/integrations/spotifyCore.ts'

test('private addresses are refused, public ones are not', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.20.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '0.0.0.0']) assert.ok(isPrivateAddress(ip), ip)
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700::1111']) assert.ok(!isPrivateAddress(ip), ip)
})

test('html → text drops scripts and decodes entities; duckduckgo results parse and skip ads', () => {
  const t = htmlToText('<html><title>Hi &amp; bye</title><script>evil()</script><nav>menu</nav><p>One&nbsp;two</p><p>Three</p>')
  assert.equal(t.title, 'Hi & bye'); assert.equal(t.text, 'One two\nThree')
  const hits = parseDuckDuckGo(`<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa&rut=x">Example <b>A</b></a><a class="result__snippet" href="x">About <b>a</b> thing</a>
    <a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Ad</a><a class="result__snippet">ad</a>`)
  assert.deepEqual(hits, [{ title: 'Example A', url: 'https://example.com/a', snippet: 'About a thing' }])
})

test('browser launch uses the browser binary directly with the url as one argument, and falls back when missing', () => {
  const env = { ProgramFiles: 'C:\\Program Files' }
  const u = searchUrl('cats & dogs "x"', 'google')
  assert.equal(u, 'https://www.google.com/search?q=cats%20%26%20dogs%20%22x%22')
  const c = browserCommand('firefox', u, 'win32', env, () => true)
  assert.deepEqual(c?.args, ['-new-tab', u]); assert.ok(c!.cmd.endsWith('firefox.exe'))
  assert.equal(browserCommand('firefox', u, 'win32', env, () => false), null)
  assert.deepEqual(browserCommand('firefox', u, 'darwin'), { cmd: 'open', args: ['-a', 'Firefox', u] })
  assert.equal(browserCommand('default', u), null)
})

test('light colours, targets and WiZ params', () => {
  assert.deepEqual(parseColor('red').rgb, [255, 32, 32]); assert.equal(parseColor('warm').kelvin, 2700); assert.equal(parseColor('3000K').kelvin, 3000); assert.deepEqual(parseColor('#00ff00').rgb, [0, 255, 0])
  assert.throws(() => parseColor('blurple'))
  assert.equal(Math.round(rgbToHsv([0, 0, 255]).h), 240)
  const ls = [{ id: 'a', name: 'Desk lamp' }, { id: 'b', name: 'Living room light' }, { id: 'c', name: 'Living room strip' }]
  assert.equal(matchLights('all', ls).length, 3); assert.deepEqual(matchLights('the desk lamp', ls).map((l) => l.id), ['a']); assert.deepEqual(matchLights('living room', ls).map((l) => l.id), ['b', 'c']); assert.equal(matchLights('kitchen', ls).length, 0)
  assert.deepEqual(wizPilot({ on: true, brightness: 3, kelvin: 9000 }), { state: true, dimming: 10, temp: 6500 })
  assert.deepEqual(wizPilot({ rgb: [1, 2, 3] }), { r: 1, g: 2, b: 3 })
})

test('udpRequest talks to a (fake) WiZ bulb', async () => {
  const bulb = createSocket('udp4')
  bulb.on('message', (m, r) => { const q = JSON.parse(m.toString()); bulb.send(JSON.stringify({ method: q.method, result: { mac: 'a8bb5001abcd', state: true, dimming: 40 } }), r.port, r.address) })
  await new Promise<void>((r) => bulb.bind(0, '127.0.0.1', r))
  const [res] = await udpRequest('127.0.0.1', bulb.address().port, { method: 'getPilot', params: {} })
  bulb.close()
  assert.equal(res.json.result.dimming, 40); assert.equal(res.from, '127.0.0.1')
})

test('spotify: PKCE, request mapping, device choice', () => {
  const p = pkce()
  assert.equal(p.challenge, createHash('sha256').update(p.verifier).digest('base64url'))
  const u = new URL(authorizeUrl('cid', p.challenge, p.state))
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256'); assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:43817/callback')
  assert.equal(controlRequest('volume', 140).path, '/me/player/volume?volume_percent=100'); assert.equal(controlRequest('next').method, 'POST')
  assert.equal(pickDevice([{ id: 'p', name: 'Phone', type: 'Smartphone', is_active: false }, { id: 'c', name: 'PC', type: 'Computer', is_active: false }])?.id, 'c')
  assert.equal(pickDevice([{ id: null, name: 'x', type: 'Computer', is_active: true }]), undefined)
})

test('spotify client: refresh, search, wake a device, premium error (against a mock API)', async () => {
  const log: string[] = []
  let devices: unknown[] = []
  const srv = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c)).on('end', () => {
      log.push(`${req.method} ${req.url}`)
      const json = (code: number, o?: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(o ? JSON.stringify(o) : '') }
      if (req.url === '/api/token') { assert.match(body, /grant_type=refresh_token/); return json(200, { access_token: 'AT', expires_in: 3600 }) }
      assert.equal(req.headers.authorization, 'Bearer AT')
      if (req.url?.startsWith('/v1/search')) return json(200, { tracks: { items: [{ uri: 'spotify:track:1', name: 'Song', artists: [{ name: 'Band' }] }] } })
      if (req.url === '/v1/me/player/devices') return json(200, { devices })
      if (req.url?.startsWith('/v1/me/player/play')) return json(req.url.includes('device_id=d1') ? 204 : 404, { error: { reason: 'NO_ACTIVE_DEVICE', message: 'x' } })
      if (req.url === '/v1/me/player/pause') return json(403, { error: { reason: 'PREMIUM_REQUIRED', message: 'x' } })
      json(404, {})
    })
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`
  let refresh: string | null = 'R'
  const c = new SpotifyClient({ clientId: () => 'cid', getRefresh: () => refresh, setRefresh: (t) => { refresh = t }, apiBase: `${base}/v1`, accountsBase: base })
  const hit = await c.find('song', 'track')
  assert.deepEqual(hit, { uri: 'spotify:track:1', name: 'Song', by: 'Band' })
  devices = [{ id: 'd1', name: 'PC', type: 'Computer', is_active: false }]
  let launched = false
  await c.withDevice((d) => c.call('PUT', `/me/player/play?device_id=${d}`, { uris: [hit.uri] }), async () => { launched = true })
  assert.ok(!launched, 'does not launch the app when a device already exists')
  assert.ok(log.some((l) => l === 'PUT /v1/me/player/play?device_id=d1'))
  await assert.rejects(c.call('PUT', '/me/player/pause'), /Premium/)
  srv.close()
})

test('rss, youtube id, mailto, ics and runnable-file guard', async () => {
  const { parseRss, firstYoutubeId } = await import('../src/main/hands/net.ts')
  const { mailto, buildIcs, mapsDirections } = await import('../src/main/hands/browserLaunch.ts')
  const { isRunnable } = await import('../src/main/hands/pathGuard.ts')
  const items = parseRss('<rss><item><title><![CDATA[Big &amp; news]]></title><source url="x">BBC</source><pubDate>Mon</pubDate><link>l</link></item><item><title>Two</title></item></rss>')
  assert.deepEqual(items[0], { title: 'Big & news', source: 'BBC', date: 'Mon', link: 'l' }); assert.equal(items.length, 2)
  assert.equal(firstYoutubeId('x "videoId":"dQw4w9WgXcQ" y "videoId":"aaaaaaaaaaa"'), 'dQw4w9WgXcQ'); assert.equal(firstYoutubeId('nothing'), null)
  assert.equal(mailto(['a@b.co'], 'Hi & bye', 'line1\nline2'), 'mailto:a%40b.co?subject=Hi%20%26%20bye&body=line1%0Aline2')
  assert.match(mapsDirections('Paris, France', undefined, 'transit'), /destination=Paris%2C%20France&travelmode=transit/)
  const ics = buildIcs({ title: 'Lunch, with Sam; ok', start: new Date(2026, 2, 4, 15, 30), minutes: 90, location: 'Café' }, 'u1', new Date(2026, 0, 1))
  assert.match(ics, /DTSTART:20260304T153000\r\nDTEND:20260304T170000\r\n/); assert.match(ics, /SUMMARY:Lunch\\, with Sam\\; ok/)
  for (const f of ['a.exe', 'x.BAT', 'run.ps1', 'z.lnk', 'a.dmg']) assert.ok(isRunnable(f), f)
  for (const f of ['a.pdf', 'notes.md', 'photo.jpg', 'exe']) assert.ok(!isRunnable(f), f)
})

test('mcp client: handshake, paginated tools, calls, errors (against a fake stdio server)', async () => {
  const { McpClient, mcpToolName } = await import('../src/main/mcp/client.ts')
  const c = new McpClient(process.execPath, [new URL('./fixtures-mcp-server.mjs', import.meta.url).pathname])
  await c.start(5000)
  assert.deepEqual((await c.listTools()).map((t) => t.name), ['echo', 'boom'])
  assert.deepEqual(await c.callTool('echo', { text: 'hi' }), { text: 'echo: hi\n[image omitted]', isError: false })
  assert.equal((await c.callTool('boom', {})).isError, true)
  c.stop()
  await assert.rejects(c.callTool('echo', { text: 'x' }), /not running/)
  assert.equal(mcpToolName('git-hub', 'create issue!'), 'mcp_git-hub_create_issue_')
})
