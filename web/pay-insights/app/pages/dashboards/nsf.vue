<script setup lang="ts">
/**
 * NSF dashboard (bcgov/entity#35944): one row per account with a bad PAD / NSF state,
 * expandable to the invoice numbers behind it. Data comes from /api/v1/dashboards/nsf.
 */
import { formatMoney } from '~/utils/format'
import type { SummaryCard } from '~/components/SummaryCards.vue'
import type { TableColumn } from '~/components/ExpandableTable.vue'

type Category = 'swallowedReturn' | 'redebitCycle' | 'padStop' | 'suspendedZero'

const CATEGORIES: Category[] = ['swallowedReturn', 'redebitCycle', 'padStop', 'suspendedZero']
const LOOKBACK_DAYS = [30, 90, 365, 0] // 0 = all time
const ALL = '__all__'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const localePath = useLocalePath()

useHead({ title: t('page.nsf.title') })

setBreadcrumbs([
  staffDashboardBreadcrumb(),
  { label: 'PAY Insights', to: localePath('/') },
  { label: t('page.nsf.h1') }
])

// Filters live in the URL, so the view can be bookmarked or shared
const lookbackDays = computed(() => Number(route.query.lookbackDays ?? 90))
const category = computed(() => (route.query.category as Category | undefined) ?? ALL)
const refresh = ref(false)

const apiQuery = computed(() => ({ lookbackDays: lookbackDays.value, ...(refresh.value ? { refresh: '1' } : {}) }))
const { data, status, error, refresh: refetch } = useFetch('/api/v1/dashboards/nsf', {
  query: apiQuery,
  lazy: true,
  server: false
})

async function rebuild() {
  refresh.value = true
  await refetch()
  refresh.value = false
}

function setQuery(patch: Record<string, string | undefined>) {
  router.replace({ query: { ...route.query, ...patch } })
}

const lookbackItems = LOOKBACK_DAYS.map(days => ({
  value: days,
  label: days ? t('page.nsf.days', { count: days }) : t('page.nsf.allTime')
}))
const categoryItems = [
  { value: ALL, label: t('page.nsf.all') },
  ...CATEGORIES.map(c => ({ value: c, label: t(`page.nsf.categories.${c}`) }))
]

const accounts = computed(() => (data.value?.accounts ?? [])
  .filter(account => category.value === ALL || account.categories.includes(category.value as Category))
  .map(account => ({
    ...account,
    findings: category.value === ALL
      ? account.findings
      : account.findings.filter(f => f.category === category.value)
  })))

type Account = NonNullable<typeof data.value>['accounts'][number]

const cards = computed<SummaryCard[]>(() => CATEGORIES.map((c) => {
  const summary = data.value?.summary[c]
  return {
    key: c,
    title: t(`page.nsf.categories.${c}`),
    value: t('page.nsf.accounts', { count: summary?.accounts ?? 0 }),
    // Suspended-$0 accounts have no invoice numbers or amount to show
    subtitle: c === 'suspendedZero' || !summary
      ? undefined
      : `${t('page.nsf.numbers', { count: summary.numbers })} · ${formatMoney(summary.amount)}`,
    help: t(`page.nsf.categoryHelp.${c}`)
  }
}))

const columns: TableColumn[] = [
  { key: 'account', label: t('page.nsf.account') },
  { key: 'categories', label: t('page.nsf.issues') },
  { key: 'maxReturns', label: t('page.nsf.maxReturns'), align: 'right' },
  { key: 'casAmountDue', label: t('page.nsf.casDue'), align: 'right' },
  { key: 'lastActivity', label: t('page.nsf.lastActivity') }
]
const detailColumns: TableColumn[] = [
  { key: 'category', label: t('page.nsf.issues') },
  { key: 'invoiceNumber', label: t('page.nsf.invoiceNumber'), class: 'font-mono' },
  { key: 'payAmount', label: t('page.nsf.payAmount'), align: 'right' },
  { key: 'casAmountDue', label: t('page.nsf.casDue'), align: 'right' },
  { key: 'casVerdict', label: t('page.nsf.casVerdict') },
  { key: 'returns', label: t('page.nsf.returns'), align: 'right' },
  { key: 'lastActivity', label: t('page.nsf.lastActivity') },
  { key: 'detail', label: t('page.nsf.detail') }
]

const badgeColor: Record<Category, 'error' | 'warning' | 'info' | 'neutral'> = {
  swallowedReturn: 'error',
  redebitCycle: 'warning',
  padStop: 'info',
  suspendedZero: 'neutral'
}
</script>

<template>
  <section class="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-10">
    <div>
      <NuxtLink
        :to="localePath('/')"
        class="text-sm text-primary underline"
      >
        {{ $t('page.report.back') }}
      </NuxtLink>
      <h1 class="mt-2 text-2xl font-semibold">
        {{ $t('page.nsf.h1') }}
      </h1>
      <p class="mt-2 text-gray-600">
        {{ $t('page.nsf.description') }}
      </p>
    </div>

    <DashboardToolbar
      :generated-at="data?.generatedAt"
      :loading="status === 'pending'"
      @refresh="rebuild"
    >
      <UFormField :label="$t('page.nsf.lookback')">
        <USelect
          :model-value="lookbackDays"
          :items="lookbackItems"
          class="w-40"
          data-testid="filter-lookback"
          @update:model-value="value => setQuery({ lookbackDays: String(value) })"
        />
      </UFormField>
      <UFormField :label="$t('page.nsf.category')">
        <USelect
          :model-value="category"
          :items="categoryItems"
          class="w-56"
          data-testid="filter-category"
          @update:model-value="value => setQuery({ category: value === ALL ? undefined : String(value) })"
        />
      </UFormField>
    </DashboardToolbar>

    <p
      v-if="data && !data.cfsChecked"
      class="text-sm text-amber-700"
      data-testid="cfs-off"
    >
      {{ $t('page.nsf.cfsOff') }}
    </p>

    <div
      v-if="status === 'pending' && !data"
      class="flex flex-col gap-4"
    >
      <p class="text-sm text-gray-600">
        {{ $t('page.nsf.loading') }}
      </p>
      <div class="grid gap-4 sm:grid-cols-4">
        <USkeleton
          v-for="n in 4"
          :key="n"
          class="h-28"
        />
      </div>
      <USkeleton class="h-64" />
    </div>

    <p
      v-else-if="error && !data"
      class="text-red-600"
    >
      {{ error.statusCode === 403 ? $t('dashboard.forbidden') : $t('page.nsf.error') }}
    </p>

    <template v-else-if="data">
      <SummaryCards
        :cards="cards"
        :selected="category === ALL ? null : category"
        class="transition-opacity"
        :class="{ 'opacity-50': status === 'pending' }"
        @select="key => setQuery({ category: key ?? undefined })"
      />

      <UCard :class="{ 'opacity-50': status === 'pending' }">
        <p
          v-if="!accounts.length"
          class="text-gray-600"
        >
          {{ $t('page.nsf.empty') }}
        </p>
        <ExpandableTable
          v-else
          :columns="columns"
          :rows="accounts"
          :row-key="(account: Account) => account.authAccountId"
          :detail-columns="detailColumns"
          :detail-rows="(account: Account) => account.findings"
          data-testid="nsf-accounts"
        >
          <template #cell-account="{ row }">
            <span class="font-semibold">{{ row.authAccountId }}</span>
            <span class="ml-2 text-gray-600">{{ row.accountName }}</span>
          </template>
          <template #cell-categories="{ row }">
            <div class="inline-flex flex-wrap gap-1">
              <UBadge
                v-for="c in row.categories"
                :key="c"
                :color="badgeColor[c]"
                variant="subtle"
                :label="$t(`page.nsf.categories.${c}`)"
              />
            </div>
          </template>
          <template #cell-maxReturns="{ row }">
            {{ row.maxReturns || '' }}
          </template>
          <template #cell-casAmountDue="{ row }">
            {{ row.casAmountDue ? formatMoney(row.casAmountDue) : '' }}
          </template>
          <template #detail-category="{ row }">
            {{ $t(`page.nsf.categories.${row.category}`) }}
          </template>
          <template #detail-payAmount="{ row }">
            {{ formatMoney(row.payAmount) }}
          </template>
          <template #detail-casAmountDue="{ row }">
            {{ formatMoney(row.casAmountDue) }}
          </template>
          <template #detail-casVerdict="{ row }">
            {{ row.casVerdict ? $t(`page.nsf.verdicts.${row.casVerdict}`) : '' }}
          </template>
        </ExpandableTable>
      </UCard>
      <p
        class="text-sm text-gray-600"
        data-testid="returns-note"
      >
        {{ $t('page.nsf.returnsNote') }}
      </p>
    </template>
  </section>
</template>
