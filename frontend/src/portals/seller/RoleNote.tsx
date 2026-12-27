import { rolesFor, useStaff, type Ability } from './staff'

/** Says why actions are missing. Renders nothing for staff who have the ability. */
export function RoleNote({ ability, action }: { ability: Ability; action: string }) {
  const { staff, can } = useStaff()
  if (!staff || can(ability)) return null
  return (
    <p className="mb-4 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-slate-600">
      Only {rolesFor(ability)} staff can {action}. You are acting as {staff.staff_role}.
    </p>
  )
}
