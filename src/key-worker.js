import { argon2id } from 'hash-wasm'

// Format 1 uses RFC 9106's second profile. Terminate the worker after one
// derivation so its WebAssembly heap is not retained by the editor.
self.onmessage = async ({ data: { password, salt } }) => {
  try {
    const bytes = await argon2id({
      password,
      salt,
      memorySize: 65536,
      parallelism: 4,
      iterations: 3,
      hashLength: 32,
      outputType: 'binary',
    })
    self.postMessage(bytes, [bytes.buffer])
  } catch {
    self.postMessage(null)
  } finally {
    password.fill(0)
  }
}
