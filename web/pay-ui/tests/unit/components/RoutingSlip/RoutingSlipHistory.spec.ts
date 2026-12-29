import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import RoutingSlipHistory from '~/components/RoutingSlip/RoutingSlipHistory.vue'
import type { RoutingSlipEvent } from '~/interfaces/routing-slip'
import { RoutingSlipEventType } from '~/utils/constants'

const { mockGetRoutingSlipEvents } = vi.hoisted(() => ({
  mockGetRoutingSlipEvents: vi.fn()
}))

mockNuxtImport('usePayApi', () => () => ({
  getRoutingSlipEvents: mockGetRoutingSlipEvents
}))

function createEvent(overrides: Partial<RoutingSlipEvent> = {}): RoutingSlipEvent {
  return {
    id: 1,
    eventType: RoutingSlipEventType.COMMENT,
    createdOn: '2026-12-18T18:00:00+00:00',
    eventDate: '2026-12-18T18:00:00+00:00',
    fromStatus: null,
    toStatus: null,
    amount: 100,
    balance: 250,
    comment: 'Test comment',
    invoiceId: null,
    createdBy: 'TESTUSER',
    createdName: 'Test User',
    daysInStatus: null,
    ...overrides
  }
}

async function mountRow(event: RoutingSlipEvent) {
  mockGetRoutingSlipEvents.mockResolvedValue({ items: [event] })
  const wrapper = await mountSuspended(RoutingSlipHistory, { props: { slipId: '123456789' } })
  await flushPromises()
  const [date, activity, , updatedBy] = wrapper.findAll('tbody td').map(cell => cell.text())
  return {
    date,
    activity,
    amount: wrapper.find('[data-test="event-amount"]').text(),
    balance: wrapper.find('[data-test="event-balance"]').text(),
    updatedBy
  }
}

describe('RoutingSlipHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should show the date, activity, amount, balance, and user of an event', async () => {
    const row = await mountRow(createEvent())

    expect(mockGetRoutingSlipEvents).toHaveBeenCalledWith('123456789')
    expect(row).toEqual({
      date: 'December 18, 2026',
      activity: 'Comment: Test comment',
      amount: '$100.00',
      balance: 'Balance: $250.00',
      updatedBy: 'Test User'
    })
  })

  it.each([
    [RoutingSlipEventType.STATUS_CHANGE, 'REFUND_REQUESTED', 'Status updated to: Refund Requested'],
    [RoutingSlipEventType.REFUND_STATUS_CHANGE, 'PROCESSED', 'Status updated to: Cheque Issued']
  ])('should describe %s to %s as %s', async (eventType, toStatus, expected) => {
    const { activity } = await mountRow(createEvent({ eventType, toStatus, comment: null }))
    expect(activity).toBe(expected)
  })

  it('should show only the comment for a linked routing slip', async () => {
    const comment = 'Linked to routing slip 987654321'
    const { activity } = await mountRow(createEvent({ eventType: RoutingSlipEventType.LINKED, comment }))
    expect(activity).toBe(comment)
  })

  it('should show a dash when no money moved', async () => {
    const { amount } = await mountRow(createEvent({ amount: null }))
    expect(amount).toBe('-')
  })

  it('should show changes made without a user as a system update', async () => {
    const { updatedBy } = await mountRow(createEvent({ createdName: null }))
    expect(updatedBy).toBe('System Update')
  })
})
