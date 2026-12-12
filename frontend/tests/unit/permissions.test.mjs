import assert from 'node:assert/strict'
import { test } from 'node:test'
import { can, mayManage, permissions } from '../../lib/permissions.ts'

test('owners may do everything, admins all but changing roles and deleting the business, members nothing in this list', () => {
  for (const permission of permissions) {
    assert.equal(can('owner', permission), true, permission)
    assert.equal(can('admin', permission), !['roles.change', 'business.delete'].includes(permission), permission)
    assert.equal(can('member', permission), false, permission)
  }
})

test('an unknown role may do nothing', () => {
  for (const permission of permissions) assert.equal(can('boss', permission), false, permission)
})

test('admins manage members only; owners manage anyone', () => {
  assert.equal(mayManage('owner', 'owner'), true)
  assert.equal(mayManage('admin', 'member'), true)
  assert.equal(mayManage('admin', 'admin'), false)
  assert.equal(mayManage('admin', 'owner'), false)
  assert.equal(mayManage('member', 'member'), false)
})
