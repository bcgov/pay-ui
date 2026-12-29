<script setup lang="ts">
/** A row of clickable summary cards. Clicking the selected card again clears the selection. */
export interface SummaryCard {
  key: string
  title: string
  value: string
  subtitle?: string
  help?: string
}

defineProps<{
  cards: SummaryCard[]
  selected?: string | null
}>()
defineEmits<{ select: [key: string | null] }>()
</script>

<template>
  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <button
      v-for="card in cards"
      :key="card.key"
      type="button"
      class="text-left"
      :data-testid="`card-${card.key}`"
      @click="$emit('select', selected === card.key ? null : card.key)"
    >
      <UCard :class="{ 'ring-2 ring-primary': selected === card.key }">
        <p class="text-sm font-semibold">
          {{ card.title }}
        </p>
        <p class="text-2xl font-semibold">
          {{ card.value }}
        </p>
        <p
          v-if="card.subtitle"
          class="text-sm text-gray-600"
        >
          {{ card.subtitle }}
        </p>
        <p
          v-if="card.help"
          class="mt-2 text-xs text-gray-600"
        >
          {{ card.help }}
        </p>
      </UCard>
    </button>
  </div>
</template>
