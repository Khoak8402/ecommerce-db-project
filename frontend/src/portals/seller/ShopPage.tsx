import { PageTitle } from '../../components/ui'
import { StaffSection } from './StaffSection'
import { WarehouseSection } from './WarehouseSection'

export function ShopPage() {
  return (
    <>
      <PageTitle>Shop</PageTitle>
      <div className="space-y-5">
        <StaffSection />
        <WarehouseSection />
      </div>
    </>
  )
}
