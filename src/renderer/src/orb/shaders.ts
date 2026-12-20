export const vertex = /* glsl */ `
varying vec3 vP;
varying vec3 vN;
void main() {
  vP = position;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

// Recreates the concept render: navy glass sphere, a folded S-curve of light (soft pale-blue lobe
// on the left, cyan sheet at the bottom, a crisp violet glint on the upper right) and a blue rim.
export const fragment = /* glsl */ `
precision highp float;
varying vec3 vP;
varying vec3 vN;
uniform float uTime, uThink, uEnergy, uListen, uWork, uError, uGlow, uMotion;

float hash(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void main() {
  vec3 p = normalize(vP);
  vec3 n = normalize(vN);
  float ndv = clamp(n.z, 0.0, 1.0);
  float t = uTime;

  // Organic drift: noise bends the fold line; thinking bends it harder.
  float drift = (noise(p * 1.7 + vec3(0.0, 0.0, t * 0.12 + uThink * t * 0.25)) - 0.5);
  float wobble = drift * (0.10 + 0.34 * uThink) * uMotion
               + sin(p.x * 3.2 + t * 0.55) * (0.025 + 0.03 * uThink) * uMotion
               + uEnergy * 0.07 * sin(p.x * 8.0 - t * 5.5) * uMotion;
  float calm = 1.0 - 0.55 * uError; // errors settle the sheet down

  // The fold line, fitted to the reference: dips low-left, then climbs steeply to the upper right.
  float x = p.x;
  float curve = -0.36 + 0.90 * pow(clamp((x + 0.40) / 1.35, 0.0, 1.0), 1.7)
              + 0.28 * smoothstep(-0.40, -1.0, x) + wobble * calm;
  float s = p.y - curve;

  // Which side glows flips as the fold turns over: above the line on the left, below it on the right.
  // Two separate fields are cross-faded (never multiplied by a sign) so no seam appears at the turn.
  float w = smoothstep(-0.10, 0.50, x);
  float soft = mix(0.80, 1.0, uGlow);
  float upA = max(s, 0.0), dnB = max(-s, 0.0);
  float fieldA = smoothstep(-0.035, 0.03, s) * exp(-upA * 1.8);
  float fieldB = smoothstep(-0.035, 0.03, -s) * exp(-dnB * 2.7);
  float fall = mix(fieldA, fieldB, w);
  float reach = mix(upA, dnB, w);

  // Base glass: near-black navy, blue-violet haze only toward the top rim.
  vec3 navy = vec3(0.010, 0.026, 0.100);
  vec3 col = mix(navy, vec3(0.09, 0.15, 0.62), smoothstep(0.35, 1.0, p.y) * 0.65);
  col += vec3(0.28, 0.10, 0.75) * smoothstep(0.5, 1.0, p.y) * smoothstep(-0.1, 0.9, x) * 0.22;

  // Light sheet: pale cyan at the edge, easing through sky blue to deep blue.
  vec3 edgeCol = vec3(0.60, 0.97, 0.99);
  vec3 midCol  = vec3(0.40, 0.72, 1.00);
  vec3 farCol  = vec3(0.12, 0.26, 0.84);
  vec3 sheet = mix(midCol, edgeCol, smoothstep(0.35, 0.95, fall));
  sheet = mix(farCol, sheet, smoothstep(0.08, 0.5, fall));
  float lobe = mix(1.0, 0.82, w);
  col = mix(col, sheet, clamp(fall * 1.3 * soft * lobe, 0.0, 1.0));
  // Light leaks a little past the edge so it reads as glow rather than a cut-out.
  col += edgeCol * exp(-abs(s) * 30.0) * 0.22 * (1.0 - clamp(fall * 2.0, 0.0, 1.0));
  col += vec3(0.5, 0.85, 1.0) * exp(-abs(s) * 75.0) * (1.0 - w) * 0.30;

  // Violet glint along the upper-right part of the fold.
  float glint = exp(-abs(s) * 52.0) * smoothstep(0.25, 0.75, x) * smoothstep(0.98, 0.78, x);
  col += vec3(0.58, 0.30, 1.0) * glint * 1.15;

  // Thinking: a slow violet current runs through the glass.
  float flow = noise(p * 3.0 + vec3(t * 0.5, -t * 0.35, t * 0.2));
  col = mix(col, col * vec3(1.05, 0.8, 1.35) + vec3(0.12, 0.05, 0.28) * flow, uThink * 0.55);

  // Rim light: blue everywhere, a touch brighter on the upper left like the reference.
  float fres = pow(1.0 - ndv, 2.6);
  float key = 0.55 + 0.45 * dot(normalize(n.xy + 1e-4), normalize(vec2(-0.55, 0.8)));
  vec3 rim = mix(vec3(0.20, 0.34, 1.0), vec3(0.42, 0.78, 1.0), key * 0.6);
  col += rim * fres * (0.95 + 0.7 * uListen + 0.8 * uEnergy) * (0.55 + 0.6 * uGlow);
  col *= 1.0 - 0.28 * pow(1.0 - ndv, 1.2) * (1.0 - fres); // soft inner falloff toward the edge

  col *= 1.0 + 0.22 * uEnergy + 0.08 * uWork;

  // Error: drain the cyan toward a muted coral. Calm, not alarming.
  float lum = dot(col, vec3(0.3, 0.55, 0.15));
  col = mix(col, vec3(1.0, 0.42, 0.50) * (0.15 + lum * 1.1), 0.34 * uError);

  gl_FragColor = vec4(col, 1.0);
}`

// Thin arc that circles the sphere while Juno is working.
export const ringFragment = /* glsl */ `
precision highp float;
varying vec3 vP;
uniform float uTime, uWork;
void main() {
  float a = atan(vP.y, vP.x);
  float head = mod(uTime * 2.4, 6.2831853) - 3.1415926;
  float diff = mod(a - head + 3.1415926, 6.2831853) - 3.1415926; // negative = behind the head
  float tail = smoothstep(-2.4, 0.0, diff) * step(diff, 0.0);
  float dot_ = smoothstep(0.12, 0.0, abs(diff));
  float alpha = (tail * 0.55 + dot_ * 0.9) * uWork;
  gl_FragColor = vec4(mix(vec3(0.35, 0.65, 1.0), vec3(0.65, 1.0, 1.0), dot_), alpha);
}`
