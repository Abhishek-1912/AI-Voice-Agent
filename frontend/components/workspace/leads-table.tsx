"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Plus, Search } from "lucide-react";
import { updateLeadStage } from "@/app/actions/workspace";
import { Button } from "@/components/ui/button";
import { ContactButtons } from "@/components/workspace/contact-buttons";
import { AddLeadForm } from "@/components/workspace/add-lead-form";
import { DeleteButton } from "@/components/workspace/delete-button";
import { ImportLeadsForm } from "@/components/workspace/import-leads-form";
import { Badge, Panel, statusTone } from "@/components/workspace/primitives";
import { leadStages, type Lead, type LeadStage } from "@/lib/demo-data";
import { mayContact } from "@/lib/contact-links";
import { cn } from "@/lib/utils";

function StageSelect({ org, lead }: { org: number; lead: Lead }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="flex items-center gap-2">
      <Badge tone={statusTone(lead.stage)}>{lead.stage}</Badge>
      <label>
        <span className="sr-only">Change stage for {lead.name}</span>
        <select
          value={lead.stage}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.value as LeadStage;
            const form = new FormData();
            form.set("org", String(org));
            form.set("id", String(lead.id));
            form.set("stage", next);
            startTransition(async () => setError((await updateLeadStage(form)).error ?? ""));
          }}
          className="h-7 rounded-md border border-input bg-card px-1.5 text-xs disabled:opacity-50"
        >
          {leadStages.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </div>
  );
}

export function LeadsTable({ org, business, leads, canImport, canDelete }: { org: number; business: string; leads: Lead[]; canImport: boolean; canDelete: boolean }) {
  const [stage, setStage] = useState<LeadStage | "All">("All");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  const rows = leads.filter(
    (l) =>
      (stage === "All" || l.stage === stage) &&
      (query === "" ||
        `${l.name} ${l.interest} ${l.source}`
          .toLowerCase()
          .includes(query.toLowerCase())),
  );

  const counts = Object.fromEntries(
    leadStages.map((s) => [s, leads.filter((l) => l.stage === s).length]),
  );

  return (
    <>
      {adding && <AddLeadForm org={org} onDone={() => setAdding(false)} />}
      {canImport && <ImportLeadsForm org={org} />}
      <Panel>
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <label className="relative md:w-full md:max-w-sm">
              <span className="sr-only">Search leads</span>
              <Search
                className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, interest or source"
                className="h-10 w-full rounded-lg border border-input bg-card pr-3 pl-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
              />
            </label>
            {!adding && (
              <Button size="lg" onClick={() => setAdding(true)}>
                <Plus data-icon="inline-start" /> Add lead
              </Button>
            )}
          </div>
          <div
            className="flex gap-1.5 overflow-x-auto"
            role="group"
            aria-label="Filter by stage"
          >
            {(["All", ...leadStages] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={stage === s}
                onClick={() => setStage(s)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
                  stage === s
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {s}
                <span className="ml-1.5 font-mono opacity-70">
                  {s === "All" ? leads.length : counts[s]}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[70rem] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-medium">Lead</th>
                <th className="px-4 py-2.5 font-medium">Call</th>
                <th className="px-4 py-2.5 font-medium">Contact</th>
                <th className="px-4 py-2.5 font-medium">Stage</th>
                <th className="px-4 py-2.5 font-medium">Interest</th>
                <th className="px-4 py-2.5 font-medium">Budget</th>
                <th className="px-4 py-2.5 font-medium">Owner</th>
                <th className="px-4 py-2.5 font-medium">Source</th>
                <th className="px-4 py-2.5 font-medium">Consent</th>
                <th className="px-4 py-2.5 font-medium">Last activity</th>
                <th className="px-4 py-2.5"><span className="sr-only">Delete</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((l) => (
                <tr key={l.id} className="hover:bg-muted/50">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <Link href={`/app/leads/${l.id}`} className="block font-medium hover:underline">{l.name}</Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      {l.phone}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/app/leads/${l.id}/call`} className="text-primary hover:underline">
                      Call
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    {mayContact(l) ? (
                      <ContactButtons
                        name={l.name}
                        phone={l.phone}
                        message={`Hello ${l.name}, this is ${business}. Thank you for your interest. How can we help you?`}
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">{l.suppressed ? "Do Not Call" : "No consent"}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StageSelect org={org} lead={l} />
                  </td>
                  <td className="px-4 py-3">{l.interest}</td>
                  <td className="px-4 py-3 font-mono text-xs">{l.budget}</td>
                  <td className="px-4 py-3">{l.owner}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {l.source}
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/app/leads/${l.id}/consent`} aria-label={`Consent record for ${l.name}`} className="inline-flex flex-col items-start gap-1 hover:underline">
                      <Badge tone={statusTone(l.consent)}>{l.consent}</Badge>
                      {l.consent === 'Verified' && !l.proof && <span className="text-xs text-muted-foreground">No proof recorded</span>}
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                    {l.lastActivity}
                  </td>
                  <td className="px-4 py-3">
                    {canDelete && (
                      <DeleteButton
                        url={`/api/leads/${l.id}`}
                        label="Delete"
                        confirmText={`Delete ${l.name}, with their calls, recordings and appointments? This cannot be undone.`}
                      />
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={11}
                    className="px-4 py-10 text-center text-muted-foreground"
                  >
                    {leads.length === 0
                      ? "No leads yet — add your first one."
                      : "No leads match these filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
