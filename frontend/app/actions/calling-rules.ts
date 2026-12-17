'use server'

import { revalidatePath } from 'next/cache'
import type { FormState } from '@/app/actions/workspace'
import { record } from '@/lib/activity'
import { pool } from '@/lib/db'
import { saveSettings } from '@/lib/outbound'
import { SWITCHED, workspaceFor } from '@/lib/workspace'

/** "09:30" as minutes after midnight; anything else is NaN and is refused. */
const minutes = (value: FormDataEntryValue | null) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? ''))
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN
}

/** The days ticked as "call on these days" become the closed-days bits: Monday first, so Sunday is bit 6. */
const closedDaysOf = (form: FormData) => [0, 1, 2, 3, 4, 5, 6].reduce((bits, day) => (form.get(`open-${day}`) ? bits : bits | (1 << day)), 0)

/** One date per line, or separated by commas or spaces. Whether each is a real date is checked with the other rules. */
const holidaysOf = (form: FormData) => String(form.get('holidays') ?? '').split(/[\s,;]+/).filter(Boolean)

export async function saveCallingRules(_prev: FormState, form: FormData): Promise<FormState> {
  const workspace = await workspaceFor(form)
  if (!workspace) return { ok: false, error: SWITCHED }
  const result = await saveSettings(
    pool,
    { workspaceId: workspace.id, role: workspace.role },
    {
      from: minutes(form.get('from')),
      to: minutes(form.get('to')),
      perDay: Number(form.get('perDay')),
      perWeek: Number(form.get('perWeek')),
      closedDays: closedDaysOf(form),
      holidays: holidaysOf(form),
    },
  )
  if (!result.ok) return result
  await record(workspace.id, workspace.userId, 'Changed the calling rules')
  revalidatePath('/app/do-not-call')
  return { ok: true, message: 'Saved' }
}
