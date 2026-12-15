import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EventsPage } from '../features/events/EventsPage'

afterEach(() => vi.unstubAllGlobals())

describe('EventsPage', () => {
  it('shows the current landing copy and an honest empty state when no events are published', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] } as Response)
    vi.stubGlobal('fetch', fetchMock)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={queryClient}><EventsPage /></QueryClientProvider>)
    expect(screen.getByRole('heading', { name: /قرار نیست فقط\s*مچ بشیم\./ })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'قرار بعدی، نزدیکه.' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /ثبت‌نام در رویداد/ })).not.toBeInTheDocument()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/^\/api\/v1\/events\?limit=50$/),
        expect.objectContaining({ credentials: 'include' }),
      )
    })
    queryClient.clear()
  })
})
