<script setup lang="ts" generic="Row extends object, Detail extends object">
/**
 * A table whose rows open to a nested detail table.
 * Cells show `row[column.key]` unless a slot overrides them: `#cell-<key>="{ row }"` for the main
 * table and `#detail-<key>="{ row, parent }"` for the detail table.
 */
export interface TableColumn {
  key: string
  label: string
  align?: 'left' | 'right'
  class?: string
}

const props = defineProps<{
  columns: TableColumn[]
  rows: Row[]
  rowKey: (row: Row) => string
  detailColumns: TableColumn[]
  detailRows: (row: Row) => Detail[]
}>()

const expanded = ref(new Set<string>())
function toggle(key: string) {
  const next = new Set(expanded.value)
  if (next.has(key)) {
    next.delete(key)
  } else {
    next.add(key)
  }
  expanded.value = next
}

const value = (item: object, key: string) => (item as Record<string, unknown>)[key]
const alignClass = (column: TableColumn) => (column.align === 'right' ? 'text-right' : '')
const keyed = computed(() => props.rows.map(row => ({ row, key: props.rowKey(row) })))
</script>

<template>
  <table class="w-full text-sm">
    <thead class="text-left text-gray-600">
      <tr>
        <th
          v-for="column in columns"
          :key="column.key"
          class="py-2 pr-4"
          :class="alignClass(column)"
        >
          {{ column.label }}
        </th>
      </tr>
    </thead>
    <tbody>
      <template
        v-for="{ row, key } in keyed"
        :key="key"
      >
        <tr
          class="cursor-pointer border-t hover:bg-gray-50"
          :data-testid="`row-${key}`"
          @click="toggle(key)"
        >
          <td
            v-for="(column, index) in columns"
            :key="column.key"
            class="py-2 pr-4"
            :class="[alignClass(column), column.class]"
          >
            <UIcon
              v-if="index === 0"
              :name="expanded.has(key) ? 'i-mdi-chevron-down' : 'i-mdi-chevron-right'"
              class="align-middle"
            />
            <slot
              :name="`cell-${column.key}`"
              :row="row"
            >
              {{ value(row, column.key) }}
            </slot>
          </td>
        </tr>
        <tr v-if="expanded.has(key)">
          <td
            :colspan="columns.length"
            class="bg-gray-50 px-6 pb-4"
          >
            <table class="w-full text-xs">
              <thead class="text-left text-gray-600">
                <tr>
                  <th
                    v-for="column in detailColumns"
                    :key="column.key"
                    class="py-1 pr-3"
                    :class="alignClass(column)"
                  >
                    {{ column.label }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(detail, index) in detailRows(row)"
                  :key="index"
                  class="border-t"
                >
                  <td
                    v-for="column in detailColumns"
                    :key="column.key"
                    class="py-1 pr-3"
                    :class="[alignClass(column), column.class]"
                  >
                    <slot
                      :name="`detail-${column.key}`"
                      :row="detail"
                      :parent="row"
                    >
                      {{ value(detail, column.key) }}
                    </slot>
                  </td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </template>
    </tbody>
  </table>
</template>
