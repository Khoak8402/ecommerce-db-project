export interface RefundDraft {
  amount: string
  method: string
  destination: string
}

export const newRefund = (amount: number): RefundDraft => ({ amount: String(amount), method: 'OriginalMethod', destination: '' })

export const refundBody = ({ amount, method, destination }: RefundDraft) => ({
  approved_refund_amount: Number(amount),
  refund_method_type: method,
  refund_destination_note: method === 'OriginalMethod' ? null : destination.trim(),
})
