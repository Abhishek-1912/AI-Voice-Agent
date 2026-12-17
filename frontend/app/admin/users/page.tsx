import { connection } from 'next/server'
import { setUserDisabled } from '@/app/actions/admin'
import { Pager, SearchBar } from '@/components/admin/search'
import { Button } from '@/components/ui/button'
import { ActionForm } from '@/components/workspace/action-form'
import { Badge, PageHeader, Panel } from '@/components/workspace/primitives'
import { userList } from '@/lib/admin'
import { isProductOwner, requireProductOwner } from '@/lib/product-owner'

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await connection()
  await requireProductOwner()
  const { q = '', page: asked } = await searchParams
  const page = Math.max(1, Math.floor(Number(asked)) || 1)
  const { rows, total } = await userList(q, page)

  return (
    <>
      <PageHeader title="Users" description={`${total} people.`} />
      <SearchBar q={q} placeholder="Name or email" />
      <Panel>
        {rows.length === 0 && <p className="p-10 text-center text-sm text-muted-foreground">No users found.</p>}
        <ul className="divide-y divide-border">
          {rows.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {u.name} <span className="font-normal text-muted-foreground">{u.email}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {u.businesses || 'No business'} · joined {u.joined} · {u.seen ? `last sign-in ${u.seen}` : 'not signed in now'}
                  {u.verified ? '' : ' · email not confirmed'}
                </p>
              </div>
              {u.disabled && <Badge tone="danger">Disabled</Badge>}
              {!isProductOwner(u.id) && (
                <ActionForm action={setUserDisabled} className="flex items-center gap-2">
                  <input type="hidden" name="user" value={u.id} />
                  <input type="hidden" name="disabled" value={u.disabled ? 'no' : 'yes'} />
                  <input name="reason" required maxLength={200} placeholder="Why" aria-label="Why" className="h-8 w-32 rounded-lg border border-input bg-card px-2" />
                  <Button type="submit" size="sm" variant={u.disabled ? 'default' : 'destructive'}>
                    {u.disabled ? 'Enable' : 'Disable'}
                  </Button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <Pager path="/admin/users" params={{ q }} page={page} total={total} />
    </>
  )
}
