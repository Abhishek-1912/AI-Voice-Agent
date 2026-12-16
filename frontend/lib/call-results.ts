import type { Pool } from 'pg'
import { callResults } from './call-result-codes.ts'

/** An empty result clears it. Only for a call of this business. */
export async function setResult(pool: Pool, workspaceId: number, callId: number, result: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (result && !(callResults as readonly string[]).includes(result)) return { ok: false, error: 'Choose a result from the list.' }
  const { rowCount } = await pool.query('update calls set outcome_code = nullif($3, \'\') where id = $1 and workspace_id = $2', [callId, workspaceId, result])
  return rowCount ? { ok: true } : { ok: false, error: 'Call not found.' }
}
