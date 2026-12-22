import { emptyDprForm, type DprForm } from './calc/dprForm'

/** Unsaved entries, kept in this browser. `base` is the saved version they were started from (null: no report yet). */
export interface DprDraft {
  base: string | null
  form: DprForm
}

export const draftKey = (userId: string, projectId: string, date: string) => `lis.dpr.draft.${userId}.${projectId}.${date}`

export function readDraft(key: string): DprDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key) ?? 'null') as DprDraft | null
    if (!draft?.form) return null
    return { base: draft.base ?? null, form: { ...emptyDprForm(''), ...draft.form } }
  } catch {
    return null
  }
}

export function writeDraft(key: string, draft: DprDraft) {
  try {
    localStorage.setItem(key, JSON.stringify(draft))
  } catch {
    // Storage full or blocked: the form still works, without a draft.
  }
}

export function removeDraft(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    // Nothing to do.
  }
}
