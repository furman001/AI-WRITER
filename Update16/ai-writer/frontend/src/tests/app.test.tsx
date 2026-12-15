import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { healthyApi, jsonResponse, mockApi, overviewPayload, renderApp } from './helpers'

describe('dashboard', () => {
  it('renders English content and backend data', async () => {
    healthyApi()
    await renderApp()

    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(await screen.findByText('0.1.0')).toBeInTheDocument()
    expect(await screen.findByTestId('status-API')).toHaveTextContent('Operational')
    expect(screen.getByTestId('status-Database')).toHaveTextContent('Operational')
    expect(screen.getByText('No documents yet')).toBeInTheDocument()
    expect(screen.getByText('Document management')).toBeInTheDocument()
  })

  it('shows loading placeholders before data arrives', async () => {
    mockApi({
      '/api/v1/workspace/overview': () => new Promise<Response>(() => undefined),
      '/api/v1/ready': () => new Promise<Response>(() => undefined),
    })
    await renderApp()

    expect(screen.getAllByLabelText('Loading…').length).toBeGreaterThan(0)
  })

  it('reports an unreachable backend and offers retry', async () => {
    mockApi({})
    await renderApp()

    expect(await screen.findByTestId('status-API')).toHaveTextContent('Unreachable')
    const alerts = await screen.findAllByRole('alert')
    expect(alerts[0]).toHaveTextContent('Cannot reach the server')
    expect(within(alerts[0]!).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('shows the API as unreachable when a proxy answers 502', async () => {
    mockApi({
      '/api/v1/workspace/overview': () => new Response('Bad gateway', { status: 502 }),
      '/api/v1/ready': () => new Response('Bad gateway', { status: 502 }),
    })
    await renderApp()

    expect(await screen.findByTestId('status-API')).toHaveTextContent('Unreachable')
    expect(screen.getByTestId('status-Database')).toHaveTextContent('Unknown')
  })

  it('distinguishes "database down" from "API unreachable"', async () => {
    mockApi({
      '/api/v1/workspace/overview': () => jsonResponse(overviewPayload),
      '/api/v1/ready': () =>
        jsonResponse(
          { error: { code: 'SERVICE_UNAVAILABLE', message: 'x', request_id: 'req-db' } },
          503,
        ),
    })
    await renderApp()

    expect(await screen.findByTestId('status-Database')).toHaveTextContent('Unavailable')
    expect(screen.getByTestId('status-API')).toHaveTextContent('Operational')
  })

  it('recovers when retry succeeds', async () => {
    let healthy = false
    mockApi({
      '/api/v1/workspace/overview': () =>
        healthy
          ? jsonResponse(overviewPayload)
          : jsonResponse({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 500),
      '/api/v1/ready': () =>
        jsonResponse({ data: { status: 'ready', checks: { database: 'ok' } }, meta: {} }),
    })
    await renderApp()
    const retry = (await screen.findAllByRole('button', { name: 'Try again' }))[0]!

    healthy = true
    await userEvent.click(retry)

    expect(await screen.findByText('0.1.0')).toBeInTheDocument()
  })
})

describe('navigation', () => {
  it('navigates to settings and unknown routes show a not-found page', async () => {
    healthyApi()
    await renderApp()

    await userEvent.click(screen.getByRole('link', { name: 'Settings' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
  })

  it('renders the not-found page for unknown paths', async () => {
    healthyApi()
    await renderApp('/nope')

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/')
  })

  it('marks planned features as disabled', async () => {
    healthyApi()
    await renderApp()

    const nav = screen.getAllByRole('navigation', { name: 'Main navigation' })[0]!
    expect(within(nav).getByRole('link', { name: /Documents/ })).toHaveAttribute(
      'href',
      '/documents',
    )
    expect(within(nav).getByRole('link', { name: /Files/ })).toHaveAttribute('href', '/files')
    expect(within(nav).getAllByText('Soon').length).toBe(2)
  })

  it('opens and closes the mobile menu', async () => {
    healthyApi()
    await renderApp()

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }))
    const drawer = screen.getByTestId('mobile-drawer')
    expect(within(drawer).getByRole('link', { name: 'Settings' })).toBeInTheDocument()

    await userEvent.click(within(drawer).getByRole('link', { name: 'Settings' }))
    await waitFor(() => expect(screen.queryByTestId('mobile-drawer')).not.toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('mobile-drawer')).not.toBeInTheDocument())
  })
})

describe('multilingual interface', () => {
  it('switches to Urdu with the header selector: translations and RTL', async () => {
    healthyApi()
    await renderApp()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'ur')

    expect(await screen.findByRole('heading', { level: 1, name: 'ڈیش بورڈ' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('lang', 'ur')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(screen.getAllByRole('navigation', { name: 'مرکزی نیویگیشن' }).length).toBeGreaterThan(0)
    expect(await screen.findByText('ابھی کوئی دستاویز نہیں')).toBeInTheDocument()
    expect(window.localStorage.getItem('aiwriter.language')).toBe('ur')
  })

  it('keeps Urdu error messages and switches back to English', async () => {
    mockApi({})
    await renderApp()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'ur')
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent('سرور سے رابطہ نہیں ہو سکا')

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'زبان' }), 'en')
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
  })

  it('shows translated feature names in Urdu', async () => {
    healthyApi()
    await renderApp()

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'ur')

    expect(await screen.findByText('دستاویزات کا نظم')).toBeInTheDocument()
  })
})

describe('settings preferences', () => {
  it('saves language and theme, applies them and persists them', async () => {
    healthyApi()
    await renderApp('/settings')

    await userEvent.selectOptions(screen.getByLabelText('Appearance'), 'dark')
    await userEvent.selectOptions(screen.getByLabelText('Interface language'), 'ur')
    // The language applies immediately; the button is now labelled in Urdu.
    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'rtl'))
    expect(window.localStorage.getItem('aiwriter.language')).toBe('ur')
    await userEvent.click(screen.getByRole('button', { name: 'محفوظ کریں' }))

    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
    expect(window.localStorage.getItem('aiwriter.theme')).toBe('dark')
    expect(window.localStorage.getItem('aiwriter.language')).toBe('ur')
    expect(await screen.findByRole('status')).toHaveTextContent('ترجیحات محفوظ ہو گئیں')
  })

  it('reflects a language changed in the header inside the form', async () => {
    healthyApi()
    await renderApp('/settings')

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'ur')

    await waitFor(() =>
      expect((screen.getByLabelText('انٹرفیس کی زبان') as HTMLSelectElement).value).toBe('ur'),
    )
  })
})
