export const DOLLAR_CURRENCIES = new Set([
  'USD',
  'CAD',
  'AUD',
  'NZD',
  'SGD',
  'HKD',
  'MXN',
  'TWD',
  'ARS',
  'CLP',
  'COP',
])

export function symbolSizeClass(symbol: string): string {
  const length = symbol.trim().length
  if (length <= 1) return 'text-[0.8125rem]'
  if (length === 2) return 'text-[0.6875rem] tracking-tight'
  if (length === 3) return 'text-[0.5625rem] tracking-tighter'
  return 'text-[0.5rem] tracking-tighter'
}
