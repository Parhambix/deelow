import { readJson } from './network'

const apiBase = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')

export type SocialProfile = {
  id: string
  display_name: string | null
  age: number
  city: string | null
  bio: string | null
  gender: 'female' | 'male'
  role: 'user' | 'admin'
  match_preferences: string[]
  relationship_intents: string[]
  interests: string[]
  languages: string[]
  photo_url: string | null
  photos: Array<{ id: string; slot: number; image_url: string; url: string }>
  liked?: boolean
}
export type DiscoverResult = { items: SocialProfile[] }
export type SocialMatch = SocialProfile & { match_id: string; created_at: string }
export type SocialMessage = { id: string; sender_id: string; body: string; created_at: string }
export type LikeResult = { liked: true; matched: boolean; new_match: boolean; match_id: string | null }

function csrfToken() {
  return document.cookie.split('; ').find((part) => part.startsWith('deelow_user_csrf='))?.split('=').slice(1).join('=') ?? ''
}

function localizedError(code?: string, fallback?: string): string {
  const messages: Record<string, string> = {
    auth_required: '\u0628\u0631\u0627\u06cc \u0627\u062f\u0627\u0645\u0647 \u0648\u0627\u0631\u062f \u062d\u0633\u0627\u0628\u062a \u0634\u0648.',
    profile_approval_required: '\u067e\u0631\u0648\u0641\u0627\u06cc\u0644\u062a \u0628\u0627\u06cc\u062f \u062a\u0623\u06cc\u06cc\u062f \u0634\u0648\u062f.',
    gender_required: '\u062c\u0646\u0633\u06cc\u062a \u067e\u0631\u0648\u0641\u0627\u06cc\u0644 \u062a\u0627\u06cc\u06cc\u062f \u0634\u062f\u0647 \u0646\u06cc\u0633\u062a.',
    profile_unavailable: '\u0627\u06cc\u0646 \u067e\u0631\u0648\u0641\u0627\u06cc\u0644 \u062f\u06cc\u06af\u0631 \u062f\u0631 \u062f\u0633\u062a\u0631\u0633 \u0646\u06cc\u0633\u062a.',
    conversation_unavailable: '\u0627\u06cc\u0646 \u06af\u0641\u062a\u06af\u0648 \u062f\u06cc\u06af\u0631 \u062f\u0631 \u062f\u0633\u062a\u0631\u0633 \u0646\u06cc\u0633\u062a.',
    csrf_validation_failed: '\u062f\u0631\u062e\u0648\u0627\u0633\u062a \u0627\u0645\u0646 \u0646\u0628\u0648\u062f. \u0635\u0641\u062d\u0647 \u0631\u0627 \u0628\u0631\u0648\u0632 \u06a9\u0646.',
    message_must_not_be_blank: '\u067e\u06cc\u0627\u0645 \u062e\u0627\u0644\u06cc \u0627\u0633\u062a.',
    cannot_like_self: '\u0646\u0645\u06cc\u200c\u062a\u0648\u0627\u0646\u06cc \u067e\u0631\u0648\u0641\u0627\u06cc\u0644 \u062e\u0648\u062f\u062a \u0631\u0627 \u0644\u0627\u06cc\u06a9 \u06a9\u0646\u06cc.',
    cannot_block_self: '\u0646\u0645\u06cc\u200c\u062a\u0648\u0627\u0646\u06cc \u062e\u0648\u062f\u062a \u0631\u0627 \u0628\u0644\u0627\u06a9 \u06a9\u0646\u06cc.',
    match_not_found: '\u0627\u06cc\u0646 \u0645\u0686 \u062f\u06cc\u06af\u0631 \u062f\u0631 \u062f\u0633\u062a\u0631\u0633 \u0646\u06cc\u0633\u062a.',
  }
  return messages[code ?? ''] ?? fallback ?? '\u0627\u0631\u062a\u0628\u0627\u0637 \u0628\u0627 \u0633\u0631\u0648\u0631 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062f. \u062f\u0648\u0628\u0627\u0631\u0647 \u062a\u0644\u0627\u0634 \u06a9\u0646.'
}

async function socialRequest<T>(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body) headers.set('Content-Type', 'application/json')
  if (init.method && init.method !== 'GET') headers.set('X-CSRF-Token', csrfToken())
  const url = `${apiBase}/api/v1/social${path}`
  const options: RequestInit = { ...init, headers, credentials: 'include', ...(signal ? { signal } : {}) }
  const { response, data } = !init.method || init.method === 'GET'
    ? await readJson(url, options)
    : await fetch(url, options).then(async response => ({ response, data: await response.json().catch(() => null) }))
  if (!response.ok) throw new Error(localizedError(data?.detail?.code, data?.detail?.message))
  return data as T
}

export const fetchDiscover = (signal?: AbortSignal) => socialRequest<DiscoverResult>('/discover', {}, signal)
export const fetchMatches = (signal?: AbortSignal) => socialRequest<SocialMatch[]>('/matches', {}, signal)
export const fetchMessages = (matchId: string, signal?: AbortSignal) => socialRequest<SocialMessage[]>(`/matches/${encodeURIComponent(matchId)}/messages`, {}, signal)
export const likeProfile = (userId: string) => socialRequest<LikeResult>(`/likes/${encodeURIComponent(userId)}`, { method: 'POST' })
export const blockProfile = (userId: string) => socialRequest<{ blocked: true }>(`/blocks/${encodeURIComponent(userId)}`, { method: 'POST' })
export const unmatch = (matchId: string) => socialRequest<{ unmatched: true }>(`/matches/${encodeURIComponent(matchId)}`, { method: 'DELETE' })
export const sendMessage = (matchId: string, body: string) => socialRequest<SocialMessage>(`/matches/${encodeURIComponent(matchId)}/messages`, { method: 'POST', body: JSON.stringify({ body }) })


export type LikesResult = {
  received: SocialProfile[]
  sent: SocialProfile[]
}

export const fetchLikes = (signal?: AbortSignal) =>
  socialRequest<LikesResult>('/likes', {}, signal)
