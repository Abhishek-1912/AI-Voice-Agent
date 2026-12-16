'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { TranscriptLine } from '@/lib/db/schema'

type Live = { pc: RTCPeerConnection; mic: MediaStream; callId?: number; timer?: ReturnType<typeof setInterval> }

export function TestCall({ callerId, leadId, use, number }: { callerId?: number; leadId?: number; use?: 'draft' | 'published'; number?: string }) {
  const [lines, setLines] = useState<TranscriptLine[]>([])
  const [status, setStatus] = useState('')
  const [state, setState] = useState<'idle' | 'connecting' | 'live' | 'ending'>('idle')
  const live = useRef<Live | null>(null)
  const audio = useRef<HTMLAudioElement>(null)

  async function api(body: object) {
    const response = await fetch('/api/live-call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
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

  // Leaving or closing the page releases the microphone and hangs up. The server saves the call either way.
  useEffect(() => {
    window.addEventListener('pagehide', hangUp)
    return () => {
      window.removeEventListener('pagehide', hangUp)
      hangUp()
    }
  }, [])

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
    let pc: RTCPeerConnection
    try {
      // Without this the call still works when the voice service can be reached directly.
      pc = new RTCPeerConnection(await api({ action: 'ice' }).catch(() => undefined))
    } catch {
      pc = new RTCPeerConnection()
    }
    live.current = { pc, mic }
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
        setTimeout(resolve, 5000)
      })
      const { callId, sdp, type } = await api({ action: 'offer', callerId, leadId, use, number, sdp: pc.localDescription!.sdp })
      live.current.callId = callId
      await pc.setRemoteDescription({ sdp, type })
      setState('live')
      setStatus('Connected. Just talk. You can interrupt after the opening.')
      live.current.timer = setInterval(async () => {
        try {
          const data = await api({ action: 'sync', callId })
          setLines(data.transcript)
          if (data.state === 'COMPLETED' || data.state === 'FAILED' || data.state === 'CANCELLED') end()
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
    const callId = live.current?.callId
    if (!callId) return
    hangUp()
    live.current = null
    setState('ending')
    setStatus('Saving summary...')
    try {
      await api({ action: 'end', callId })
      // The server writes the summary after the call; wait a little for it.
      for (let attempt = 0; attempt < 30; attempt++) {
        const data = await api({ action: 'sync', callId })
        setLines(data.transcript)
        if (data.done) {
          setStatus(`Saved in Calls. ${data.summary}`)
          setState('idle')
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
      setStatus('The call is saved. The summary will appear in Calls shortly.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Something went wrong')
    }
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
      <p className="text-xs text-muted-foreground">Earphones give the best result.</p>
      {lines.map((line, i) => (
        <p key={i} className="rounded-lg bg-muted px-3 py-2 text-sm">
          <strong className="font-medium">{line.speaker === 'AI' ? 'AI' : 'You'}:</strong> {line.text}
        </p>
      ))}
    </div>
  )
}
