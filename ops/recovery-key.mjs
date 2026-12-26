// Shared by the browser's recovery key download and the offline restore CLI.
const header = new TextEncoder().encode('WCK1')
async function wrapKey(password, salt) {
  const passwordBytes = new TextEncoder().encode(password)
  try {
    if (passwordBytes.length < 10) throw Error('Password required')
    const material = await crypto.subtle.importKey(
      'raw',
      passwordBytes,
      'PBKDF2',
      false,
      ['deriveKey'],
    )
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
  } finally {
    passwordBytes.fill(0)
  }
}
export async function newRecoveryFile(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await wrapKey(password, salt)
  const secret = crypto.getRandomValues(new Uint8Array(32))
  try {
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: header },
      key,
      secret,
    )
    return new Uint8Array([
      ...header,
      ...salt,
      ...iv,
      ...new Uint8Array(ciphertext),
    ])
  } finally {
    secret.fill(0)
  }
}
export async function unlockRecoveryFile(bytes, password) {
  if (bytes.length !== 80 || header.some((v, i) => v !== bytes[i]))
    throw Error('Invalid recovery file')
  const key = await wrapKey(password, bytes.slice(4, 20))
  const secret = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(20, 32), additionalData: header },
      key,
      bytes.slice(32),
    ),
  )
  try {
    return Array.from(secret, (n) => n.toString(16).padStart(2, '0')).join('')
  } finally {
    secret.fill(0)
  }
}
