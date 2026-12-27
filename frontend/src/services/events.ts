import { z } from 'zod'
import { readJson } from './network'

const eventSchema = z.object({
  slug: z.string(),
  title: z.string(),
  stage: z.string(),
  description: z.string(),
  starts_at: z.string().nullable(),
  ends_at: z.string().nullable(),
  price_toman: z.number().int().nonnegative().nullable(),
  payment_required: z.boolean().optional().default(true),
  cover_media_key: z.string().min(1),
  female_capacity: z.number().int().nonnegative().nullable().optional(),
  male_capacity: z.number().int().nonnegative().nullable().optional(),
  female_registered: z.number().int().nonnegative().optional().default(0),
  male_registered: z.number().int().nonnegative().optional().default(0),
})

const eventsSchema = z.array(eventSchema)
export type PublicEvent = z.infer<typeof eventSchema>

const participantsSchema = z.object({
  event_id: z.number(),
  participants: z.array(z.object({
    id: z.string(), display_name: z.string().nullable(), age: z.number(),
    gender: z.enum(['female', 'male']), photo_url: z.string().nullable(), role: z.enum(['user', 'admin']).optional().default('user'),
  })),
})
export type PublicEventParticipants = z.infer<typeof participantsSchema>

const apiBase = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')

export function eventCoverUrl(key: string): string {
  if (/^https?:\/\//i.test(key)) return key
  return `${apiBase}${key.startsWith('/') ? key : `/${key}`}`
}

export async function fetchPublicEvents(stage?: string, signal?: AbortSignal): Promise<PublicEvent[]> {
  const params = new URLSearchParams()
  if (stage) params.set('stage', stage)
  params.set('limit', '50')
  const query = params.size > 0 ? `?${params.toString()}` : ''
  const { response, data } = await readJson(`${apiBase}/api/v1/events${query}`, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  })
  if (!response.ok) throw new Error(`events_request_failed_${response.status}`)
  return eventsSchema.parse(data)
}

export async function fetchEventParticipants(slug: string, signal?: AbortSignal): Promise<PublicEventParticipants> {
  const { response, data } = await readJson(`${apiBase}/api/v1/events/${encodeURIComponent(slug)}/participants`, {
    credentials: 'include', headers: { Accept: 'application/json' }, ...(signal ? { signal } : {}),
  })
  if (!response.ok) throw new Error(`event_participants_request_failed_${response.status}`)
  return participantsSchema.parse(data)
}

function csrfToken() { return document.cookie.split('; ').find((part) => part.startsWith('deelow_user_csrf='))?.split('=').slice(1).join('=') ?? '' }
export type EventRegistrationResponse = { status: string; registration_id: string; reserved_until?: string; payment?: { amount_toman: number; bank_name: string | null; card_number: string | null; card_holder: string | null } }
async function eventPost<T>(path: string, body?: BodyInit): Promise<T> {
  const response = await fetch(`${apiBase}/api/v1/events${path}`, { method: 'POST', credentials: 'include', headers: { Accept: 'application/json', 'X-CSRF-Token': csrfToken() }, ...(body ? { body } : {}) })
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const messages: Record<string, string> = { auth_required: '\u0628\u0631\u0627\u06cc \u0627\u062f\u0627\u0645\u0647\u060c \u0648\u0627\u0631\u062f \u062d\u0633\u0627\u0628\u062a \u0634\u0648.', profile_not_approved: '\u067e\u0631\u0648\u0641\u0627\u06cc\u0644\u062a \u0647\u0646\u0648\u0632 \u062a\u0623\u06cc\u06cc\u062f \u0646\u0634\u062f\u0647 \u0627\u0633\u062a.', onboarding_incomplete: '\u0627\u0628\u062a\u062f\u0627 \u062a\u06a9\u0645\u06cc\u0644 \u067e\u0631\u0648\u0641\u0627\u06cc\u0644 \u0631\u0627 \u062a\u0645\u0627\u0645 \u06a9\u0646.', gender_required: '\u062c\u0646\u0633\u06cc\u062a \u0631\u0627 \u062f\u0631 \u067e\u0631\u0648\u0641\u0627\u06cc\u0644\u062a \u0645\u0634\u062e\u0635 \u06a9\u0646.', gender_capacity_full: '\u0638\u0631\u0641\u06cc\u062a \u06af\u0631\u0648\u0647 \u0634\u0645\u0627 \u062f\u0631 \u0627\u06cc\u0646 \u0631\u0648\u06cc\u062f\u0627\u062f \u067e\u0631 \u0634\u062f\u0647 \u0627\u0633\u062a.', registration_closed: '\u0645\u0647\u0644\u062a \u062b\u0628\u062a\u200c\u0646\u0627\u0645 \u062a\u0645\u0627\u0645 \u0634\u062f\u0647 \u0627\u0633\u062a.', event_already_started: '\u0627\u06cc\u0646 \u0631\u0648\u06cc\u062f\u0627\u062f \u0634\u0631\u0648\u0639 \u0634\u062f\u0647 \u0627\u0633\u062a.', payment_details_unavailable: '\u0627\u0637\u0644\u0627\u0639\u0627\u062a \u067e\u0631\u062f\u0627\u062e\u062a \u0631\u0648\u06cc\u062f\u0627\u062f \u06a9\u0627\u0645\u0644 \u0646\u06cc\u0633\u062a.' }
    throw new Error(messages[result?.detail?.code] ?? result?.detail?.message ?? 'ثبت‌نام انجام نشد.')
  }
  return result as T
}
export function startEventRegistration(slug: string) { return eventPost<EventRegistrationResponse>(`/${encodeURIComponent(slug)}/registrations`) }
export function submitEventReceipt(registrationId: string, file: File, reference: string) {
  const body = new FormData(); body.append('file', file); if (reference) body.append('payment_reference', reference)
  return eventPost<{ status: string }>(`/registrations/${registrationId}/receipt`, body)
}

export function formatTehranDate(value: string | null): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Tehran',
  }).format(date)
}

export function formatToman(value: number | null): string {
  if (value === null) return 'هزینه پس از تأیید اعلام می‌شود'
  return `${new Intl.NumberFormat('fa-IR').format(value)} تومان`
}
