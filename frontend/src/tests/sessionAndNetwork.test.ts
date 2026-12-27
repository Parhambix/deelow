import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchOptionalAuthSession } from '../services/auth'
import { readJson, READ_TIMEOUT_MS } from '../services/network'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('session and startup reads', () => {
  it('only treats a confirmed auth-required response as signed out', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: { code: 'auth_required' } }), { status: 401 }))
      .mockResolvedValueOnce(new Response('gateway unavailable', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('network failed'))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchOptionalAuthSession()).resolves.toBeNull()
    await expect(fetchOptionalAuthSession()).rejects.toThrow()
    await expect(fetchOptionalAuthSession()).rejects.toThrow()
  })

  it('rejects a hung response body by the read deadline', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: () => new Promise(() => {}),
    }))
    const read = readJson('/api/v1/events')
    const rejected = expect(read).rejects.toThrow('پاسخ سرور بیش از حد طول کشید')
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS)
    await rejected
  })

  it('returns successful data and preserves cookie credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      authenticated: true, onboarding_required: false, user: { id: 'test-user', phone: '', display_name: null },
    })))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchOptionalAuthSession()).resolves.toMatchObject({ authenticated: true })
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/session', expect.objectContaining({ credentials: 'include' }))
  })
})
