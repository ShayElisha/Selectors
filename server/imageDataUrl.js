const DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/i

function matchesMagicBytes(type, buf) {
  if (type === 'png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    )
  }
  if (type === 'jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  }
  if (type === 'webp') {
    return (
      buf.length >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    )
  }
  return false
}

/**
 * True only when the data URL declares png/jpeg/webp AND the decoded bytes
 * actually start with that format's magic bytes. SVG and other payloads
 * disguised with an image MIME prefix are rejected.
 */
export function isValidImageDataUrl(value, maxLength = 180_000) {
  const raw = String(value || '').trim()
  if (!raw || raw.length > maxLength) return false
  const match = DATA_URL_RE.exec(raw)
  if (!match) return false
  let buf
  try {
    buf = Buffer.from(match[2], 'base64')
  } catch {
    return false
  }
  return matchesMagicBytes(match[1].toLowerCase(), buf)
}
