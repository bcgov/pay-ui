<script setup lang="ts">
import { formatPacificTime } from '~/utils/format'

/** Filters on the left (default slot), "Checked {time}" and a Refresh button on the right. */
defineProps<{
  generatedAt?: string | null
  loading?: boolean
}>()
defineEmits<{ refresh: [] }>()
</script>

<template>
  <div class="flex flex-wrap items-end gap-4">
    <slot />
    <div class="ml-auto flex items-center gap-3">
      <span
        v-if="generatedAt"
        class="text-sm text-gray-600"
      >
        {{ $t('dashboard.generated', { time: formatPacificTime(generatedAt) }) }}
      </span>
      <UButton
        icon="i-mdi-refresh"
        variant="outline"
        :label="$t('dashboard.refresh')"
        :loading="loading"
        data-testid="refresh"
        @click="$emit('refresh')"
      />
    </div>
  </div>
</template>
