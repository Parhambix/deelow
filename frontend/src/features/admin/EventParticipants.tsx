import { useEffect, useState } from 'react'
import { Check, LoaderCircle, Search, UserPlus, X } from 'lucide-react'

type Participant = { id: string; user_id: string; display_name: string | null; phone: string | null; city: string | null; gender: 'female' | 'male'; status: string; amount_toman: number; payment_reference: string | null; receipt_available: boolean; admin_added: boolean; created_at: string }
type UserCandidate = { id: string; display_name: string | null; phone: string | null; city: string | null; gender: string | null; profile_status: string; is_active: boolean }
const API = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')
function csrfToken() { return document.cookie.split('; ').find((part) => part.startsWith('deelow_admin_csrf='))?.split('=').slice(1).join('=') ?? '' }
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers); headers.set('Accept', 'application/json'); if (init.body) headers.set('Content-Type', 'application/json'); if (init.method) headers.set('X-CSRF-Token', csrfToken())
  const response = await fetch(`${API}/api/v1/admin${path}`, { ...init, headers, credentials: 'include' }); const data = await response.json().catch(() => null)
  if (!response.ok) {
    const code = data?.detail?.code
    const messages: Record<string, string> = {
      gender_capacity_full: 'ظرفیت این گروه در رویداد تکمیل شده است.',
      participant_already_added: 'این کاربر از قبل به رویداد اضافه شده است.',
      user_not_eligible: 'فقط کاربران فعال با پروفایل تأییدشده قابل افزودن هستند.',
      gender_required: 'جنسیت این کاربر مشخص نشده است.',
      event_not_found: 'رویداد پیدا نشد؛ فهرست رویدادها را تازه‌سازی کن.',
    }
    throw new Error(messages[code] ?? data?.detail?.message ?? 'درخواست انجام نشد.')
  }
  return data as T
}
const statusLabel: Record<string, string> = { awaiting_payment: 'در انتظار پرداخت', payment_submitted: 'رسید در انتظار بررسی', confirmed: 'قطعی', waitlisted: 'فهرست انتظار', cancelled: 'لغوشده', rejected: 'رسید ردشده' }

export function EventParticipants({ eventId, eventTitle, femaleCapacity, maleCapacity, onClose }: { eventId: number; eventTitle: string; femaleCapacity: number | null; maleCapacity: number | null; onClose: () => void }) {
  const [participants, setParticipants] = useState<Participant[]>([])
  const [candidates, setCandidates] = useState<UserCandidate[]>([])
  const [search, setSearch] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function load() { setParticipants(await request<Participant[]>(`/events/${eventId}/participants`)) }
  useEffect(() => { load().catch((e) => setError(e.message)).finally(() => setLoading(false)) }, [eventId])
  useEffect(() => {
    if (!showAdd) return
    const timer = window.setTimeout(() => { request<UserCandidate[]>(`/users?search=${encodeURIComponent(search)}&status=approved`).then(setCandidates).catch((e) => setError(e.message)) }, 180)
    return () => window.clearTimeout(timer)
  }, [showAdd, search])
  async function act(path: string, init: RequestInit, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(true); setError('')
    try { await request(path, init); await load() } catch (e) { setError(e instanceof Error ? e.message : 'عملیات انجام نشد.') } finally { setBusy(false) }
  }
  return <div className="admin-modal-backdrop event-participants-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <section className="admin-modal event-participants-modal" role="dialog" aria-modal="true" aria-labelledby="participants-title">
      <div className="admin-modal-heading"><div><span className="admin-kicker">مدیریت رویداد</span><h2 id="participants-title">شرکت‌کنندگان: {eventTitle}</h2></div><button className="admin-close" onClick={onClose} aria-label="بستن">×</button></div>
      <div className="participants-summary"><span>{participants.filter((p) => p.status === 'confirmed').length} ثبت‌نام قطعی</span><span>♀ دختر {participants.filter((p) => p.gender === 'female' && ['confirmed','payment_submitted','awaiting_payment'].includes(p.status)).length}/{femaleCapacity ?? '—'}</span><span>♂ پسر {participants.filter((p) => p.gender === 'male' && ['confirmed','payment_submitted','awaiting_payment'].includes(p.status)).length}/{maleCapacity ?? '—'}</span><span>{participants.filter((p) => p.status === 'payment_submitted').length} رسید در انتظار بررسی</span><button className="admin-primary" onClick={() => setShowAdd(!showAdd)}><UserPlus size={15} /> افزودن کاربر</button></div>
      {showAdd && <div className="participant-add-panel"><label className="admin-crm-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="جست‌وجو با نام، شهر یا شماره" /></label><div className="participant-candidates">{candidates.filter((user) => user.is_active && user.profile_status === 'approved' && !participants.some((p) => p.user_id === user.id && p.status === 'confirmed')).slice(0, 8).map((user) => <div key={user.id}><span>{user.display_name || 'بدون نام'} · {user.city || 'شهر ثبت نشده'} · {user.gender === 'female' ? 'دختر' : user.gender === 'male' ? 'پسر' : 'جنسیت نامشخص'}</span><button className="admin-secondary" disabled={busy || !['female', 'male'].includes(user.gender ?? '')} onClick={() => void act(`/events/${eventId}/participants`, { method: 'POST', body: JSON.stringify({ user_id: user.id }) })}>افزودن</button></div>)}</div></div>}
      {error && <div className="admin-error" role="alert">{error}</div>}
      {loading ? <div className="admin-empty"><LoaderCircle className="spin" /></div> : <div className="participants-table-wrap"><table className="participants-table"><thead><tr><th>کاربر</th><th>گروه</th><th>وضعیت</th><th>پرداخت</th><th>عملیات</th></tr></thead><tbody>{participants.map((participant) => <tr key={participant.id}><td><strong>{participant.display_name || 'بدون نام'}</strong><small>{participant.phone} · {participant.city}</small></td><td>{participant.gender === 'female' ? 'دختر' : 'پسر'}</td><td><span className={`admin-status ${participant.status}`}>{statusLabel[participant.status] ?? participant.status}</span>{participant.admin_added && <small className="participant-admin-tag">افزوده‌شده توسط ادمین</small>}</td><td>{participant.receipt_available ? <><a href={`${API}/api/v1/admin/events/${eventId}/participants/${participant.user_id}/receipt`} target="_blank" rel="noreferrer">مشاهده رسید</a>{participant.payment_reference && <small>کد پیگیری: {participant.payment_reference}</small>}</> : participant.status === 'confirmed' ? 'تأییدشده' : '—'}</td><td><div className="admin-user-actions">{participant.status === 'payment_submitted' && <><button className="admin-primary" disabled={busy} onClick={() => void act(`/events/${eventId}/participants/${participant.user_id}/payment`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) })}><Check size={14} />تأیید</button><button className="admin-danger" disabled={busy} onClick={() => void act(`/events/${eventId}/participants/${participant.user_id}/payment`, { method: 'PATCH', body: JSON.stringify({ status: 'rejected', reason_text: 'اطلاعات رسید نیاز به بررسی مجدد دارد.' }) })}><X size={14} />رد رسید</button></>}{participant.status !== 'cancelled' && <button className="admin-danger" disabled={busy} onClick={() => void act(`/events/${eventId}/participants/${participant.user_id}`, { method: 'DELETE' }, 'این شرکت‌کننده از رویداد حذف شود؟')}>حذف</button>}</div></td></tr>)}</tbody></table>{participants.length === 0 && <div className="admin-empty">هنوز شرکت‌کننده‌ای برای این رویداد ثبت نشده است.</div>}</div>}
    </section>
  </div>
}
