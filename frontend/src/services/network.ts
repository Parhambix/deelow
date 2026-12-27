// GET requests must stop waiting even when the network or response body stalls.
// Preserve query cancellation and do not impose an upload deadline on writes.
export const READ_TIMEOUT_MS = 12_000

export async function readJson(url: string, init: RequestInit = {}) {
  const parentSignal = init.signal
  const controller = new AbortController()
  const cancel = () => controller.abort(parentSignal?.reason)
  if (parentSignal?.aborted) cancel()
  else parentSignal?.addEventListener('abort', cancel, { once: true })
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
      reject(new Error('پاسخ سرور بیش از حد طول کشید؛ دوباره تلاش کن.'))
    }, READ_TIMEOUT_MS)
  })
  try {
    return await Promise.race([
      (async () => {
        const response = await fetch(url, { ...init, signal: controller.signal })
        const data = await response.json().catch((error: unknown) => {
          if (controller.signal.aborted) throw error
          return null
        })
        return { response, data }
      })(),
      deadline,
    ])
  } catch (error) {
    if (timedOut) throw new Error('پاسخ سرور بیش از حد طول کشید؛ دوباره تلاش کن.')
    throw error
  } finally {
    clearTimeout(timer)
    parentSignal?.removeEventListener('abort', cancel)
  }
}
