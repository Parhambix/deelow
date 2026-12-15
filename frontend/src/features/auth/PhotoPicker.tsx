import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, Plus } from 'lucide-react'
import { authApiUrl, authRequest } from '../../services/auth'
import { prepareProfilePhoto, profilePhotoFilename } from '../../services/profilePhoto'
import './photo-picker.css'

type Photo = { id: string; slot: number; image_url: string }

export function PhotoPicker({ onPrimaryChange, onBusyChange }: {
  onPrimaryChange: (present: boolean) => void
  onBusyChange: (busy: boolean) => void
}) {
  const [photos, setPhotos] = useState<Photo[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [ready, setReady] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const target = useRef(1)

  useEffect(() => {
    let active = true
    authRequest<{ photos: Photo[] }>('/profile').then((profile) => {
      if (active) { setPhotos(profile.photos); setReady(true) }
    }).catch(() => { if (active) setError('عکس‌های فعلی بارگذاری نشدند. صفحه را تازه‌سازی کن.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [loadAttempt])

  function choose(slot: number) {
    target.current = slot
    input.current?.click()
  }

  async function upload(files: File[]) {
    if (!files.length) return
    setBusy(true); onBusyChange(true); setError('')
    const updated = [...photos]
    const slots = [target.current, ...[1, 2, 3, 4].filter((slot) => slot !== target.current && !updated.some((p) => p.slot === slot))]
    try {
      for (let i = 0; i < Math.min(files.length, slots.length); i++) {
        const slot = slots[i]
        const file = files[i]
        if (slot === undefined || !file) break
        if (slot !== 1 && !updated.some((p) => p.slot === 1)) {
          setError('ابتدا عکس اصلی را اضافه کن.'); break
        }
        const blob = await prepareProfilePhoto(file)
        const body = new FormData()
        body.append('file', blob, profilePhotoFilename(blob, slot))
        const photo = await authRequest<Photo>('/profile-photos?slot=' + slot, { method: 'POST', body })
        const index = updated.findIndex((p) => p.slot === slot)
        const fresh = { ...photo, image_url: photo.image_url + '?v=' + Date.now() }
        if (index >= 0) updated[index] = fresh
        else updated.push(fresh)
        setPhotos([...updated])
        onPrimaryChange(updated.some((p) => p.slot === 1))
      }
      if (files.length > slots.length) setError('بیشتر از ۴ عکس نمی‌توانی اضافه کنی.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ارسال عکس انجام نشد.')
    } finally { setBusy(false); onBusyChange(false) }
  }

  return <div className="photo-picker" dir="rtl">
    <div className="photo-picker-grid">{[1, 2, 3, 4].map((slot) => {
      const photo = photos.find((p) => p.slot === slot)
      return <button type="button" key={slot} className={'photo-picker-tile' + (photo ? ' filled' : '')}
        disabled={!ready || loading || busy || (slot !== 1 && !photos.some((p) => p.slot === 1))}
        onClick={() => choose(slot)} aria-label={slot === 1 ? 'انتخاب عکس اصلی' : 'انتخاب عکس ' + slot}>
        {photo ? <img src={authApiUrl(photo.image_url)} alt="" /> : <span className="photo-picker-icon">{slot === 1 ? <Camera size={24} /> : <Plus size={22} />}</span>}
        <span className="photo-picker-label">{slot === 1 ? 'عکس اصلی · ضروری' : 'عکس ' + slot + ' · اختیاری'}</span>
      </button>
    })}</div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
      onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void upload(files) }} />
    <button type="button" className="button button-secondary photo-picker-add" disabled={!ready || loading || busy || photos.length >= 4}
      onClick={() => choose([1, 2, 3, 4].find((slot) => !photos.some((p) => p.slot === slot)) ?? 1)}>
      <ImagePlus size={16} /> {busy ? 'در حال ارسال…' : 'افزودن عکس‌ها'}
    </button>
    <small>حداقل یک عکس اصلی و حداکثر چهار عکس انتخاب کن.</small>
    {error && <div className="auth-error" role="alert">{error}</div>}
    {error && !loading && photos.length === 0 && <button type="button" className="button button-secondary" onClick={() => { setError(''); setLoading(true); setReady(false); setLoadAttempt((n) => n + 1) }}>تلاش دوباره</button>}
  </div>
}
