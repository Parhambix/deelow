const MAX_UPLOAD_BYTES = 15 * 1024 * 1024

export async function prepareProfilePhoto(file: File): Promise<Blob> {
  const supported = /^(image\/(jpeg|png|webp))$/i.test(file.type)
    || /\.(jpe?g|png|webp)$/i.test(file.name)
  // The server validates the image bytes and converts these formats to WebP.
  if (supported && file.size <= MAX_UPLOAD_BYTES) return file

  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 1200
    const context = canvas.getContext('2d')
    if (!context) throw new Error('image context unavailable')
    const ratio = 4 / 5
    let sx = 0, sy = 0, sw = image.naturalWidth, sh = image.naturalHeight
    if (!sw || !sh) throw new Error('empty image')
    if (sw / sh > ratio) { sw = sh * ratio; sx = (image.naturalWidth - sw) / 2 }
    else { sh = sw / ratio; sy = (image.naturalHeight - sh) / 2 }
    context.drawImage(image, sx, sy, sw, sh, 0, 0, 960, 1200)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error('encoding failed')), 'image/jpeg', 0.9)
    })
    return blob
  } catch {
    throw new Error('این عکس قابل خواندن نیست. یک عکس JPG، PNG یا WebP انتخاب کن.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function profilePhotoFilename(blob: Blob, slot: number): string {
  const extension = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg'
  return `profile-${slot}.${extension}`
}
