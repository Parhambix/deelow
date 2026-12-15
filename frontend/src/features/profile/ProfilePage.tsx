import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { Check, Copy, ImagePlus, LoaderCircle, LockKeyhole, Pencil, Share2, Trash2, UserRound, UserPlus } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { ProfileShowcase } from './ProfileShowcase'
import { authApiUrl, authRequest } from '../../services/auth'
import './profile.css'

type Photo = { id: string; slot: number; status: 'pending' | 'approved' | 'rejected'; review_reason: string | null; image_url: string }
type Profile = { id: string; phone: string; role?: 'user' | 'admin'; age: number; display_name: string | null; city: string | null; bio: string | null; gender: 'female' | 'male' | null; match_preferences: string[]; relationship_intent: string | null; relationship_intents?: string[]; interests: string[]; languages: string[]; profile_completion: number; onboarding_completed: boolean; profile_status: 'pending' | 'approved' | 'rejected'; profile_review_reason: string | null; photos: Photo[] }
type Invitation = { code: string; expires_at: string }
const statusNames = { pending: 'در انتظار تأیید', approved: 'تأییدشده', rejected: 'ردشده' }

async function toProfileWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const ratio = 4 / 5
  let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height
  if (bitmap.width / bitmap.height > ratio) { sw = bitmap.height * ratio; sx = (bitmap.width - sw) / 2 }
  else { sh = bitmap.width / ratio; sy = (bitmap.height - sh) / 2 }
  const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 1200
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('ساخت تصویر ممکن نشد.')
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, 960, 1200); bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('تبدیل تصویر ناموفق بود.')), 'image/webp', 0.84))
}

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({ display_name: '', city: '', bio: '' })
  const [editOpen, setEditOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteBusy, setInviteBusy] = useState(false)
  const [inviteError, setInviteError] = useState('')
  const [invite, setInvite] = useState<Invitation | null>(null)
  const [copied, setCopied] = useState(false)
  const fileRefs = useRef<Array<HTMLInputElement | null>>([])

  async function load() {
    const data = await authRequest<Profile>('/profile')
    setProfile(data); setForm({ display_name: data.display_name ?? '', city: data.city ?? '', bio: data.bio ?? '' })
  }
  useEffect(() => { load().catch(() => setProfile(null)).finally(() => setLoading(false)) }, [])

  async function saveProfile(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    try { await authRequest('/profile', { method: 'PATCH', body: JSON.stringify(form) }); await load(); setNotice('تغییرات ذخیره شد و برای تأیید دوباره ارسال شد.') }
    catch (err) { setError(err instanceof Error ? err.message : 'ذخیره پروفایل ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function upload(slot: number, file?: File) {
    if (!file) return
    setBusy(true); setError(''); setNotice('')
    try {
      const webp = await toProfileWebp(file)
      if (webp.size > 10 * 1024 * 1024) throw new Error('حجم تصویر بیشتر از محدوده مجاز است.')
      const body = new FormData(); body.append('file', webp, 'profile-' + slot + '.webp')
      await authRequest('/profile-photos?slot=' + slot, { method: 'POST', body })
      await load(); setNotice('عکس برای بررسی ادمین ارسال شد؛ تا تأیید نمایش عمومی ندارد.')
    } catch (err) { setError(err instanceof Error ? err.message : 'بارگذاری عکس ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function remove(photo: Photo) {
    if (!window.confirm('عکس ' + photo.slot + ' حذف شود؟')) return
    setBusy(true); setError('')
    try { await authRequest('/profile-photos/' + photo.id, { method: 'DELETE' }); await load(); setNotice('عکس حذف شد و پروفایل برای بررسی دوباره ارسال شد.') }
    catch (err) { setError(err instanceof Error ? err.message : 'حذف عکس ناموفق بود.') }
    finally { setBusy(false) }
  }
  async function openInvite() {
    setInviteOpen(true); setInviteError(''); setCopied(false)
    if (profile?.profile_status !== 'approved' || !profile.onboarding_completed) {
      setInviteError('بعد از تکمیل و تأیید پروفایل می‌توانی برای دوستت دعوت‌نامه بسازی.')
      return
    }
    if (invite) return
    setInviteBusy(true)
    try { setInvite(await authRequest<Invitation>('/invitations', { method: 'POST' })) }
    catch (err) { setInviteError(err instanceof Error ? err.message : 'ساخت دعوت‌نامه ناموفق بود.') }
    finally { setInviteBusy(false) }
  }
  function inviteUrl() { return invite ? new URL('/register?code=' + encodeURIComponent(invite.code), window.location.origin).toString() : '' }
  async function copyInvite() {
    if (!invite) return
    const message = 'به Deelow دعوت شدی. با کد ' + invite.code + ' ثبت‌نام کن: ' + inviteUrl()
    try { await navigator.clipboard.writeText(message); setCopied(true) }
    catch { setInviteError('کپی خودکار در دسترس نیست؛ کد را دستی کپی کن.') }
  }
  async function shareInvite() {
    if (!invite) return
    const url = inviteUrl()
    const text = 'به Deelow دعوت شدی. برای ثبت‌نام از کد ' + invite.code + ' استفاده کن.'
    if (navigator.share) {
      try { await navigator.share({ title: 'دعوت به Deelow', text, url }) }
      catch (err) { if (err instanceof Error && err.name !== 'AbortError') setInviteError('ارسال دعوت‌نامه انجام نشد.') }
    } else await copyInvite()
  }

  if (loading) return <section className="profile-managed" dir="rtl"><LoaderCircle className="spin" /> در حال دریافت پروفایل...</section>
  if (!profile) return <section className="profile-managed" dir="rtl"><div className="profile-title"><span className="section-kicker">حساب من</span><h1>پروفایل</h1><p>برای مشاهده و ویرایش پروفایل وارد حساب کاربری شو.</p></div><div className="profile-auth-links"><Link className="button button-primary" to="/login">ورود</Link><Link className="button button-secondary" to="/register">ثبت‌نام</Link></div><div className="profile-private-note"><LockKeyhole size={18} /> اطلاعات پروفایل فقط برای کاربران تأییدشده نمایش داده می‌شود.</div></section>

  const publicPhotos = profile.photos.filter((photo) => photo.status === 'approved').sort((a, b) => a.slot - b.slot)
  return <section className="profile-managed" dir="rtl">
    <div className="profile-title"><span className="section-kicker">حساب من</span><h1>پروفایل من</h1><p>پیش‌نمایش پروفایلی که برای دیگران نمایش داده می‌شود.</p></div>
    <div className={'profile-review-status ' + profile.profile_status}><strong>وضعیت پروفایل: {statusNames[profile.profile_status]}</strong>{profile.profile_review_reason && <p>دلیل: {profile.profile_review_reason}</p>}{profile.profile_status !== 'approved' && <p>تا تأیید ادمین، پروفایل و تغییرات جدید برای دیگران نمایش داده نمی‌شود.</p>}</div>
    <div className="profile-completion"><div className="profile-completion-copy"><strong>تکمیل پروفایل</strong><span>{profile.profile_completion}%</span><p>{profile.profile_completion < 100 ? 'با تکمیل جزئیات، پروفایلت کامل‌تر می‌شود.' : 'پروفایل کامل است.'}</p></div><div className="profile-completion-track"><span style={{ width: profile.profile_completion + '%' }} /></div></div>
    {notice && <div className="profile-feedback success"><Check size={16} />{notice}</div>}{error && <div className="profile-feedback error" role="alert">{error}</div>}
    <ProfileShowcase profile={{ id: profile.id, role: profile.role, display_name: profile.display_name, age: profile.age, city: profile.city, bio: profile.bio, gender: profile.gender, match_preferences: profile.match_preferences, relationship_intents: profile.relationship_intents ?? (profile.relationship_intent ? [profile.relationship_intent] : []), interests: profile.interests, languages: profile.languages }} photos={publicPhotos} getPhotoUrl={(photo) => authApiUrl(photo.image_url)} />
    {createPortal(<div className="profile-sticky-actions" dir="rtl"><button className="button button-secondary" onClick={() => { setError(''); setEditOpen(true) }}><Pencil size={16} />ویرایش پروفایل</button><button className="button button-primary" onClick={() => void openInvite()}><UserPlus size={16} />دعوت از دوست</button></div>, document.body)}

    <Dialog open={editOpen} onOpenChange={setEditOpen} title="ویرایش پروفایل" description="تغییرات پروفایل و عکس‌ها پیش از تأیید عمومی نمی‌شوند." contentClassName="profile-edit-dialog">
      {error && <div className="profile-feedback error" role="alert">{error}</div>}
      <form className="profile-edit-form" onSubmit={saveProfile}><label>نام نمایشی<input value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} required minLength={2} maxLength={80} /></label><label>شهر<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required minLength={2} maxLength={80} /></label><label>درباره من<textarea value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} rows={3} maxLength={500} /></label><div className="profile-phone">شماره تلفن: <b dir="ltr">{profile.phone}</b></div><button className="button button-primary" disabled={busy}><SaveIcon />ذخیره تغییرات</button></form>
      <Link className="profile-edit-details-link" to="/onboarding?edit=1" onClick={() => setEditOpen(false)}>ویرایش علایق، هدف رابطه و ترجیحات</Link>
      <div className="profile-photo-heading"><div><h2>عکس‌های پروفایل</h2><p>عکس تازه پس از بررسی ادمین عمومی می‌شود.</p></div><span>{profile.photos.length}/4</span></div>
      <div className="profile-photo-grid">{[1, 2, 3, 4].map((slot) => { const photo = profile.photos.find((item) => item.slot === slot); return <article className="profile-photo-card" key={slot}>
        {photo ? <img src={authApiUrl(photo.image_url)} alt={'عکس ' + slot + ' پروفایل'} /> : <div className="profile-photo-empty"><UserRound size={25} /><span>عکس {slot}</span></div>}
        <div className="profile-photo-meta"><strong>عکس {slot}</strong>{photo && <span className={'profile-photo-status ' + photo.status}>{statusNames[photo.status]}</span>}{photo?.review_reason && <small>{photo.review_reason}</small>}</div>
        <div className="profile-photo-actions"><button className="button button-secondary" onClick={() => fileRefs.current[slot - 1]?.click()} disabled={busy}><ImagePlus size={15} />{photo ? 'تغییر عکس' : 'افزودن عکس'}</button>{photo && <button className="button button-secondary" onClick={() => void remove(photo)} disabled={busy} aria-label={'حذف عکس ' + slot}><Trash2 size={15} /></button>}<input ref={(el) => { fileRefs.current[slot - 1] = el }} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void upload(slot, e.target.files?.[0]); e.currentTarget.value = '' }} /></div>
      </article> })}</div><p className="profile-photo-note">تصویر به WebP تبدیل می‌شود و حداکثر ۴ عکس می‌توانی داشته باشی.</p>
    </Dialog>
    <Dialog open={inviteOpen} onOpenChange={setInviteOpen} title="دعوت از دوست" description="این دعوت‌نامه یک‌بارمصرف است و تا ۳۰ روز اعتبار دارد." contentClassName="profile-invite-dialog">
      {inviteBusy ? <div className="profile-invite-loading"><LoaderCircle className="spin" /> در حال ساخت دعوت‌نامه...</div> : inviteError ? <div className="profile-feedback error" role="alert">{inviteError}</div> : invite && <><div className="profile-invite-code" dir="ltr">{invite.code}</div><p className="profile-invite-expiry">اعتبار تا {new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' }).format(new Date(invite.expires_at))}</p><div className="profile-invite-actions"><button className="button button-secondary" onClick={() => void copyInvite()}><Copy size={16} />{copied ? 'کپی شد' : 'کپی دعوت‌نامه'}</button><button className="button button-primary" onClick={() => void shareInvite()}><Share2 size={16} />اشتراک‌گذاری</button></div></>}
    </Dialog>
  </section>
}

function SaveIcon() { return <Check size={16} /> }
