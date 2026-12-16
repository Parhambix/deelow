import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { authApiUrl, authRequest } from '../../services/auth'
import { prepareProfilePhoto, profilePhotoFilename } from '../../services/profilePhoto'
import './photo-picker.css'

type Photo = { id: string; slot: number; image_url: string }
const slots = [1, 2, 3, 4, 5, 6]
const number = (value: number) => value.toLocaleString('fa-IR')

export function PhotoPicker({ onPrimaryChange, onBusyChange }: {
  onPrimaryChange: (present: boolean) => void
  onBusyChange: (busy: boolean) => void
}) {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [fromSlot, setFromSlot] = useState(1)
  const [toSlot, setToSlot] = useState(2)
  const input = useRef<HTMLInputElement>(null)
  const target = useRef(1)
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragSource = useRef<number | null>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    let active = true
    authRequest<{ photos: Photo[] }>('/profile').then((profile) => {
      if (active) { setPhotos(profile.photos); setReady(true) }
    }).catch(() => { if (active) setError('عکس‌های فعلی بارگذاری نشدند. دوباره تلاش کن.') })
    return () => { active = false }
  }, [loadAttempt])

  useEffect(() => () => { if (hold.current) clearTimeout(hold.current) }, [])

  function setWorking(value: boolean) {
    setBusy(value)
    onBusyChange(value)
  }

  function choose(slot: number) {
    if (suppressClick.current) { suppressClick.current = false; return }
    target.current = photos.some((photo) => photo.slot === 1) ? slot : 1
    input.current?.click()
  }

  async function upload(files: File[]) {
    if (!files.length) return
    const updated = [...photos]
    const available = [target.current, ...slots.filter((slot) =>
      slot !== target.current && !updated.some((photo) => photo.slot === slot))]
    if (files.length > available.length) {
      setError('تعداد عکس‌های انتخابی بیشتر از جایگاه‌های خالی است.')
      return
    }
    setWorking(true); setError('')
    try {
      for (let index = 0; index < files.length; index++) {
        const slot = available[index]
        const file = files[index]
        if (slot === undefined || !file) break
        const blob = await prepareProfilePhoto(file)
        const body = new FormData()
        body.append('file', blob, profilePhotoFilename(blob, slot))
        const photo = await authRequest<Photo>('/profile-photos?slot=' + slot, { method: 'POST', body })
        const existing = updated.findIndex((item) => item.slot === slot)
        const fresh = { ...photo, image_url: photo.image_url + '?v=' + Date.now() }
        if (existing >= 0) updated[existing] = fresh
        else updated.push(fresh)
        setPhotos([...updated])
        onPrimaryChange(updated.some((item) => item.slot === 1))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ارسال عکس انجام نشد.')
    } finally { setWorking(false) }
  }

  async function reorder(from: number, to: number) {
    if (from === to || busy) return
    setWorking(true); setError('')
    try {
      const result = await authRequest<{ photos: Photo[] }>('/profile-photos/reorder', {
        method: 'POST', body: JSON.stringify({ from_slot: from, to_slot: to }),
      })
      setPhotos(result.photos)
      onPrimaryChange(result.photos.some((photo) => photo.slot === 1))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'جابه‌جایی عکس‌ها انجام نشد.')
    } finally { setWorking(false) }
  }

  async function remove(slot: number) {
    const photo = photos.find((item) => item.slot === slot)
    if (!photo || slot === 1 || !window.confirm('این عکس حذف شود؟')) return
    setWorking(true); setError('')
    try {
      await authRequest('/profile-photos/' + photo.id, { method: 'DELETE' })
      setPhotos((current) => current.filter((item) => item.id !== photo.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حذف عکس انجام نشد.')
    } finally { setWorking(false) }
  }

  function startHold(event: ReactPointerEvent<HTMLButtonElement>, slot: number) {
    if (busy || !photos.some((photo) => photo.slot === slot) || event.button !== 0) return
    suppressClick.current = false
    event.currentTarget.setPointerCapture?.(event.pointerId)
    hold.current = setTimeout(() => {
      dragSource.current = slot
      suppressClick.current = true
      setDragging(slot); setOver(slot)
    }, 450)
  }

  function slotAt(event: ReactPointerEvent<HTMLButtonElement>) {
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-photo-slot]')
    return element ? Number(element.dataset.photoSlot) : null
  }

  function endHold(event: ReactPointerEvent<HTMLButtonElement>, cancelled = false) {
    if (hold.current) { clearTimeout(hold.current); hold.current = null }
    const source = dragSource.current
    if (source !== null) {
      const destination = cancelled ? null : slotAt(event)
      dragSource.current = null
      setDragging(null); setOver(null)
      if (destination !== null && destination !== source && (source !== 1 || photos.some((p) => p.slot === destination))) {
        void reorder(source, destination)
      }
      window.setTimeout(() => { suppressClick.current = false }, 0)
    }
  }

  function tile(slot: number) {
    const photo = photos.find((item) => item.slot === slot)
    return <div key={slot} className={'photo-picker-cell' + (dragging === slot ? ' dragging' : '') + (over === slot && dragging !== slot ? ' drag-over' : '')}>
      <button type="button" className={'photo-picker-tile' + (photo ? ' filled' : '')}
        data-photo-slot={slot} disabled={!ready || busy}
        aria-label={photo ? 'تغییر عکس ' + number(slot) : slot === 1 ? 'افزودن عکس اصلی' : 'افزودن عکس ' + number(slot)}
        onClick={() => choose(slot)}
        onPointerDown={(event) => startHold(event, slot)}
        onPointerMove={(event) => { if (dragSource.current !== null) setOver(slotAt(event)) }}
        onPointerUp={(event) => endHold(event)}
        onPointerCancel={(event) => endHold(event, true)}
        onContextMenu={(event) => { if (photo) event.preventDefault() }}>
        {photo ? <img src={authApiUrl(photo.image_url)} alt="" draggable={false} /> : <Plus size={slot === 1 ? 30 : 23} strokeWidth={1.7} />}
        {(photo || slot === 1) && <span className="photo-picker-badge">{slot === 1 ? 'اصلی' : number(slot)}</span>}
      </button>
      {photo && slot !== 1 && <button type="button" className="photo-picker-remove" disabled={busy}
        aria-label={'حذف عکس ' + number(slot)} onClick={() => void remove(slot)}><X size={14} /></button>}
    </div>
  }

  const occupied = photos.map((photo) => photo.slot).sort((a, b) => a - b)
  return <div className="photo-picker" dir="rtl">
    <div className="photo-picker-featured">
      {tile(1)}
      <div className="photo-picker-side">{[2, 3].map(tile)}</div>
    </div>
    <div className="photo-picker-extras">{[4, 5, 6].map(tile)}</div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
      onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void upload(files) }} />
    <p className="photo-picker-hint">{busy ? 'در حال ذخیره عکس‌ها…' : 'برای جابه‌جایی، عکس را نگه دار و بکش.'}</p>
    <small>حداقل یک عکس اصلی لازم است. برای تغییر عکس روی آن بزن.</small>
    {occupied.length > 0 && <details className="photo-picker-order">
      <summary>مرتب‌سازی با دکمه‌ها</summary>
      <div>
        <label>از عکس<select value={fromSlot} onChange={(event) => setFromSlot(Number(event.target.value))}>
          {occupied.map((slot) => <option key={slot} value={slot}>{slot === 1 ? 'اصلی' : number(slot)}</option>)}
        </select></label>
        <label>به جایگاه<select value={toSlot} onChange={(event) => setToSlot(Number(event.target.value))}>
          {slots.map((slot) => <option key={slot} value={slot} disabled={fromSlot === 1 && !occupied.includes(slot)}>
            {slot === 1 ? 'اصلی' : number(slot)}
          </option>)}
        </select></label>
        <button type="button" className="button button-secondary" disabled={busy || !occupied.includes(fromSlot) || fromSlot === toSlot || (fromSlot === 1 && !occupied.includes(toSlot))}
          onClick={() => void reorder(fromSlot, toSlot)}>جابه‌جایی</button>
      </div>
    </details>}
    {error && <div className="auth-error" role="alert">{error}</div>}
    {!ready && error && <button type="button" className="button button-secondary"
      onClick={() => { setError(''); setLoadAttempt((value) => value + 1) }}>تلاش دوباره</button>}
  </div>
}
