// Pure, so tests can load it with plain Node. What each role in a business may do.
export const roles = ['owner', 'admin', 'member'] as const
export type Role = (typeof roles)[number]

// Everyone in a business may see its data, add leads and appointments, and make test calls.
// Everything listed here needs more.
export const permissions = [
  'business.edit',
  'callers.edit',
  'agents.publish',
  'leads.import',
  'campaigns.manage',
  'whatsapp.manage',
  'crm.manage',
  'data.delete',
  'data.export',
  'consent.restore',
  'suppression.remove',
  'activity.view',
  'webhook.view',
  'webhook.rotate',
  'billing.view',
  'team.manage',
  'roles.change',
  'business.delete',
] as const
export type Permission = (typeof permissions)[number]

const granted: Record<Role, readonly Permission[]> = {
  owner: permissions,
  admin: permissions.filter((p) => p !== 'roles.change' && p !== 'business.delete'),
  member: [],
}

export const can = (role: string, permission: Permission) => granted[role as Role]?.includes(permission) ?? false

/** Whether someone may invite or remove a person with this role. */
export const mayManage = (actor: string, target: string) => actor === 'owner' || (actor === 'admin' && target === 'member')
