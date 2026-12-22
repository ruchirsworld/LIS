import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Button } from '../../components/ui'
import { compressImage } from '../../lib/compressImage'
import { newId } from '../../lib/newId'
import type { PendingPhoto } from '../../lib/dprPhotoDraft'
import { useDprPhotoUrls } from '../../lib/queries/dpr'
import type { DprPhoto } from '../../types/dpr'

const MAX_PHOTOS = 20

export function PhotoGrid({ photos }: { photos: { id: string; url?: string | null; note?: string; onRemove?: () => void; label: string }[] }) {
  return (
    <ul className="dpr-photos">
      {photos.map((p) => (
        <li key={p.id}>
          {p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer">
              <img src={p.url} alt={p.label} loading="lazy" />
            </a>
          ) : (
            <span className="note">Loading…</span>
          )}
          {p.note && <span className="note">{p.note}</span>}
          {p.onRemove && (
            <button type="button" className="btn link dpr-delete" onClick={p.onRemove} aria-label={`Remove ${p.label}`}>
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** The form's photo section: what is saved on the report, what is waiting to upload, and the two ways to add more. */
export function PhotoPicker({
  saved,
  canRemove,
  onRemoveSaved,
  pending,
  onPending,
}: {
  saved: DprPhoto[]
  canRemove: (photo: DprPhoto) => boolean
  onRemoveSaved: (photo: DprPhoto) => void
  pending: PendingPhoto[]
  onPending: (change: (now: PendingPhoto[]) => PendingPhoto[]) => void
}) {
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const urls = useDprPhotoUrls(saved.map((p) => p.path))
  const room = MAX_PHOTOS - saved.length - pending.length

  const previews = useMemo(() => new Map(pending.map((p) => [p.id, URL.createObjectURL(p.blob)])), [pending])
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews])

  async function add(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])]
    e.target.value = ''
    if (!files.length) return
    setProblem(files.length > room ? `A report holds ${MAX_PHOTOS} photos; the extra ones were left out.` : '')
    setBusy(true)
    for (const file of files.slice(0, room)) {
      try {
        const blob = await compressImage(file, 1600, 0.75, true)
        onPending((now) => [...now, { id: newId(), blob }])
      } catch {
        setProblem(`${file.name} could not be read as a photo.`)
      }
    }
    setBusy(false)
  }

  return (
    <section className="hub-card dpr-stack">
      <h3 className="hub-h3">Photos</h3>
      {(saved.length > 0 || pending.length > 0) && (
        <PhotoGrid
          photos={[
            ...saved.map((p, i) => ({ id: p.id, url: urls.data?.get(p.path), label: `photo ${i + 1}`, onRemove: canRemove(p) ? () => onRemoveSaved(p) : undefined })),
            ...pending.map((p, i) => ({
              id: p.id,
              url: previews.get(p.id),
              note: 'Not uploaded yet',
              label: `photo ${saved.length + i + 1}`,
              onRemove: () => onPending((now) => now.filter((n) => n.id !== p.id)),
            })),
          ]}
        />
      )}
      {pending.length > 0 && <div className="note">New photos upload when you save the report.</div>}
      {problem && <div className="note">{problem}</div>}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={add} />
      <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={add} />
      <div className="dpr-actions dpr-wrap">
        <Button type="button" variant="secondary" disabled={busy || room <= 0} onClick={() => camera.current?.click()}>
          Take photo
        </Button>
        <Button type="button" variant="secondary" disabled={busy || room <= 0} onClick={() => gallery.current?.click()}>
          {busy ? 'Adding…' : 'Choose from gallery'}
        </Button>
      </div>
    </section>
  )
}
