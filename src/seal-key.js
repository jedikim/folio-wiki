import { v1 } from '../compat.mjs'
// Only the browser sees the value entered at registration. The server receives
// an authenticated envelope for the current account, key ID and installation.
export async function sealKey(value, account, wrapping) {
  const id = crypto.randomUUID()
  const aad = new TextEncoder().encode(
    JSON.stringify([v1 + '-gemini-v1', account, id, wrapping.kid]),
  )
  const rsa = await crypto.subtle.importKey(
    'spki',
    Uint8Array.from(atob(wrapping.spki), (c) => c.charCodeAt(0)),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  )
  const raw = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const input = new TextEncoder().encode(value)
  try {
    const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [
      'encrypt',
    ])
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      aes,
      input,
    )
    const wrapped = await crypto.subtle.encrypt(
      { name: 'RSA-OAEP', label: aad },
      rsa,
      raw,
    )
    const pack = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
    return {
      id,
      kid: wrapping.kid,
      iv: pack(iv),
      cipher: pack(cipher),
      wrapped: pack(wrapped),
    }
  } finally {
    raw.fill(0)
    input.fill(0)
  }
}
