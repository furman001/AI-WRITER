import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/** The e2e suite mocks the API so it runs without a backend or database. */
async function mockApi(page: Page) {
  await page.route('**/api/v1/workspace/overview', (route) =>
    route.fulfill({
      json: {
        data: {
          app_name: 'AI Writer',
          version: '0.1.0',
          environment: 'development',
          api_version: 'v1',
          features: [{ key: 'documents', available: false, planned_phase: 4 }],
        },
        meta: { request_id: 'e2e-overview' },
      },
    }),
  )
  await page.route('**/api/v1/ready', (route) =>
    route.fulfill({
      json: {
        data: { status: 'ready', checks: { database: 'ok' } },
        meta: { request_id: 'e2e-ready' },
      },
    }),
  )
}

test.beforeEach(async ({ page }) => {
  await mockApi(page)
})

test('renders the English dashboard in LTR with the sidebar on the left', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
  await expect(page.getByTestId('status-API')).toHaveText('Operational')

  const sidebar = await page.getByTestId('desktop-sidebar').boundingBox()
  expect(sidebar?.x).toBe(0)
})

test('switches to Urdu, mirrors the layout, and remembers the choice after reload', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ur')

  await expect(page.getByRole('heading', { level: 1, name: 'ڈیش بورڈ' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ur')

  // RTL: the sidebar sits on the right edge of the viewport.
  const viewport = page.viewportSize()
  const sidebar = await page.getByTestId('desktop-sidebar').boundingBox()
  expect(sidebar).not.toBeNull()
  expect(Math.round((sidebar?.x ?? 0) + (sidebar?.width ?? 0))).toBe(viewport?.width)

  // No horizontal overflow in RTL.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  expect(overflow).toBe(false)

  await page.reload()

  await expect(page.getByRole('heading', { level: 1, name: 'ڈیش بورڈ' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
})

test('navigation and the settings form work in Urdu', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ur')

  await page.getByRole('link', { name: 'ترتیبات' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'ترتیبات' })).toBeVisible()

  await page.getByLabel('ظاہری انداز').selectOption('dark')
  await page.getByRole('button', { name: 'محفوظ کریں' }).click()

  await expect(page.getByRole('status')).toHaveText('ترجیحات محفوظ ہو گئیں')
  await expect(page.locator('html')).toHaveClass(/dark/)
})

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 780 } })

  test('drawer opens from the start edge in both directions', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('desktop-sidebar')).toBeHidden()

    await page.getByRole('button', { name: 'Open navigation menu' }).click()
    const ltrDrawer = await page.getByTestId('mobile-drawer').boundingBox()
    expect(ltrDrawer?.x).toBe(0)
    await page.keyboard.press('Escape')

    await page.getByRole('combobox', { name: 'Language' }).selectOption('ur')
    await page.getByRole('button', { name: 'نیویگیشن مینو کھولیں' }).click()
    const rtlDrawer = await page.getByTestId('mobile-drawer').boundingBox()
    expect(Math.round((rtlDrawer?.x ?? 0) + (rtlDrawer?.width ?? 0))).toBe(390)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)
  })
})

test('language chosen in the settings form applies immediately and survives a reload', async ({
  page,
}) => {
  await page.goto('/settings')
  await page.locator('#pref-language').selectOption('ur')

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ur')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
})
