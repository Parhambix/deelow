import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ConversationsPage } from '../features/chat/ConversationsPage'

afterEach(() => {
  vi.unstubAllGlobals()
  document.cookie = 'deelow_user_csrf=; Max-Age=0; path=/'
})

describe('ConversationsPage', () => {
  it('loads a match and its messages, then sends a CSRF-protected message', async () => {
    const now = '2026-12-15T10:00:00Z'
    const messages = [{ id: 'msg-in', sender_id: 'peer-1', body: 'سلام، خوشحالم مچ شدیم.', created_at: now }]
    let postedCsrf: string | null = null
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), window.location.origin)
      if (url.pathname === '/api/v1/auth/session') {
        return new Response(JSON.stringify({ authenticated: true, onboarding_required: false, user: { id: 'me-1', phone: '', display_name: 'من' } }))
      }
      if (url.pathname === '/api/v1/social/matches') {
        return new Response(JSON.stringify([{ id: 'peer-1', match_id: 'match-1', display_name: 'آوا', age: 26, city: 'تهران', bio: null, gender: 'female', role: 'user', match_preferences: [], relationship_intents: [], interests: [], languages: [], photo_url: null, photos: [], created_at: now }]))
      }
      if (url.pathname === '/api/v1/social/matches/match-1/messages' && init?.method === 'POST') {
        postedCsrf = new Headers(init.headers).get('X-CSRF-Token')
        const body = JSON.parse(String(init.body)) as { body: string }
        const sent = { id: 'msg-out', sender_id: 'me-1', body: body.body, created_at: now }
        messages.push(sent)
        return new Response(JSON.stringify(sent), { status: 201 })
      }
      if (url.pathname === '/api/v1/social/matches/match-1/messages') return new Response(JSON.stringify(messages))
      throw new Error(`Unexpected request: ${url.pathname}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    document.cookie = 'deelow_user_csrf=csrf-test; path=/'

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = render(<MemoryRouter><QueryClientProvider client={queryClient}><ConversationsPage /></QueryClientProvider></MemoryRouter>)

    expect(await screen.findByText('سلام، خوشحالم مچ شدیم.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'متن پیام' }), { target: { value: 'من هم همین‌طور.' } })
    fireEvent.click(screen.getByRole('button', { name: 'ارسال پیام' }))

    expect(await screen.findByText('من هم همین‌طور.')).toBeInTheDocument()
    expect(postedCsrf).toBe('csrf-test')

    view.unmount()
    queryClient.clear()
  })

  it('ends a match through the API and removes its private conversation cache', async () => {
    const now = '2026-12-15T10:00:00Z'
    let activeMatches = [{ id: 'peer-1', match_id: 'match-1', display_name: 'آوا', age: 26, city: 'تهران', bio: null, gender: 'female', role: 'user', match_preferences: [], relationship_intents: [], interests: [], languages: [], photo_url: null, photos: [], created_at: now }]
    let deletedWithCsrf: string | null = null
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), window.location.origin)
      if (url.pathname === '/api/v1/auth/session') return new Response(JSON.stringify({ authenticated: true, onboarding_required: false, user: { id: 'me-1', phone: '', display_name: 'من' } }))
      if (url.pathname === '/api/v1/social/matches/match-1' && init?.method === 'DELETE') {
        deletedWithCsrf = new Headers(init.headers).get('X-CSRF-Token')
        activeMatches = []
        return new Response(JSON.stringify({ unmatched: true }))
      }
      if (url.pathname === '/api/v1/social/matches') return new Response(JSON.stringify(activeMatches))
      if (url.pathname === '/api/v1/social/matches/match-1/messages') return new Response(JSON.stringify([]))
      throw new Error(`Unexpected request: ${url.pathname}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    document.cookie = 'deelow_user_csrf=csrf-test; path=/'
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = render(<MemoryRouter><QueryClientProvider client={queryClient}><ConversationsPage /></QueryClientProvider></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'پایان مچ' }))

    expect(await screen.findByText('هنوز گفت‌وگویی نداری.')).toBeInTheDocument()
    expect(deletedWithCsrf).toBe('csrf-test')
    expect(queryClient.getQueryData(['social-messages', 'match-1'])).toBeUndefined()

    view.unmount()
    queryClient.clear()
  })
})
