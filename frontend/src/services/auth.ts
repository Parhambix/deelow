import { readJson } from './network'

const apiBase = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_BASE_URL ?? '')
export const authApiUrl = (path: string) => `${apiBase}${path}`

export type AuthSession = {
  authenticated: boolean
  onboarding_required: boolean
  user: { id: string; phone: string; display_name: string | null }
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message)
    this.name = 'ApiError'
  }
}

export function isAuthRequired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401 && error.code === 'auth_required'
}

function csrfToken() {
  return document.cookie.split('; ').find((part) => part.startsWith('deelow_user_csrf='))?.split('=').slice(1).join('=') ?? ''
}

async function request<T>(path: string, body?: unknown, csrf = false, signal?: AbortSignal): Promise<T> {
  const url = `${apiBase}/api/v1/auth${path}`
  const init: RequestInit = {
    ...(signal ? { signal } : {}),
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(csrf ? { 'X-CSRF-Token': csrfToken() } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }
  const { response, data: result } = body === undefined
    ? await readJson(url, init)
    : await fetch(url, init).then(async response => ({ response, data: await response.json().catch(() => null) }))
  if (!response.ok) {
    const code = result?.detail?.code
    const messages: Record<string, string> = {
      invalid_invitation: 'کد دعوت معتبر نیست، استفاده شده یا منقضی شده است.',
      phone_already_registered: 'این شماره تلفن قبلاً ثبت شده است؛ وارد حساب شو.',
      adult_only: 'ثبت‌نام فقط برای افراد ۱۸ سال به بالا ممکن است.',
      invalid_credentials: 'شماره تلفن یا رمز عبور درست نیست.',
      invalid_password_reset: 'لینک تغییر رمز معتبر نیست، منقضی شده یا قبلاً استفاده شده است. از ادمین لینک جدید بگیر.',
      invalid_new_password: 'رمز جدید باید بین ۸ تا ۱۲۸ کاراکتر باشد.',
      login_rate_limited: 'تعداد تلاش‌ها زیاد شد؛ کمی بعد دوباره امتحان کن.',
      auth_required: 'برای ادامه وارد حساب شو.',
      csrf_validation_failed: 'نشست امن منقضی شده؛ صفحه را تازه‌سازی کن.',
      review_reason_required: 'برای رد پروفایل، دلیل را انتخاب یا وارد کن.',
    }
    throw new ApiError(messages[code] ?? result?.detail?.message ?? 'درخواست انجام نشد؛ دوباره تلاش کن.', response.status, code)
  }
  return result as T
}

export function registerAccount(input: { invite_code: string; phone: string; password: string; date_of_birth: string }) {
  return request<AuthSession>('/register', input)
}

export function loginAccount(input: { phone: string; password: string }) {
  return request<AuthSession>('/login', input)
}

export function resetPassword(token: string, password: string) {
  return request<{ reset: true }>('/reset-password', { token, password })
}

export async function fetchAuthSession(signal?: AbortSignal) {
  const session = await request<AuthSession>('/session', undefined, false, signal)
  if (!session?.authenticated || !session.user?.id) throw new Error('پاسخ نشست معتبر نیست؛ دوباره تلاش کن.')
  return session
}

// A verified 401 means guest. An unavailable server is not a logout.
export async function fetchOptionalAuthSession(signal?: AbortSignal): Promise<AuthSession | null> {
  try {
    return await fetchAuthSession(signal)
  } catch (error) {
    if (isAuthRequired(error)) return null
    throw error
  }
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
  const url = `${apiBase}/api/v1/auth${path}`
  const options: RequestInit = { ...init, headers, credentials: 'include' }
  const read = !init.method || init.method === 'GET'
  const result = read ? readJson(url, options)
    : fetch(url, options).then(async response => ({ response, data: await response.json().catch(() => null) }))
  return result.then(({ response, data: body }) => {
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
    if (!response.ok) throw new ApiError(body?.detail?.message ?? 'درخواست انجام نشد.', response.status, body?.detail?.code)
    return body as T
  }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (error instanceof TypeError) throw new Error('ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کن و دوباره تلاش کن.')
    throw error
  })
}
