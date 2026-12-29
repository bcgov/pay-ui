import { mountSuspended } from '@nuxt/test-utils/runtime'
import SuccessOb from '~/components/success/SuccessOb.vue'

async function mount(overdueDate?: string) {
  return await mountSuspended(SuccessOb, {
    props: { amountFormatted: '$25.00', balanceDueFormatted: '$25.00', payeeReference: '1234567', overdueDate }
  })
}

describe('SuccessOb due date', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T18:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the Pacific due date from a UTC overdueDate without an offset', async () => {
    // 23:59:59 Pacific on Dec 15 (BC is on permanent UTC-7), as pay-api stores it.
    const wrapper = await mount('2026-12-16T06:59:59')
    expect(wrapper.text()).toContain('Must be paid by December 15, 2026')
    expect(wrapper.text()).toContain('or this transaction will be cancelled')
    expect(wrapper.text()).not.toContain('Transaction will be completed when payment is received in full')
  })

  it('asks to submit 5 days before the due date', async () => {
    const wrapper = await mount('2026-12-16T06:59:59')
    expect(wrapper.text()).toContain(
      'Submit your payment before December 10, 2026, because payments take time to process.'
    )
    expect(wrapper.text()).not.toContain('Submit your payment for the balance due')
  })

  it('drops the submit-by date once it has passed', async () => {
    vi.setSystemTime(new Date('2026-12-12T18:00:00Z'))
    const wrapper = await mount('2026-12-16T06:59:59')
    expect(wrapper.text()).toContain('Submit your payment for the balance due')
    expect(wrapper.text()).not.toContain('Submit your payment before')
  })

  it('drops the submit-by date without a due date', async () => {
    const wrapper = await mount()
    expect(wrapper.text()).toContain('Submit your payment for the balance due')
  })
})

describe('SuccessOb instructions', () => {
  it('matches the design wording for step 4 and the credit card question', async () => {
    const wrapper = await mount('2026-12-16T06:59:59')
    expect(wrapper.text()).toContain('Make sure this payment identifier is entered exactly: 1234567')
    expect(wrapper.text()).toContain('(Your bank may label this field \'account number\' or \'customer number\')')
    expect(wrapper.text()).toContain('Would you like to complete this transaction immediately?')
  })
})
