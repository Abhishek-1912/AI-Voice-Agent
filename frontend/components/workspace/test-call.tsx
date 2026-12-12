'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

type Line = { role: 'user' | 'assistant'; content: string }

export function TestCall({ callerId, leadId }: { callerId: number; leadId?: number }) {
  const [lines, setLines] = useState<Line[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const player = useRef<HTMLAudioElement | null>(null)
  const sessionId = useRef('')

  async function send(history: Line[], extra: { audio?: string; mime?: string } = {}) {
    setBusy(true)
    setStatus('Thinking...')
    try {
      const response = await fetch('/api/test-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callerId, leadId, sessionId: sessionId.current, history, ...extra }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      const heard: Line[] = data.heard ? [{ role: 'user', content: data.heard }] : []
      setLines([...history, ...heard, { role: 'assistant', content: data.reply }])
      player.current?.pause()
      player.current = new Audio(`data:audio/mpeg;base64,${data.audio}`)
      await player.current.play()
      setStatus('')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Something went wrong')
    }
    setBusy(false)
  }

  async function endCall() {
    player.current?.pause()
    setBusy(true)
    setStatus('Saving summary...')
    try {
      const response = await fetch('/api/test-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callerId, sessionId: sessionId.current, end: true }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      setLines([])
      setStatus(`Saved in Calls. ${data.summary}`)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Something went wrong')
    }
    setBusy(false)
  }

  async function speak() {
    if (recorder.current) return recorder.current.stop()
    player.current?.pause()
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setStatus('Allow the microphone for this page, then try again.')
      return
    }
    const chunks: Blob[] = []
    const active = new MediaRecorder(stream)
    // The speech service takes at most 30 seconds.
    const timer = setTimeout(() => active.state === 'recording' && active.stop(), 25_000)
    active.ondataavailable = (e) => chunks.push(e.data)
    active.onstop = () => {
      clearTimeout(timer)
      stream.getTracks().forEach((track) => track.stop())
      recorder.current = null
      setRecording(false)
      const reader = new FileReader()
      reader.onload = () => send(lines, { audio: String(reader.result).split(',').pop(), mime: active.mimeType })
      reader.readAsDataURL(new Blob(chunks, { type: active.mimeType }))
    }
    recorder.current = active
    active.start()
    setRecording(true)
    setStatus('Listening...')
  }

  return (
    <div className="flex flex-col gap-3 border-t border-border p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="lg" disabled={busy || recording}
          onClick={() => {
            sessionId.current = crypto.randomUUID()
            setLines([])
            send([])
          }}
        >
          Start test call
        </Button>
        <Button type="button" size="lg" disabled={busy || lines.length === 0} onClick={speak}>
          {recording ? 'Stop and send' : 'Speak'}
        </Button>
        <Button type="button" variant="outline" size="lg" disabled={busy || recording || lines.length === 0} onClick={endCall}>
          End call
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {status}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">The test uses what you last saved.</p>
      {lines.map((line, i) => (
        <p key={i} className="rounded-lg bg-muted px-3 py-2 text-sm">
          <strong className="font-medium">{line.role === 'user' ? 'You' : 'AI'}:</strong> {line.content}
        </p>
      ))}
    </div>
  )
}
