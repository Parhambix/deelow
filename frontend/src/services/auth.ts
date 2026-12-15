const apiBase = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')
export const authApiUrl = (path: string) => `${apiBase}${path}`

export type AuthSession = {
  authenticated: boolean
  onboarding_required: boolean
  user: { id: string; phone: string; display_name: string | null }
}

function csrfToken() {
  return document.cookie.split('; ').find((part) => part.startsWith('deelow_user_csrf='))?.split('=').slice(1).join('=') ?? ''
}

async function request<T>(path: string, body?: unknown, csrf = false): Promise<T> {
  const response = await fetch(`${apiBase}/api/v1/auth${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(csrf ? { 'X-CSRF-Token': csrfToken() } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const code = result?.detail?.code
    const messages: Record<string, string> = {
      invalid_invitation: 'کد دعوت معتبر نیست، استفاده شده یا منقضی شده است.',
      phone_already_registered: 'این شماره تلفن قبلاً ثبت شده است؛ وارد حساب شو.',
      adult_only: 'ثبت‌نام فقط برای افراد ۱۸ سال به بالا ممکن است.',
      invalid_credentials: 'شماره تلفن یا رمز عبور درست نیست.',
      login_rate_limited: 'تعداد تلاش‌ها زیاد شد؛ کمی بعد دوباره امتحان کن.',
      auth_required: 'برای ادامه وارد حساب شو.',
      csrf_validation_failed: 'نشست امن منقضی شده؛ صفحه را تازه‌سازی کن.',
      review_reason_required: 'برای رد پروفایل، دلیل را انتخاب یا وارد کن.',
    }
    throw new Error(messages[code] ?? result?.detail?.message ?? 'درخواست انجام نشد؛ دوباره تلاش کن.')
  }
  return result as T
}

export function registerAccount(input: { invite_code: string; phone: string; password: string; date_of_birth: string }) {
  return request<AuthSession>('/register', input)
}

export function loginAccount(input: { phone: string; password: string }) {
  return request<AuthSession>('/login', input)
}

export function fetchAuthSession() {
  return request<AuthSession>('/session')
}

export function completeOnboarding(input: { display_name: string; city: string; bio: string }) {
  return request<AuthSession>('/onboarding', input, true)
}

export function logoutAccount() {
  return request<{ authenticated: false }>('/logout', {}, true)
}

export function authRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (init.method && init.method !== 'GET') headers.set('X-CSRF-Token', csrfToken())
  return fetch(`${apiBase}/api/v1/auth${path}`, { ...init, headers, credentials: 'include' })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
      throw new Error('ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.')
    }).then(async (response) => {
    const body = await response.json().catch(() => null)
    if (!response.ok && path.startsWith('/profile-photos') && init.method === 'POST') {
      const code = body?.detail?.code
      if (response.status === 401 || response.status === 403) {
        throw new Error('نشست ورود منقضی شده است. دوباره وارد حساب شو و عکس را ارسال کن.')
      }
      if (response.status === 413) {
        throw new Error('عکس بیش از حد بزرگ است. عکس کوچک‌تری انتخاب کن.')
      }
      if (response.status === 415) {
        throw new Error('فرمت عکس قابل خواندن نیست. یک عکس JPG، PNG یا WebP انتخاب کن.')
      }
      throw new Error(body?.detail?.message ?? (code === 'invalid_photo_slot'
        ? 'جایگاه عکس معتبر نیست.'
        : 'ارسال عکس انجام نشد. دوباره تلاش کن.'))
    }
    if (!response.ok) throw new Error(body?.detail?.message ?? 'درخواست انجام نشد.')
    return body as T
  })
}
