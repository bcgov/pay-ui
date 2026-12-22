const currency = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' })

/** CAD amount, or '' for null / undefined. */
export function formatMoney(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : currency.format(value)
}

/** ISO timestamp shown in Pacific time, or '' when missing. */
export function formatPacificTime(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Vancouver' }) : ''
}
