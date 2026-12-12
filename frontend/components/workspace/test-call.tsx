'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { TranscriptLine } from '@/lib/db/schema'

type Live = { pc: RTCPeerConnection; mic: MediaStream; sessionId: string; timer?: ReturnType<typeof setInterval> }

export function TestCall({ callerId, leadId }: { callerId: number; leadId?: number }) {
  const [lines, setLines] = useState<TranscriptLine[]>([])
  const [status, setStatus] = useState('')
  const [state, setState] = useState<'idle' | 'connecting' | 'live' | 'ending'>('idle')
  const live = useRef<Live | null>(null)
  const audio = useRef<HTMLAudioElement>(null)

  async function api(body: object) {
    const response = await fetch('/api/live-call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callerId, sessionId: live.current?.sessionId, ...body }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error)
    return data
  }

  function hangUp() {
    clearInterval(live.current?.timer)
    live.current?.mic.getTracks().forEach((track) => track.stop())
    live.current?.pc.close()
  }

  // Leaving the page must release the microphone.
  useEffect(() => hangUp, [])

  async function start() {
    setState('connecting')
    setStatus('Connecting...')
    setLines([])
    let mic: MediaStream
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      setStatus('Allow the microphone for this page, then try again.')
      setState('idle')
      return
    }
    const pc = new RTCPeerConnection()
    live.current = { pc, mic, sessionId: crypto.randomUUID() }
    try {
      mic.getTracks().forEach((track) => pc.addTrack(track, mic))
      pc.ontrack = (event) => {
        if (!audio.current) return
        audio.current.srcObject = event.streams[0] ?? new MediaStream([event.track])
        audio.current.play().catch(() => setStatus('Click anywhere to hear the AI.'))
      }
      await pc.setLocalDescription(await pc.createOffer())
      // Send one complete offer, after the browser has found its addresses.
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === 'complete') return resolve()
        const done = () => pc.iceGatheringState === 'complete' && resolve()
        pc.addEventListener('icegatheringstatechange', done)
        setTimeout(resolve, 3000)
      })
      const answer = await api({ action: 'offer', leadId, sdp: pc.localDescription!.sdp })
      await pc.setRemoteDescription(answer)
      setState('live')
      setStatus('Connected. Just talk. You can interrupt.')
      live.current.timer = setInterval(async () => {
        try {
          const data = await api({ action: 'sync' })
          setLines(data.transcript)
          if (data.done) end()
        } catch {
          // The next tick tries again.
        }
      }, 1500)
    } catch (error) {
      hangUp()
      live.current = null
      setState('idle')
      setStatus(error instanceof Error ? error.message : 'Could not start the call')
    }
  }

  async function end() {
    if (!live.current) return
    hangUp()
    setState('ending')
    setStatus('Saving summary...')
    try {
      const data = await api({ action: 'end' })
      setStatus(`Saved in Calls. ${data.summary}`)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Something went wrong')
    }
    live.current = null
    setState('idle')
  }

  return (
    <div className="flex flex-col gap-3 border-t border-border p-5">
      <audio ref={audio} autoPlay />
      <div className="flex flex-wrap items-center gap-2">
        {state === 'live' ? (
          <Button type="button" size="lg" onClick={end}>
            End call
          </Button>
        ) : (
          <Button type="button" variant="outline" size="lg" disabled={state !== 'idle'} onClick={start}>
            Start test call
          </Button>
        )}
        <span role="status" className="text-sm text-muted-foreground">
          {status}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">The test uses what you last saved. Earphones give the best result.</p>
      {lines.map((line, i) => (
        <p key={i} className="rounded-lg bg-muted px-3 py-2 text-sm">
          <strong className="font-medium">{line.speaker === 'AI' ? 'AI' : 'You'}:</strong> {line.text}
        </p>
      ))}
    </div>
  )
}
