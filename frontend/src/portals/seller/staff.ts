import type { SellerPersona } from '../../api/types'
import { sellerKey, usePersona } from '../../context/PersonaContext'

/**
 * Roles accepted by each group of endpoints. The UI only uses these to hide actions that
 * would be refused; the stored procedures, API and row-level security do the enforcing.
 */
const ROLES = {
  fulfil: ['Owner', 'Manager', 'Packer'],
  adjustStock: ['Owner', 'Manager', 'Packer'],
  editProducts: ['Owner', 'Manager'],
  promote: ['Owner', 'Manager'],
  answerBuyers: ['Owner', 'Manager', 'Support'],
  manageWarehouses: ['Owner', 'Manager'],
  manageStaff: ['Owner'],
}

export type Ability = keyof typeof ROLES

export const STAFF_ROLES = ['Owner', 'Manager', 'Packer', 'Finance', 'Support']

export const rolesFor = (ability: Ability) => {
  const roles = ROLES[ability]
  return roles.length === 1 ? roles[0] : `${roles.slice(0, -1).join(', ')} or ${roles.at(-1)}`
}

export function useStaff() {
  const { list, selection } = usePersona()
  const staff: SellerPersona | undefined = list?.sellers.find((s) => sellerKey(s) === selection.seller)
  return { staff, can: (ability: Ability) => !!staff && ROLES[ability].includes(staff.staff_role) }
}
