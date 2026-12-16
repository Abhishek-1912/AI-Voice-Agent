"use client";

import { PRACTICE_CAMPAIGN } from "@/lib/money"
import { useState, useTransition } from "react";
import { saveCallResult } from "@/app/actions/lead-care";
import { callResults } from "@/lib/call-result-codes";
import { ArrowDownLeft, ArrowUpRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DeleteButton } from "@/components/workspace/delete-button";
import { LogCallForm } from "@/components/workspace/log-call-form";
import { Badge, Panel, statusTone } from "@/components/workspace/primitives";
import { formatDuration, formatINR, type CallRecord } from "@/lib/demo-data";
import { cn } from "@/lib/utils";

function Recording({ id }: { id: number }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <p className="text-xs text-muted-foreground">No recording for this call.</p>;
  return (
    <audio
      controls
      preload="metadata"
      src={`/api/recording/${id}`}
      onError={() => setMissing(true)}
      className="w-full"
    >
      Call recording
    </audio>
  );
}

function ResultSelect({ org, id, result }: { org: number; id: number; result: string | null }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">Result</span>
      <select
        value={result ?? ""}
        disabled={pending}
        onChange={(event) => {
          const form = new FormData();
          form.set("org", String(org));
          form.set("id", String(id));
          form.set("result", event.target.value);
          startTransition(async () => {
            const saved = await saveCallResult(form);
            setError(saved.ok ? "" : (saved.error ?? ""));
          });
        }}
        className="h-9 rounded-md border border-input bg-card px-2 disabled:opacity-50"
      >
        <option value="">Not set</option>
        {callResults.map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </label>
  );
}

export function CallExplorer({ org, calls, canDelete }: { org: number; calls: CallRecord[]; canDelete: boolean }) {
  const [selectedId, setSelectedId] = useState<number | undefined>(
    calls[0]?.id,
  );
  const [logging, setLogging] = useState(false);
  const [filter, setFilter] = useState<"All" | "Inbound" | "Outbound">("All");
  const [employee, setEmployee] = useState("");
  const [wanted, setWanted] = useState("");
  const employees = [...new Map(calls.flatMap((c) => (c.agentId ? [[c.agentId, c.agentName ?? c.agent] as const] : [])))];
  const list = calls.filter(
    (c) => (filter === "All" || c.direction === filter) && (!employee || c.agentId === Number(employee)) && (!wanted || c.result === wanted),
  );
  const call = list.find((c) => c.id === selectedId) ?? list[0];

  const toolbar = logging ? (
    <LogCallForm org={org} onDone={() => setLogging(false)} />
  ) : (
    <div className="flex justify-end">
      <Button size="lg" onClick={() => setLogging(true)}>
        <Plus data-icon="inline-start" /> Log call
      </Button>
    </div>
  );

  if (!calls.length) {
    return (
      <>
        {toolbar}
        <Panel>
          <p className="p-10 text-center text-sm text-muted-foreground">
            No calls yet — log your first one.
          </p>
        </Panel>
      </>
    );
  }

  return (
    <>
      {toolbar}
      <div className="grid gap-6 xl:grid-cols-[24rem_1fr]">
        <Panel>
          <div
            className="flex gap-1 border-b border-border p-2"
            role="group"
            aria-label="Filter by direction"
          >
            {(["All", "Inbound", "Outbound"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 text-sm",
                  filter === f
                    ? "bg-muted font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f}
              </button>
            ))}
          </div>
          {employees.length > 0 && (
            <div className="border-b border-border p-2">
              <select
                value={employee}
                onChange={(event) => setEmployee(event.target.value)}
                aria-label="Filter by AI employee"
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
              >
                <option value="">All AI employees</option>
                {employees.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="border-b border-border p-2">
            <select
              value={wanted}
              onChange={(event) => setWanted(event.target.value)}
              aria-label="Filter by result"
              className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
            >
              <option value="">All results</option>
              {callResults.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
          {!list.length && <p className="p-4 text-sm text-muted-foreground">No calls match.</p>}
          <ul className="divide-y divide-border">
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(c.id);
                  }}
                  aria-current={c.id === call?.id}
                  className={cn(
                    "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors",
                    c.id === call?.id ? "bg-primary/5" : "hover:bg-muted/60",
                  )}
                >
                  {c.direction === "Inbound" ? (
                    <ArrowDownLeft
                      className="mt-0.5 size-4 shrink-0 text-primary"
                      aria-label="Inbound"
                    />
                  ) : (
                    <ArrowUpRight
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-label="Outbound"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    {c.isTest && <span className="block text-xs font-semibold text-primary">TEST MODE</span>}
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {c.contact}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {c.startedAt.split(", ")[1]}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {c.outcome}
                    </span>
                    <span className="mt-1.5 flex items-center gap-2">
                      <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {c.language} · {formatDuration(c.durationSec)}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        {call && <div className="flex flex-col gap-6">
          <Panel>
            <div className="flex flex-col gap-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs text-muted-foreground">
                    CL-{call.id}
                  </p>
                  <h2 className="text-xl font-semibold">{call.contact}</h2>
                  <p className="text-sm text-muted-foreground">
                    {call.phone} · {call.direction}
                    {call.isTest ? " (TEST MODE)" : ""} · {call.agent}{" "}
                    {call.agentVersion}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {call.isTest && <Badge>TEST MODE</Badge>}
                  {call.qualified && <Badge tone="primary">Qualified</Badge>}
                  <Badge tone={statusTone(call.status)} className="text-sm">
                    {call.outcome}
                  </Badge>
                </div>
              </div>
              <ResultSelect key={call.id} org={org} id={call.id} result={call.result} />
              {call.handoffReason && (
                <p className="rounded-lg border border-border p-3 text-sm">{`Call back requested: ${call.handoffReason}.`}</p>
              )}
              <dl className="grid grid-cols-2 gap-4 rounded-lg bg-muted p-4 font-mono text-xs md:grid-cols-4">
                <div>
                  <dt className="text-muted-foreground">Started</dt>
                  <dd>{call.startedAt}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Duration</dt>
                  <dd>{formatDuration(call.durationSec)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Cost</dt>
                  <dd>{formatINR(call.cost)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Campaign</dt>
                  <dd className="truncate">
                    {call.campaign === PRACTICE_CAMPAIGN ? "Practice call (TEST MODE)" : (call.campaign ?? "Inbound line")}
                  </dd>
                </div>
              </dl>
              {call.hasRecording ? (
                <Recording key={call.id} id={call.id} />
              ) : (
                <p className="text-xs text-muted-foreground">No recording for this call.</p>
              )}
              {canDelete && !call.running && (
                <div className="flex flex-wrap justify-end gap-2">
                  {call.hasRecording && (
                    <DeleteButton
                      url={`/api/calls/${call.id}/recording`}
                      label="Delete recording"
                      confirmText="Delete the audio of this call? This cannot be undone."
                    />
                  )}
                  <DeleteButton
                    key={call.id}
                    url={`/api/calls/${call.id}`}
                    label="Delete call"
                    confirmText="Delete this call with its recording, transcript and summary? This cannot be undone."
                  />
                </div>
              )}
            </div>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
            <Panel title="Transcript">
              {call.transcript.length ? (
                <ol className="flex flex-col gap-4 p-5">
                  {call.transcript.map((t, i) => (
                    <li
                      key={i}
                      className="grid grid-cols-[3rem_1fr] gap-3 text-sm"
                    >
                      <span className="font-mono text-xs text-muted-foreground">
                        {t.t}
                      </span>
                      <p className="leading-relaxed">
                        <span
                          className={cn(
                            "mr-2 font-mono text-xs font-semibold",
                            t.speaker === "AI"
                              ? "text-primary"
                              : "text-foreground",
                          )}
                        >
                          {t.speaker}
                        </span>
                        {t.text}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="p-5 text-sm text-muted-foreground">
                  {call.durationSec === 0
                    ? "No transcript — call was not connected."
                    : "Transcript unavailable for this call (marked by system, not silently missing)."}
                </p>
              )}
            </Panel>
            <div className="flex flex-col gap-6">
              {(call.intent || call.sentiment || call.score !== null) && (
                <Panel title="Analysis (the AI’s guess)">
                  <dl className="divide-y divide-border">
                    {[
                      ["Caller wanted", call.intent],
                      ["Caller felt", call.sentiment],
                      ["AI handling", call.score === null ? null : `${call.score} out of 100`],
                    ].map(([label, value]) => (
                      <div key={label} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="text-right">{value ?? "Not clear"}</dd>
                      </div>
                    ))}
                  </dl>
                </Panel>
              )}
              <Panel title="Summary">
                <p className="p-5 text-sm leading-relaxed">{call.summary}</p>
              </Panel>
              <Panel title="Extracted fields">
                {call.fields.length ? (
                  <dl className="divide-y divide-border">
                    {call.fields.map((f) => (
                      <div
                        key={f.label}
                        className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm"
                      >
                        <dt className="text-muted-foreground">{f.label}</dt>
                        <dd className="text-right">
                          {f.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="p-5 text-sm text-muted-foreground">
                    Nothing captured.
                  </p>
                )}
              </Panel>
            </div>
          </div>
        </div>}
      </div>
    </>
  );
}
