import type { Metadata } from 'next'
import { AppSidebar } from '@/components/workspace/app-sidebar'
import { MenuBusiness } from '@/components/workspace/same-business'
import { can } from '@/lib/permissions'
import { isProductOwner } from '@/lib/product-owner'
import { requireWorkspace } from '@/lib/workspace'

export const metadata: Metadata = {
  title: 'Workspace — UpliftCalls',
  robots: { index: false },
}

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const workspace = await requireWorkspace()
  return (
    <MenuBusiness id={workspace.id}>
      <div className="flex min-h-dvh flex-col md:flex-row">
        <AppSidebar
          workspaceId={workspace.id}
          businessName={workspace.name}
          userName={workspace.userName}
          organizations={workspace.organizations.map((o) => ({ id: o.id, name: o.name }))}
          showBilling={can(workspace.role, 'billing.view')}
          showAdmin={isProductOwner(workspace.userId)}
          showActivity={can(workspace.role, 'activity.view')}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900 md:px-8 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            Early version — real phone calls and payments are not built yet. Campaigns run in TEST MODE.
          </p>
          {workspace.blocked && (
            <p role="alert" className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-center text-sm text-destructive md:px-8">
              Calls are paused for your business. Please contact support.
            </p>
          )}
          <main className="flex flex-1 flex-col gap-6 px-4 py-6 md:px-8 md:py-8">{children}</main>
        </div>
      </div>
    </MenuBusiness>
  )
}
