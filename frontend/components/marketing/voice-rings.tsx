'use client'

import { useCanvas, type Scene } from './use-canvas'

// Fixed starting points, as fractions of the width and height, so the pattern is the same on every visit.
const dots = Array.from({ length: 34 }, (_, i) => ({
  x: (i * 0.6180339) % 1,
  y: (i * 0.7548776) % 1,
  phase: i * 2.4,
}))
const rings = 6
const linkWithin = 150

function draw({ context, width, height, seconds, colour }: Scene) {
  const blue = colour('--primary')
  const teal = colour('--signal')
  // Rings start behind the sample call, which is on the right on wide screens.
  const cx = width >= 1024 ? width * 0.7 : width / 2
  const cy = height * 0.5
  context.strokeStyle = blue
  context.lineWidth = 1.5
  for (let r = 0; r < rings; r++) {
    const grown = (seconds * 0.12 + r / rings) % 1
    context.globalAlpha = (1 - grown) * 0.4
    context.beginPath()
    context.arc(cx, cy, 90 + grown * 560, 0, Math.PI * 2)
    context.stroke()
  }

  const points = dots.map((d) => ({
    x: d.x * width + Math.sin(seconds * 0.4 + d.phase) * 16,
    y: d.y * height + Math.cos(seconds * 0.35 + d.phase) * 16,
  }))
  context.strokeStyle = teal
  context.fillStyle = teal
  context.lineWidth = 1
  points.forEach((a, i) => {
    for (const b of points.slice(i + 1)) {
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      if (distance >= linkWithin) continue
      context.globalAlpha = (1 - distance / linkWithin) * 0.35
      context.beginPath()
      context.moveTo(a.x, a.y)
      context.lineTo(b.x, b.y)
      context.stroke()
    }
    context.globalAlpha = 0.55
    context.beginPath()
    context.arc(a.x, a.y, 2.2, 0, Math.PI * 2)
    context.fill()
  })
}

/** Rings spreading out from a voice, with linked dots drifting around them. Decoration only. */
export function VoiceRings({ className }: { className?: string }) {
  const ref = useCanvas(draw)
  return <canvas ref={ref} aria-hidden="true" className={className} />
}
