import { useEffect, useRef, type MutableRefObject } from 'react'
import type { JunoState } from '@shared/types'

/** Where each state looks and how open the eyes are. look is -1..1 of the travel range; open is 0..1.2. */
const POSE: Record<JunoState, { x: number; y: number; open: number; follow: boolean }> = {
  idle: { x: 0, y: 0, open: 1, follow: true },
  listening: { x: 0, y: 0, open: 1.15, follow: false },
  thinking: { x: 0.55, y: -0.7, open: 0.85, follow: false },
  speaking: { x: 0, y: 0, open: 1, follow: true },
  working: { x: -0.35, y: 0.55, open: 0.7, follow: false },
  error: { x: 0, y: 0.3, open: 0.55, follow: false }
}

/**
 * Juno's face: two glowing eyes over the sphere. One rAF loop writes CSS variables, so React never re-renders for motion.
 * They follow the pointer when idle, blink on their own, and turn into happy arcs (^ ^) while Juno talks or when you hover.
 */
export function Eyes({ state, levelRef, reducedMotion }: { state: JunoState; levelRef: MutableRefObject<number>; reducedMotion: boolean }) {
  const el = useRef<HTMLDivElement>(null)
  const live = useRef({ state, reducedMotion })
  live.current = { state, reducedMotion }

  useEffect(() => {
    const face = el.current!
    const pointer = { x: 0, y: 0, at: 0 }
    const cur = { x: 0, y: 0, open: 1, happy: 0 }
    let blinkAt = performance.now() + 2500, blinkUntil = 0, hoverUntil = 0, raf = 0
    const onMove = (e: PointerEvent) => {
      const r = face.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2
      pointer.x = Math.max(-1, Math.min(1, (e.clientX - cx) / (window.innerWidth / 2)))
      pointer.y = Math.max(-1, Math.min(1, (e.clientY - cy) / (window.innerHeight / 2)))
      pointer.at = performance.now()
    }
    const onEnter = () => { hoverUntil = performance.now() + 1400 }
    window.addEventListener('pointermove', onMove)
    face.parentElement?.addEventListener('pointerenter', onEnter)

    const loop = (now: number) => {
      const { state: s, reducedMotion: rm } = live.current, pose = POSE[s]
      // Follow the pointer for a few seconds after it moves, then wander back to the middle.
      const fresh = now - pointer.at < 4000
      let tx = pose.follow && fresh ? pointer.x : pose.x, ty = pose.follow && fresh ? pointer.y : pose.y
      if (s === 'thinking' && !rm) tx += Math.sin(now / 700) * 0.25 // glancing around while it thinks
      if (now > blinkAt) { blinkUntil = now + 130; blinkAt = now + 2200 + Math.random() * 4200; if (Math.random() < 0.2) blinkAt = now + 320 } // sometimes a double blink
      const blinking = now < blinkUntil && s !== 'error'
      const happy = s === 'speaking' || now < hoverUntil ? 1 : 0
      const level = s === 'speaking' || s === 'listening' ? levelRef.current : 0
      const k = rm ? 1 : 0.14
      cur.x += (tx - cur.x) * k; cur.y += (ty - cur.y) * k
      cur.open += ((blinking ? 0.08 : pose.open + level * 0.18) - cur.open) * (blinking ? 0.6 : 0.2)
      cur.happy += (happy - cur.happy) * 0.18
      face.style.setProperty('--lx', cur.x.toFixed(3)); face.style.setProperty('--ly', cur.y.toFixed(3))
      face.style.setProperty('--open', cur.open.toFixed(3)); face.style.setProperty('--happy', cur.happy.toFixed(3))
      face.dataset.happy = String(cur.happy > 0.5)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('pointermove', onMove); face.parentElement?.removeEventListener('pointerenter', onEnter) }
  }, [levelRef])

  return <div className="eyes" ref={el} data-state={state} aria-hidden="true"><i /><i /></div>
}
