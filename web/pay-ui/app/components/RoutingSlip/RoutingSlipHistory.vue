<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { RoutingSlipEvent } from '@/interfaces/routing-slip'
import useRoutingSlipHistory from '@/composables/viewRoutingSlip/useRoutingSlipHistory'
import CommonUtils from '@/utils/common-util'
import { ChequeRefundStatus, RoutingSlipEventType } from '@/utils/constants'

interface Props {
  slipId: string
}

const props = defineProps<Props>()

const { t } = useI18n()
const { events, loading, loadEvents } = useRoutingSlipHistory(props.slipId)

function getRSEventDisplayString(event: RoutingSlipEvent): string {
  const i18nKey = `enum.RoutingSlipEventType.${event.eventType}`
  const status = event.toStatus || ''

  switch (event.eventType) {
    case RoutingSlipEventType.STATUS_CHANGE:
      return t(i18nKey, { status: t(`enum.SlipStatus.${status}`, status) })
    case RoutingSlipEventType.REFUND_STATUS_CHANGE:
      return t(i18nKey, { status: ChequeRefundStatus.find(item => item.code === status)?.text || status })
    case RoutingSlipEventType.COMMENT:
      return t(i18nKey, { comment: event.comment })
    case RoutingSlipEventType.LINKED:
      return event.comment ?? ''
    default:
      return t(i18nKey, event.eventType)
  }
}

function getDisplayAmount(amount: number | null): string {
  return amount === null ? '-' : CommonUtils.formatAmount(amount)
}

defineExpose({ refresh: loadEvents })

onMounted(loadEvents)

const columns = computed<TableColumn<RoutingSlipEvent>[]>(() => [
  {
    accessorKey: 'eventDate',
    header: t('page.viewRoutingSlip.routingSlipHistory.date'),
    meta: { class: { th: 'w-[16%]', td: 'w-[16%]' } }
  },
  {
    id: 'activity',
    header: t('page.viewRoutingSlip.routingSlipHistory.activity'),
    meta: { class: { th: 'w-[42%]', td: 'w-[42%] whitespace-normal' } }
  },
  {
    accessorKey: 'amount',
    header: t('page.viewRoutingSlip.routingSlipHistory.amount'),
    meta: { class: { th: 'w-[20%] text-right', td: 'w-[20%] text-right' } }
  },
  {
    accessorKey: 'createdName',
    header: t('page.viewRoutingSlip.routingSlipHistory.updatedBy'),
    meta: { class: { th: 'w-[22%]', td: 'w-[22%] whitespace-normal' } }
  }
])
</script>

<template>
  <div class="bg-white rounded shadow-sm">
    <div class="card-title flex items-center px-6 py-5">
      <UIcon name="i-mdi-format-list-bulleted" class="text-primary text-2xl mr-2" />
      <p class="font-bold text-gray-900">
        {{ $t('page.viewRoutingSlip.routingSlipHistory.title') }}
      </p>
    </div>
    <UTable
      :data="events"
      :columns="columns"
      :loading="loading"
      class="history-table"
    >
      <template #eventDate-cell="{ row }">
        <span class="font-bold">
          {{ CommonUtils.formatDisplayDate(row.original.eventDate, 'MMMM d, yyyy') }}
        </span>
      </template>

      <template #activity-cell="{ row }">
        <span class="font-bold whitespace-pre-line break-words">{{ getRSEventDisplayString(row.original) }}</span>
      </template>

      <template #amount-cell="{ row }">
        <div class="font-bold" data-test="event-amount">
          {{ getDisplayAmount(row.original.amount) }}
        </div>
        <div class="text-sm" data-test="event-balance">
          {{ $t('page.viewRoutingSlip.routingSlipHistory.balance', {
            amount: CommonUtils.formatAmount(row.original.balance)
          }) }}
        </div>
      </template>

      <template #createdName-cell="{ row }">
        {{ row.original.createdName || $t('page.viewRoutingSlip.routingSlipHistory.systemUpdate') }}
      </template>

      <template #loading>
        <div class="text-center py-8">
          {{ $t('page.viewRoutingSlip.routingSlipHistory.loading') }}
        </div>
      </template>

      <template #empty>
        <div class="text-center py-8">
          {{ $t('page.viewRoutingSlip.routingSlipHistory.empty') }}
        </div>
      </template>
    </UTable>
  </div>
</template>

<style lang="scss" scoped>
@use '~/assets/scss/basic-table.scss';
@use '~/assets/scss/card.scss';

:deep(.history-table table) {
  table-layout: fixed;
}

:deep(.history-table td) {
  vertical-align: top;
}
</style>
