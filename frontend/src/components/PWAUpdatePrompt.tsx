import { useRegisterSW } from 'virtual:pwa-register/react'
import { Download, X } from 'lucide-react'

export function PWAUpdatePrompt() {
  const { needRefresh: [needRefresh], offlineReady: [offlineReady, setOfflineReady], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (registration) window.setInterval(() => void registration.update(), 60 * 60 * 1000)
    },
  })
  if (!needRefresh && !offlineReady) return null
  return <aside className="pwa-toast" role="status" aria-live="polite">
    <span>{needRefresh ? 'نسخهٔ تازهٔ دیلو آماده است.' : 'پوستهٔ دیلو برای استفادهٔ آفلاین آماده شد.'}</span>
    {needRefresh && <button className="icon-button" aria-label="به‌روزرسانی" onClick={() => void updateServiceWorker(true)}><Download size={17} /></button>}
    {!needRefresh && <button className="icon-button" aria-label="بستن" onClick={() => setOfflineReady(false)}><X size={17} /></button>}
  </aside>
}
