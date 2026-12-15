import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, Clock3, Mars, UsersRound, Venus } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Dialog } from '../../components/Dialog'
import { fetchAuthSession } from '../../services/auth'
import { eventCoverUrl, fetchEventParticipants, fetchPublicEvents, formatTehranDate, formatToman, startEventRegistration, submitEventReceipt, type EventRegistrationResponse, type PublicEvent } from '../../services/events'
import './event-cover.css'
import './receipt.css'
import './event-organizer.css'

const stages = [
  { name: 'جرقه', hint: 'دیدار و آشنایی در جمع', number: '۰۱', tone: 'orange' },
  { name: 'کشش', hint: 'تجربه‌های دونفره و گروهی', number: '۰۲', tone: 'blue' },
  { name: 'با هم', hint: 'برای تجربه‌های مشترک', number: '۰۳', tone: 'gold' },
] as const

export function EventsPage() {
  const [showAbout, setShowAbout] = useState(false)
  const [selectedEvent, setSelectedEvent] = useState<PublicEvent | null>(null)
  const [registration, setRegistration] = useState<EventRegistrationResponse | null>(null)
  const [registrationBusy, setRegistrationBusy] = useState(false)
  const [registrationError, setRegistrationError] = useState('')
  const [paymentReference, setPaymentReference] = useState('')
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const eventsQuery = useQuery({
    queryKey: ['public-events'],
    queryFn: ({ signal }) => fetchPublicEvents(undefined, signal),
    staleTime: 120_000,
  })
  const participantsQuery = useQuery({
    queryKey: ['event-participants', selectedEvent?.slug],
    queryFn: ({ signal }) => fetchEventParticipants(selectedEvent!.slug, signal),
    enabled: selectedEvent !== null,
    staleTime: 30_000,
  })

  async function beginRegistration() {
    if (!selectedEvent) return
    setRegistrationBusy(true); setRegistrationError('')
    try {
      await fetchAuthSession()
      setRegistration(await startEventRegistration(selectedEvent.slug))
    }
    catch (error) { setRegistrationError(error instanceof Error ? error.message : 'ثبت‌نام انجام نشد.') }
    finally { setRegistrationBusy(false) }
  }
  async function uploadReceipt() {
    if (!receiptFile || !registration?.registration_id) return
    if (receiptFile.size > 8 * 1024 * 1024) { setRegistrationError('حجم رسید باید حداکثر ۸ مگابایت باشد.'); return }
    setRegistrationBusy(true); setRegistrationError('')
    try {
      const result = await submitEventReceipt(registration.registration_id, receiptFile, paymentReference.trim())
      setRegistration({ ...registration, status: result.status })
      setReceiptFile(null)
    } catch (error) { setRegistrationError(error instanceof Error ? error.message : 'ارسال رسید انجام نشد.') }
    finally { setRegistrationBusy(false) }
  }

  function eventDetails(event: PublicEvent) {
    return <article className="event-card" key={event.slug}>
      <div className="event-card-art"><img src={eventCoverUrl(event.cover_media_key)} alt={`تصویر رویداد ${event.title}`} loading="lazy" decoding="async" /><span>{event.stage}</span><span className="event-art-orbit" /></div>
      <div className="event-card-body"><span className="section-kicker">{event.stage}</span><h3>{event.title}</h3><p>{event.description}</p><div className="event-card-footer"><span>{formatTehranDate(event.starts_at) ?? 'جزئیات زمان اعلام می‌شود'}</span><strong>{event.payment_required ? formatToman(event.price_toman) : 'پرداخت قبلاً انجام شده'}</strong></div>{event.female_capacity !== null && event.female_capacity !== undefined && event.male_capacity !== null && event.male_capacity !== undefined && <div className="event-capacity-preview"><span className={(event.female_registered ?? 0) >= event.female_capacity ? 'full' : ''}><Venus size={14} /> دختر {event.female_registered ?? 0}/{event.female_capacity}</span><span className={(event.male_registered ?? 0) >= event.male_capacity ? 'full' : ''}><Mars size={14} /> پسر {event.male_registered ?? 0}/{event.male_capacity}</span></div>}<button className="button button-primary event-detail-button" onClick={() => { setSelectedEvent(event); setRegistration(null); setRegistrationError(''); setPaymentReference(''); setReceiptFile(null) }}>جزئیات رویداد</button></div>
    </article>
  }

  return (
    <div className="events-page">
      <section className="events-intro">
        <div className="eyebrow"><span className="eyebrow-line" /> جایی برای آشنایی واقعی</div>
        <h1>قرار نیست فقط<br /><em>مچ</em> بشیم.</h1>
        <p className="intro-copy">آدم‌ها را در زندگی واقعی بشناس. از یک رویداد شروع کن و ادامه‌اش را خودت انتخاب کن.</p>
        <button className="text-action" onClick={() => setShowAbout(true)}>آشنایی با رویدادها <ArrowLeft size={16} /></button>
      </section>
      {eventsQuery.isLoading ? <section className="loading-events" aria-label="در حال دریافت رویدادها"><div className="skeleton-event-art" /><div className="skeleton-line wide" /><div className="skeleton-line" /><div className="skeleton-line short" /></section> : null}
      {eventsQuery.isError ? <section className="event-error" role="alert"><strong>رویدادها بارگذاری نشدن.</strong><span>اتصال را بررسی کن و دوباره تلاش کن.</span><button className="button button-secondary" onClick={() => void eventsQuery.refetch()}>تلاش دوباره</button></section> : null}
      {(eventsQuery.data ?? []).length > 0 ? <div className="event-list">{eventsQuery.data?.map(eventDetails)}</div> : null}
      {(eventsQuery.data ?? []).length === 0 && !eventsQuery.isLoading && !eventsQuery.isError ? <section className="empty-events-card" aria-live="polite">
        <div className="empty-art" aria-hidden="true"><span className="orbit orbit-one" /><span className="orbit orbit-two" /><span className="orbit-dot dot-one" /><span className="orbit-dot dot-two" /><span className="orbit-dot dot-three" /><div className="empty-symbol">e<span>e</span></div></div>
        <div className="empty-copy">
          <span className="status-pill"><span /> رویداد تازه</span>
          <h3>قرار بعدی، نزدیکه.</h3>
          <p>رویدادهای تازهٔ دیلو به‌زودی اینجا معرفی می‌شن. فعلاً آماده باش برای آشنایی‌هایی که از دنیای واقعی شروع می‌شن.</p>
        </div><div className="card-edge" />
      </section> : null}
      <Dialog open={showAbout} onOpenChange={setShowAbout} title="رویدادها چطور کار می‌کنن؟" description="هر رویداد یک فرصت برای دیدار در دنیای واقعی است.">
        <div className="stage-dialog-list">{stages.map((stage) => <div className="stage-dialog-item" key={stage.name}><span className={`stage-mini ${stage.tone}`}>{stage.number}</span><div><strong>{stage.name}</strong><p>{stage.hint}</p></div></div>)}</div>
        <p className="dialog-note">وقتی رویدادی آمادهٔ ثبت‌نام باشد، جزئیات و شرایطش همین‌جا نمایش داده می‌شود.</p>
        <button className="button button-primary dialog-close" onClick={() => setShowAbout(false)}>باشه</button>
      </Dialog>
      <Dialog open={selectedEvent !== null} onOpenChange={(open) => { if (!open) setSelectedEvent(null) }} title={selectedEvent?.title ?? ''} contentClassName="dialog-content-fullscreen">
        {selectedEvent && <div className="event-fullscreen-body"><img className="event-fullscreen-cover" src={eventCoverUrl(selectedEvent.cover_media_key)} alt={selectedEvent.title} /><div className="event-fullscreen-content"><span className="section-kicker">{selectedEvent.stage}</span><h2>{selectedEvent.title}</h2><p>{selectedEvent.description}</p><div className="event-modal-facts"><p><span>زمان</span><strong>{formatTehranDate(selectedEvent.starts_at) ?? 'زمان اعلام نشده'}</strong></p><p><span>هزینه</span><strong>{selectedEvent.payment_required ? formatToman(selectedEvent.price_toman) : 'پرداخت قبلاً انجام شده'}</strong></p>{selectedEvent.female_capacity != null && <p><span>ظرفیت دختر</span><strong>{selectedEvent.female_registered ?? 0}/{selectedEvent.female_capacity}</strong></p>}{selectedEvent.male_capacity != null && <p><span>ظرفیت پسر</span><strong>{selectedEvent.male_registered ?? 0}/{selectedEvent.male_capacity}</strong></p>}</div>
          <section className="event-attendees" aria-labelledby="event-attendees-title"><div className="event-attendees-heading"><UsersRound size={17} /><h3 id="event-attendees-title">شرکت‌کنندگان</h3><span>{participantsQuery.data?.participants.length ?? 0}</span></div>{participantsQuery.isLoading ? <p className="event-attendees-note">در حال دریافت فهرست…</p> : participantsQuery.isError ? <p className="event-attendees-note">فهرست شرکت‌کنندگان بارگذاری نشد.</p> : participantsQuery.data?.participants.length ? <div className="event-attendees-list">{participantsQuery.data.participants.map((person) => <Link className="event-attendee" key={person.id} to={`/app/profiles/${person.id}`}><div className="event-attendee-story">{person.photo_url ? <img src={eventCoverUrl(person.photo_url)} alt="" loading="lazy" /> : <span className="event-attendee-placeholder">{person.display_name?.slice(0, 1) ?? '؟'}</span>}</div><span className="event-attendee-name">{person.display_name || 'کاربر'}</span><small>{person.age}</small>{person.role === 'admin' && <em className="event-organizer-tag">{'\u0628\u0631\u06af\u0632\u0627\u0631\u06a9\u0646\u0646\u062f\u0647'}</em>}</Link>)}</div> : <p className="event-attendees-note">هنوز شرکت‌کنندهٔ تأییدشده‌ای برای نمایش نیست.</p>}</section>
          {registration?.status === 'waitlisted' && <div className="event-registration-note">ظرفیت گروه شما تکمیل است؛ در فهرست انتظار قرار گرفتی.</div>}
          {registration?.status === 'confirmed' && <div className="event-registration-note success"><Check size={16} />ثبت‌نامت در این رویداد قطعی شد.</div>}
          {registration?.status === 'payment_submitted' && <div className="event-registration-note">رسید پرداخت ارسال شد و در انتظار بررسی ادمین است. نتیجه برایت اعلام می‌شود.</div>}
          {registration?.status === 'awaiting_payment' && registration.payment && <div className="event-payment-panel"><h3>پرداخت کارت‌به‌کارت</h3><p>مبلغ <strong>{formatToman(registration.payment.amount_toman)}</strong> را به کارت زیر واریز و تصویر رسید را ارسال کن.</p><div><span>بانک</span><strong>{registration.payment.bank_name}</strong></div><div><span>به نام</span><strong>{registration.payment.card_holder}</strong></div><div><span>شماره کارت</span><strong dir="ltr">{registration.payment.card_number}</strong></div><label>کد پیگیری (اختیاری)<input value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} maxLength={100} /></label><div className="event-receipt-actions"><label className="button button-secondary event-receipt-select">انتخاب عکس رسید
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={registrationBusy} onChange={(e) => {
              const file = e.target.files?.[0] ?? null
              setRegistrationError('')
              if (file && file.size > 8 * 1024 * 1024) { setReceiptFile(null); setRegistrationError('حجم رسید باید حداکثر ۸ مگابایت باشد.'); e.target.value = ''; return }
              setReceiptFile(file)
            }} />
          </label>{receiptFile && <small>{receiptFile.name}</small>}
          <button type="button" className="button button-primary" disabled={!receiptFile || registrationBusy} onClick={() => void uploadReceipt()}>
            {registrationBusy ? 'در حال ارسال…' : 'ارسال رسید پرداخت'}
          </button></div></div>}
          {registrationError && <div className="auth-error" role="alert">{registrationError}</div>}
          {!registration && <button className="button button-primary event-register-cta" onClick={() => void beginRegistration()} disabled={registrationBusy}>{registrationBusy ? <Clock3 size={16} /> : null}{registrationBusy ? 'در حال بررسی ظرفیت…' : 'ثبت‌نام در رویداد'}</button>}
          {registration?.status === 'awaiting_payment' && <p className="event-reservation-note">جای تو تا ۲۰ دقیقه رزرو شده است. رسید را در این مهلت ارسال کن.</p>}
        </div></div>}
      </Dialog>
    </div>
  )
}
