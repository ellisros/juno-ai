// Renders resources/icon.png: a navy sphere with a cyan sheet, echoing Juno's look. Run: node scripts/make-icon.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
const N = 256, px = Buffer.alloc(N * N * 4)
const mix = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t))
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const u = (x + 0.5) / N * 2 - 1, v = 1 - (y + 0.5) / N * 2, r = Math.hypot(u, v) / 0.9, i = (y * N + x) * 4
  if (r > 1) continue
  const z = Math.sqrt(1 - r * r), rim = Math.pow(1 - z, 2.2)
  const curve = -0.15 + 0.5 * Math.pow(Math.max(0, (u + 0.2) / 1.1), 1.6) * (u > -0.2 ? 1 : 0) - 0.12 * Math.exp(-Math.pow((u + 0.05) * 2.2, 2))
  const s = v - curve
  const sheet = s < 0 ? Math.exp(s * 7) : 0, lobe = s > 0 ? Math.exp(-Math.pow((u + 0.3) * 1.8, 2) - Math.pow((v - 0.05) * 2.2, 2)) * 0.85 : 0
  const glow = sheet * 0.95 + lobe
  const R = mix(8, 140, glow) + rim * 40, G = mix(14, 235, glow) + rim * 60, B = mix(40, 250, glow * 0.8) + rim * 200 + 30
  const a = Math.min(1, (1 - r) * 90)
  px[i] = Math.min(255, R); px[i + 1] = Math.min(255, G); px[i + 2] = Math.min(255, B); px[i + 3] = 255 * a
}
const raw = Buffer.alloc((N * 4 + 1) * N)
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4) }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]) }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6
writeFileSync('resources/icon.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
