import type { RoutingSlipEvent } from '@/interfaces/routing-slip'

export default function useRoutingSlipHistory(slipId: string) {
  const payApi = usePayApi()

  const state = reactive({
    events: [] as RoutingSlipEvent[],
    loading: false
  })

  async function loadEvents(): Promise<void> {
    state.loading = true
    try {
      const response = await payApi.getRoutingSlipEvents(slipId)
      state.events = response.items
    } catch (error) {
      console.error('Error fetching routing slip events:', error)
    } finally {
      state.loading = false
    }
  }

  return {
    ...toRefs(state),
    loadEvents
  }
}
