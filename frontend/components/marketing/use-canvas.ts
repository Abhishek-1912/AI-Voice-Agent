'use client'

import { useEffect, useRef } from 'react'

export type Scene = {
  context: CanvasRenderingContext2D
  width: number
  height: number
  seconds: number
  /** A theme colour, such as --primary, as it is right now. */
  colour: (name: string) => string
}

/**
 * Keeps a decorative canvas drawn and moving. It rests while off screen, stands still for reduced motion,
 * and draws again when the size or dark mode changes. `draw` must not change between renders.
 */
export function useCanvas(draw: (scene: Scene) => void) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let visible = true

    function loop(time: number) {
      if (!canvas || !context) return
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const ratio = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)
      const style = getComputedStyle(canvas)
      draw({
        context,
        width,
        height,
        seconds: still.matches ? 1 : time / 1000,
        colour: (name) => style.getPropertyValue(name).trim(),
      })
      frame = visible && !still.matches ? requestAnimationFrame(loop) : 0
    }
    function restart() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(loop)
    }

    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) restart()
    })
    const resized = new ResizeObserver(restart)
    // Dark mode is a class on <html>, so a still picture is drawn again when it changes.
    const themed = new MutationObserver(restart)
    seen.observe(canvas)
    resized.observe(canvas)
    themed.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    still.addEventListener('change', restart)

    return () => {
      cancelAnimationFrame(frame)
      seen.disconnect()
      resized.disconnect()
      themed.disconnect()
      still.removeEventListener('change', restart)
    }
  }, [draw])

  return ref
}
