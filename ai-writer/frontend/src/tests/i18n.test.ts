import { describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import { LANGUAGES, SUPPORTED_LANGUAGE_CODES, toSupportedLanguage } from '@/i18n/languages'
import en from '@/i18n/locales/en/translation.json'
import ur from '@/i18n/locales/ur/translation.json'

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value }
  return Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>(
    (acc, [key, child]) => ({ ...acc, ...flatten(child, prefix ? `${prefix}.${key}` : key) }),
    {},
  )
}

const placeholders = (text: string) => (text.match(/{{\s*\w+\s*}}/g) ?? []).sort()

describe('locale files', () => {
  const english = flatten(en)

  it.each(SUPPORTED_LANGUAGE_CODES.filter((code) => code !== 'en'))(
    '%s has exactly the same keys as English',
    (code) => {
      const other = flatten(code === 'ur' ? ur : en)
      expect(Object.keys(other).sort()).toEqual(Object.keys(english).sort())
    },
  )

  it('has no empty translations and keeps interpolation placeholders', () => {
    const urdu = flatten(ur)
    for (const [key, value] of Object.entries(urdu)) {
      expect(value.trim(), key).not.toBe('')
      expect(placeholders(value), key).toEqual(placeholders(english[key] ?? ''))
    }
  })
})

describe('language registry', () => {
  it('declares English as LTR and Urdu as RTL', () => {
    expect(LANGUAGES.en.direction).toBe('ltr')
    expect(LANGUAGES.ur.direction).toBe('rtl')
  })

  it.each([
    ['ur-PK', 'ur'],
    ['en-US', 'en'],
    ['UR', 'ur'],
    ['fr', 'en'],
    [undefined, 'en'],
  ])('maps %s to %s', (input, expected) => {
    expect(toSupportedLanguage(input)).toBe(expected)
  })
})

describe('language switching', () => {
  it('updates translations, <html lang> and <html dir>', async () => {
    expect(i18n.t('nav.dashboard')).toBe('Dashboard')
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')

    await i18n.changeLanguage('ur')

    expect(i18n.t('nav.dashboard')).toBe('ڈیش بورڈ')
    expect(document.documentElement).toHaveAttribute('lang', 'ur')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')

    await i18n.changeLanguage('en')

    expect(document.documentElement).toHaveAttribute('lang', 'en')
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
  })

  it('stores the choice in localStorage', async () => {
    await i18n.changeLanguage('ur')

    expect(window.localStorage.getItem('aiwriter.language')).toBe('ur')
  })

  it('restores the stored language on a fresh page load', async () => {
    window.localStorage.setItem('aiwriter.language', 'ur')
    vi.resetModules()

    const fresh = (await import('@/i18n')).default

    expect(fresh.resolvedLanguage).toBe('ur')
    expect(fresh.t('nav.settings')).toBe('ترتیبات')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
  })
})
