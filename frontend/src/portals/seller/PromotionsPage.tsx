import { PageTitle } from '../../components/ui'
import { FlashSection } from './FlashSection'
import { RoleNote } from './RoleNote'
import { VoucherSection } from './VoucherSection'

export function PromotionsPage() {
  return (
    <>
      <PageTitle>Promotions</PageTitle>
      <RoleNote ability="promote" action="create vouchers and nominate flash sale items" />
      <div className="space-y-5">
        <VoucherSection />
        <FlashSection />
      </div>
    </>
  )
}
