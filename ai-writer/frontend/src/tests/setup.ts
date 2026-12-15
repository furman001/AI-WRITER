import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import i18n from '@/i18n'

// jsdom has no matchMedia; the theme code needs it for the "system" option.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
})

beforeEach(async () => {
  window.localStorage.clear()
  document.documentElement.className = ''
  document.documentElement.style.colorScheme = ''
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// jsdom has no layout engine; ProseMirror asks for these when it scrolls the caret into view.
const noRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] })
const emptyRect = () => new DOMRect(0, 0, 0, 0)
Range.prototype.getClientRects = noRects as unknown as Range['getClientRects']
Range.prototype.getBoundingClientRect = emptyRect
document.elementFromPoint = () => null
