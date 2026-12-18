import type { RoutingSlipEvent } from '@/interfaces/routing-slip'
import { useDebounceFn } from '@vueuse/core'
import { UI_CONSTANTS } from '@/utils/constants'

export default function useRoutingSlipHistory(slipId: string) {
  const payApi = usePayApi()
  const { store } = useRoutingSlipStore()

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

  const refresh = useDebounceFn(loadEvents, UI_CONSTANTS.DEBOUNCE_DELAY_MS)

  // When routing slip changes - trigger refresh of history
  watch(() => store.routingSlip, () => refresh())

  return {
    ...toRefs(state),
    loadEvents,
    refresh
  }
}
