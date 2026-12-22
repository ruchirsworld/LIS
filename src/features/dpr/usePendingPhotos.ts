import { useCallback, useEffect, useState } from 'react'
import { readPhotos, writePhotos, type PendingPhoto } from '../../lib/dprPhotoDraft'

/** Photos waiting to be uploaded, restored if the form was left or the phone reloaded the page. */
export function usePendingPhotos(key: string) {
  const [pending, setPending] = useState<PendingPhoto[]>([])
  useEffect(() => {
    let live = true
    void readPhotos(key).then((saved) => {
      if (live && saved.length) setPending((now) => [...saved.filter((s) => !now.some((n) => n.id === s.id)), ...now])
    })
    return () => {
      live = false
    }
  }, [key])

  const update = useCallback(
    (change: (now: PendingPhoto[]) => PendingPhoto[]) =>
      setPending((now) => {
        const next = change(now)
        void writePhotos(key, next)
        return next
      }),
    [key]
  )
  return [pending, update] as const
}
