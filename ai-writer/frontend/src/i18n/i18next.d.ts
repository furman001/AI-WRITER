import type en from './locales/en/translation.json'

// Makes t('...') keys and interpolation variables type-checked against the English file.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: { translation: typeof en }
  }
}
