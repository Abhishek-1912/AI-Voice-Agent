import { testCaseAction } from '@/app/actions/agent-tests'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Field } from '@/components/workspace/form-fields'
import { OrgField } from '@/components/workspace/org-field'
import { Badge, Panel } from '@/components/workspace/primitives'
import { MAX_CASE_LINES, MAX_CASES, type Case } from '@/lib/agents/test-cases'
import { formatIST } from '@/lib/db/queries'

export function TestCases({ org, agentId, settings, cases }: { org: number; agentId: number; settings: string; cases: Case[] }) {
  const hidden = (intent: string, caseId?: number) => (
    <>
      <input type="hidden" name="id" value={agentId} />
      <input type="hidden" name="intent" value={intent} />
      {caseId !== undefined && <input type="hidden" name="case" value={caseId} />}
      <OrgField id={org} />
    </>
  )
  return (
    <Panel title="Test cases">
      <p className="px-5 pt-5 text-sm text-muted-foreground">
        Questions you want answered the same way after every change. Running one tries the saved draft, and each line counts as a test message.
      </p>
      <ul className="divide-y divide-border">
        {cases.map((c) => {
          const stale = c.lastResult && c.lastResult.settings !== settings
          return (
          <li key={c.id} className="flex flex-col gap-2 p-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="font-medium break-words">{c.name}</strong>
              {c.lastResult && !stale && <Badge tone={c.lastResult.passed ? 'primary' : 'danger'}>{c.lastResult.passed ? 'Passed' : 'Failed'}</Badge>}
              {stale && <Badge tone="signal">Run again</Badge>}
              <span className="text-muted-foreground">
                {c.lastRunAt ? formatIST(c.lastRunAt) : 'Not run yet'}
                {stale && ` · it ${c.lastResult!.passed ? 'passed' : 'failed'}, but settings have changed since`}
              </span>
            </div>
            <ol className="flex flex-col gap-2">
              {c.turns.map((line, i) => (
                <li key={i} className="break-words">
                  <p>{`Caller: ${line.say}`}</p>
                  <p className="text-xs text-muted-foreground">
                    {[line.expect && `Should say “${line.expect}”`, line.avoid && `Should not say “${line.avoid}”`].filter(Boolean).join(' · ')}
                  </p>
                  {c.lastResult?.turns[i] && (
                    <p className="text-xs">
                      {`AI: ${c.lastResult.turns[i].reply}`}
                      {c.lastResult.turns[i].why && <span className="block text-destructive">{`It ${c.lastResult.turns[i].why}.`}</span>}
                    </p>
                  )}
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-3">
              <ActionForm action={testCaseAction} className="flex flex-wrap items-center gap-3">
                {hidden('run-case', c.id)}
                <Button type="submit" size="sm">Run</Button>
              </ActionForm>
              <ActionForm action={testCaseAction} className="flex flex-wrap items-center gap-3">
                {hidden('delete-case', c.id)}
                <Button type="submit" size="sm" variant="outline">Delete</Button>
              </ActionForm>
            </div>
          </li>
          )
        })}
      </ul>
      {cases.length < MAX_CASES && (
        <details className="border-t border-border p-5 text-sm" open={!cases.length}>
          <summary className="cursor-pointer text-primary">Add a test case</summary>
          <ActionForm action={testCaseAction} clearWhenSaved className="mt-4 flex flex-col gap-4">
            {hidden('save-case')}
            <Field label="Name" name="name" required maxLength={80} placeholder="Fees question" />
            {Array.from({ length: MAX_CASE_LINES }, (_, i) => (
              <fieldset key={i} className="grid gap-3 md:grid-cols-3">
                <legend className="mb-1 text-muted-foreground">{i ? `Line ${i + 1} (optional)` : 'Line 1'}</legend>
                <Field label="Caller says" name={`t${i}-say`} maxLength={300} required={i === 0} />
                <Field label="It should say" name={`t${i}-expect`} maxLength={200} />
                <Field label="It should not say" name={`t${i}-avoid`} maxLength={200} />
              </fieldset>
            ))}
            <Button type="submit" className="self-start">Save test case</Button>
          </ActionForm>
        </details>
      )}
    </Panel>
  )
}
