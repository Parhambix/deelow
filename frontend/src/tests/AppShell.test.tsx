import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '../layouts/AppShell'

vi.mock('../components/PWAUpdatePrompt', () => ({ PWAUpdatePrompt: () => null }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderShell(client: QueryClient) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(),
  })))
  vi.stubGlobal('scrollTo', vi.fn())
  const router = createMemoryRouter([{
    path: '/app',
    element: <AppShell />,
    children: [{ path: 'events', element: <p>صفحهٔ رویدادها</p> }],
  }], { initialEntries: ['/app/events'] })
  return render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
}

describe('AppShell session recovery', () => {
  it('does not erase public events when the session check returns a server error', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const events = [{ slug: 'event-test' }]
    client.setQueryData(['public-events'], events)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('unavailable', { status: 503 })))
    const view = renderShell(client)
    await screen.findByText(/ارتباط با سرور برقرار نشد/)
    expect(client.getQueryData(['public-events'])).toEqual(events)
    view.unmount()
    client.clear()
  })

  it('preserves sign-in and public data through a transient session failure', async () => {
    let failSession = false
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const events = [{ slug: 'event-test' }]
    client.setQueryData(['public-events'], events)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/session')) {
        return failSession
          ? new Response('unavailable', { status: 503 })
          : new Response(JSON.stringify({ authenticated: true, onboarding_required: false, user: { id: 'test-user', phone: '', display_name: null } }))
      }
      return new Response(JSON.stringify({ items: [], unread_count: 0 }))
    }))
    const view = renderShell(client)
    await waitFor(() => expect(screen.getByRole('button', { name: 'اعلان‌ها' })).toBeEnabled())
    failSession = true
    await act(async () => { await client.invalidateQueries({ queryKey: ['auth-session'] }) })
    await screen.findByText(/ارتباط با سرور برقرار نشد/)
    expect(screen.getByRole('button', { name: 'اعلان‌ها' })).toBeEnabled()
    expect(client.getQueryData(['public-events'])).toEqual(events)
    view.unmount()
    client.clear()
  })
})
