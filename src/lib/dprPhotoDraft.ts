/** Photos chosen but not yet uploaded, kept in this browser beside the text draft. They are too big for localStorage. */
export interface PendingPhoto {
  id: string
  blob: Blob
}

const STORE = 'photos'

function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('lis-dpr', 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction(STORE, mode)
      const request = act(tx.objectStore(STORE))
      tx.oncomplete = () => {
        db.close()
        resolve(request.result as T)
      }
      tx.onerror = tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}

export async function readPhotos(key: string): Promise<PendingPhoto[]> {
  try {
    return (await run<PendingPhoto[] | undefined>('readonly', (s) => s.get(key))) ?? []
  } catch {
    return []
  }
}

export async function writePhotos(key: string, photos: PendingPhoto[]): Promise<void> {
  try {
    await run<unknown>('readwrite', (s) => (photos.length ? s.put(photos, key) : s.delete(key)))
  } catch {
    // Storage blocked or full: the photos stay on screen until the form is closed.
  }
}
