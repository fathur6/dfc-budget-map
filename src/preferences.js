import { translations } from './translations.js'

export const languages = [
  ['en', 'English', 'en-MY'],
  ['ms', 'Bahasa Melayu', 'ms-MY'],
  ['id', 'Bahasa Indonesia', 'id-ID'],
  ['th', 'ไทย', 'th-TH-u-ca-gregory'],
]
export const currencies = Intl.supportedValuesOf?.('currency') ?? ['AUD', 'CAD', 'EUR', 'GBP', 'IDR', 'INR', 'JPY', 'MYR', 'NZD', 'SGD', 'THB', 'USD']
export const timeZones = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [
  'America/Los_Angeles', 'America/New_York', 'Asia/Bangkok', 'Asia/Jakarta', 'Asia/Kuala_Lumpur',
  'Asia/Manila', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London',
])]
const storageKey = 'dfc-budget-map:preferences'
const defaults = { language: 'en', theme: 'dark', currency: 'MYR', timeZone: 'Asia/Kuala_Lumpur' }
let active = defaults

export function readPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    return {
      language: languages.some(([code]) => code === saved?.language) ? saved.language : defaults.language,
      theme: saved?.theme === 'light' ? 'light' : defaults.theme,
      currency: currencies.includes(saved?.currency) ? saved.currency : defaults.currency,
      timeZone: timeZones.includes(saved?.timeZone) ? saved.timeZone : defaults.timeZone,
      ...(saved?.hideAmounts === true && { hideAmounts: true }),
      ...(saved?.dailyTransactions === true && { dailyTransactions: true }),
      ...(Array.isArray(saved?.transactionShortcuts) && saved.transactionShortcuts.length === 4
        && saved.transactionShortcuts.every(id => typeof id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(id))
        && new Set(saved.transactionShortcuts).size === 4
        && { transactionShortcuts: saved.transactionShortcuts }),
      ...(Array.isArray(saved?.transactionShortcutIcons) && saved.transactionShortcutIcons.length === 4
        && saved.transactionShortcutIcons.every(icon => typeof icon === 'string' && /^[a-z]{1,24}$/.test(icon))
        && { transactionShortcutIcons: saved.transactionShortcutIcons }),
    }
  } catch {
    return defaults
  }
}

export function applyPreferences(preferences) {
  active = preferences
  document.documentElement.lang = preferences.language
  document.documentElement.dataset.theme = preferences.theme
  document.documentElement.dataset.hideAmounts = String(amountsHidden())
}

export function savePreferences(preferences) {
  applyPreferences(preferences)
  try { localStorage.setItem(storageKey, JSON.stringify(preferences)) } catch { /* Session preferences still apply. */ }
}

export function appLocale() {
  return languages.find(([code]) => code === active.language)[2]
}

export const amountsHidden = () => active.hideAmounts === true
export const appCurrency = () => active.currency
export const appTimeZone = () => active.timeZone
export const timeZoneLabel = zone => zone === defaults.timeZone ? t('Malaysia time') : zone.replaceAll('_', ' ')

export function t(message, values) {
  const catalog = translations[active.language]
  const translated = catalog && Object.hasOwn(catalog, message) ? catalog[message] : message
  return values ? translated.replace(/\{(\w+)\}/g, (token, key) => values[key] ?? token) : translated
}
