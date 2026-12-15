import { useEffect, useState } from 'react'
import { Image, LoaderCircle } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import '../events/receipt.css'

const API = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')

export function ReceiptViewer({ eventId, userId }: { eventId: number; userId: string }) {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  async function show() {
    setOpen(true); setLoading(true); setError(''); setUrl('')
    try {
      const response = await fetch(API + '/api/v1/admin/events/' + eventId + '/participants/' + userId + '/receipt', { credentials: 'include' })
      if (response.status === 401 || response.status === 403) throw new Error('برای دیدن رسید دوباره وارد پنل ادمین شو.')
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
        throw new Error('فایل رسید در دسترس نیست.')
      }
      setUrl(URL.createObjectURL(await response.blob()))
    } catch (err) { setError(err instanceof Error ? err.message : 'باز کردن رسید انجام نشد.') }
    finally { setLoading(false) }
  }
  return <>
    <button type="button" className="admin-secondary receipt-view-button" onClick={() => void show()}><Image size={14} /> مشاهده رسید</button>
    <Dialog open={open} onOpenChange={(value) => { setOpen(value); if (!value) setUrl('') }}
      title="رسید پرداخت" contentClassName="receipt-view-dialog">
      {loading ? <LoaderCircle className="spin" /> : error ? <p role="alert">{error}</p> : url ? <img src={url} alt="تصویر رسید پرداخت" /> : null}
    </Dialog>
  </>
}
