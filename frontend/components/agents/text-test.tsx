'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Field, Line, Trace } from '@/lib/agents/text-test'

const answeredBy = { opening: 'Every call starts with this', rules: 'Answered by the rules', model: 'Answered by the AI model' }

const readAs = (trace: Trace) =>
  trace.read &&
  `Time read: ${new Date(trace.read).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}, ${trace.verdict === 'free' ? 'free' : `not booked (${trace.verdict})`}`

/** Talk to an employee by typing. The conversation lives here; closing the page forgets it. */
export function TextTest({ agentId, use }: { agentId: number; use: 'draft' | 'published' }) {
  const [messages, setMessages] = useState<Line[]>([])
  const [state, setState] = useState<object>({})
  const [trace, setTrace] = useState<Trace | null>(null)
  const [prompt, setPrompt] = useState('')
  const [fields, setFields] = useState<Field[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function ask(body: object) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/agent-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId, use, ...body }),
      })
      // Signed out, the request is answered with the sign-in page instead.
      const data = await response.json().catch(() => {
        throw new Error('You are signed out. Reload the page and sign in again.')
      })
      if (!response.ok) throw new Error(data.error)
      return data
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The test failed. Try again.')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function turn(next: Line[], from: object) {
    const data = await ask({ messages: next, state: from })
    if (!data) return false
    setMessages([...next, { role: 'assistant', content: data.reply || '—' }])
    setState(data.state)
    setTrace(data.trace)
    setPrompt(data.prompt ?? '')
    setFields(null)
    return true
  }

  const full = messages.filter((m) => m.role === 'user').length >= 30

  async function send(event: React.FormEvent) {
    event.preventDefault()
    const line = text.trim()
    if (!line || busy || full) return
    if (await turn([...messages, { role: 'user', content: line }], state)) setText('')
  }

  if (!messages.length)
    return (
      <div className="flex flex-col items-start gap-3 p-5">
        <Button type="button" onClick={() => turn([], {})} disabled={busy}>
          Start typing test
        </Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    )

  return (
    <div className="flex flex-col gap-4 p-5 text-sm">
      <ol aria-live="polite" className="flex flex-col gap-2">
        {messages.map((m, i) => (
          <li key={i} className={m.role === 'user' ? 'self-end rounded-lg bg-primary/10 px-3 py-2' : 'self-start rounded-lg bg-muted px-3 py-2'}>
            <span className="sr-only">{m.role === 'user' ? 'You: ' : 'AI: '}</span>
            <span className="whitespace-pre-wrap break-words">{m.content}</span>
          </li>
        ))}
      </ol>
      {trace && (
        <p className="text-xs text-muted-foreground">
          {[answeredBy[trace.by], readAs(trace), trace.handoff && `Handoff: ${trace.handoff}`, `${(trace.ms / 1000).toFixed(1)} s`].filter(Boolean).join(' · ')}
        </p>
      )}
      {full && <p className="text-muted-foreground">This test is as long as it can be. Start again to go on.</p>}
      <form onSubmit={send} className="flex flex-wrap gap-2">
        <input
          aria-label="What the caller says"
          placeholder="Type what the caller says"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={1000}
          className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        />
        <Button type="submit" disabled={busy || full || !text.trim()}>
          {busy ? 'Waiting…' : 'Send'}
        </Button>
      </form>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || messages.length < 2}
          onClick={async () => {
            const data = await ask({ messages, summarise: true })
            if (data) setFields(data.fields)
          }}
        >
          What did it collect?
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => {
            setMessages([])
            setState({})
            setTrace(null)
            setFields(null)
            setError('')
          }}
        >
          Start again
        </Button>
      </div>
      {fields && (
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[12rem_1fr]">
          {!fields.length && <dt className="text-muted-foreground">Nothing collected yet.</dt>}
          {fields.map((f) => (
            <div key={f.label} className="contents">
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className="break-words">{f.value || '—'}</dd>
            </div>
          ))}
        </dl>
      )}
      {prompt && (
        <details>
          <summary className="cursor-pointer text-primary">Instructions the AI model is given</summary>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs">{prompt}</pre>
        </details>
      )}
    </div>
  )
}
