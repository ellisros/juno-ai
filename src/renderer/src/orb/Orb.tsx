import { useEffect, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import type { JunoState } from '@shared/types'
import { fragment, ringFragment, vertex } from './shaders'
import { Eyes } from './Eyes'

interface Props {
  state: JunoState
  /** 0..1 live level: microphone while listening, speech envelope while speaking. */
  levelRef: MutableRefObject<number>
  glow: number
  reducedMotion: boolean
}

type Targets = { think: number; listen: number; work: number; error: number }
const TARGETS: Record<JunoState, Targets> = {
  idle: { think: 0, listen: 0, work: 0, error: 0 },
  listening: { think: 0, listen: 1, work: 0, error: 0 },
  thinking: { think: 1, listen: 0, work: 0, error: 0 },
  speaking: { think: 0.1, listen: 0, work: 0, error: 0 },
  working: { think: 0.35, listen: 0, work: 1, error: 0 },
  error: { think: 0, listen: 0, work: 0, error: 1 }
}

/** The character. A single shader sphere; everything else (halo, listening rings) is cheap DOM driven from the same loop. */
export function Orb({ state, levelRef, glow, reducedMotion }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const halo = useRef<HTMLDivElement>(null)
  const rings = useRef<HTMLDivElement>(null)
  const live = useRef({ state, glow, reducedMotion })
  live.current = { state, glow, reducedMotion }
  const fallback = useRef(false)

  useEffect(() => {
    const el = host.current!
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
    } catch { fallback.current = true; el.classList.add('orb-fallback'); return }
    renderer.setClearColor(0x000000, 0)
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const cam = new THREE.OrthographicCamera(-1.32, 1.32, 1.32, -1.32, 0.1, 10)
    cam.position.z = 4

    const u = {
      uTime: { value: 0 }, uThink: { value: 0 }, uEnergy: { value: 0 }, uListen: { value: 0 },
      uWork: { value: 0 }, uError: { value: 0 }, uGlow: { value: 0.7 }, uMotion: { value: 1 }
    }
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: fragment }))
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.14, 1.155, 160),
      new THREE.ShaderMaterial({ uniforms: u, vertexShader: vertex, fragmentShader: ringFragment, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    )
    scene.add(sphere, ring)

    const resize = () => {
      const { width, height } = el.getBoundingClientRect()
      const px = Math.max(1, Math.round(Math.min(width, height)))
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(px, px, false)
      Object.assign(renderer.domElement.style, { width: '100%', height: '100%' })
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    const k = { think: 0, listen: 0, work: 0, error: 0, energy: 0, shake: 0 }
    let last = performance.now(), time = 0, raf = 0, prevState: JunoState = live.current.state
    const ease = (cur: number, to: number, rate: number, dt: number) => cur + (to - cur) * (1 - Math.exp(-rate * dt))

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      const { state: st, glow: g, reducedMotion: rm } = live.current
      const tg = TARGETS[st]
      const motion = rm ? 0.25 : 1
      time += dt * motion
      if (st === 'error' && prevState !== 'error') k.shake = 1
      prevState = st

      k.think = ease(k.think, tg.think, 2.2, dt)
      k.listen = ease(k.listen, tg.listen, 4, dt)
      k.work = ease(k.work, tg.work, 3, dt)
      k.error = ease(k.error, tg.error, 2.5, dt)
      const lv = (st === 'listening' || st === 'speaking') ? levelRef.current : 0
      k.energy = ease(k.energy, lv, lv > k.energy ? 18 : 6, dt) // fast attack, gentle release
      k.shake = ease(k.shake, 0, 3, dt)

      u.uTime.value = time; u.uThink.value = k.think; u.uListen.value = k.listen; u.uWork.value = k.work
      u.uError.value = k.error; u.uEnergy.value = k.energy; u.uGlow.value = g; u.uMotion.value = motion

      // Float + sway. Speaking squashes and stretches with the voice.
      const bob = Math.sin(time * 0.9) * 0.028 * (1 - 0.5 * k.error)
      sphere.position.y = bob
      sphere.rotation.y = Math.sin(time * 0.35) * 0.12
      sphere.rotation.x = Math.sin(time * 0.27 + 1.3) * 0.05
      sphere.rotation.z = Math.sin(time * 70) * 0.012 * k.shake
      const pulse = 1 + k.energy * (st === 'listening' ? 0.07 : 0.045) + k.think * Math.sin(time * 2.2) * 0.012
      sphere.scale.set(pulse * (1 - k.energy * 0.012), pulse * (1 + k.energy * 0.02), pulse)
      ring.position.y = bob; ring.rotation.z = 0
      ring.visible = k.work > 0.01

      renderer.render(scene, cam)

      if (halo.current) {
        const a = (0.30 + 0.35 * g) * (1 + 0.5 * k.energy + 0.25 * k.think)
        halo.current.style.opacity = String(Math.min(1, a))
        halo.current.style.transform = `translateY(${bob * 18}%) scale(${1 + k.energy * 0.12})`
        halo.current.style.setProperty('--hue', k.error > 0.5 ? 'rgba(255,110,130,.55)' : k.think > 0.5 ? 'rgba(130,100,255,.55)' : 'rgba(60,130,255,.55)')
      }
      if (rings.current) {
        const r = rings.current.children
        for (let i = 0; i < r.length; i++) {
          const el2 = r[i] as HTMLElement
          const ph = (time * 0.55 + i * 0.5) % 1
          el2.style.opacity = String(k.listen * (1 - ph) * (0.18 + k.energy * 0.9))
          el2.style.transform = `scale(${1.02 + ph * 0.34 + k.energy * 0.1})`
        }
      }
    }
    raf = requestAnimationFrame(frame)
    const vis = () => { if (document.hidden) cancelAnimationFrame(raf); else { last = performance.now(); raf = requestAnimationFrame(frame) } }
    document.addEventListener('visibilitychange', vis)

    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis)
      sphere.geometry.dispose(); (sphere.material as THREE.Material).dispose(); ring.geometry.dispose(); (ring.material as THREE.Material).dispose()
      renderer.dispose(); renderer.domElement.remove()
    }
  }, [levelRef])

  return (
    <div className="orb" data-state={state} aria-hidden="true">
      <div className="orb-halo" ref={halo} />
      <div className="orb-rings" ref={rings}><i /><i /><i /></div>
      <div className="orb-canvas" ref={host} />
      <Eyes state={state} levelRef={levelRef} reducedMotion={reducedMotion} />
    </div>
  )
}
