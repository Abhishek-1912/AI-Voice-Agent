/** Says which business a form was drawn for, so a change cannot land in another one. See workspaceFor. */
export function OrgField({ id }: { id: number }) {
  return <input type="hidden" name="org" value={id} />
}
