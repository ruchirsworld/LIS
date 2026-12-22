/** A random id. crypto.randomUUID is missing when the app is opened over plain http, as on a phone on the office Wi-Fi. */
export function newId(): string {
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
