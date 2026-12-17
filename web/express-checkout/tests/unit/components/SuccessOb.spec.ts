import { mountSuspended } from '@nuxt/test-utils/runtime'
import SuccessOb from '~/components/success/SuccessOb.vue'

async function mount(overdueDate?: string) {
  return await mountSuspended(SuccessOb, {
    props: { amountFormatted: '$25.00', balanceDueFormatted: '$25.00', payeeReference: '1234567', overdueDate }
  })
}

describe('SuccessOb due date', () => {
  it('shows the Pacific due date from a UTC overdueDate without an offset', async () => {
    // 23:59:59 Pacific on Dec 15 (BC is on permanent UTC-7), as pay-api stores it.
    const wrapper = await mount('2026-12-16T06:59:59')
    expect(wrapper.text()).toContain('Must be paid by December 15, 2026.')
    expect(wrapper.text()).toContain('or this transaction will be cancelled')
    expect(wrapper.text()).toContain('Transaction will be completed when payment is received in full')
  })

  it('shows no due date without an overdueDate', async () => {
    const wrapper = await mount()
    expect(wrapper.text()).not.toContain('Must be paid by')
  })
})
