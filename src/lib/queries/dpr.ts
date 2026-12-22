import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../supabase'
import type { DprDatabase, DprPayload, DprPhoto, DprReportFull, DprWorkItemInsert } from '../../types/dpr'
import { newId } from '../newId'

// The same signed-in client, typed for the report tables.
const db = supabase as unknown as SupabaseClient<DprDatabase>

/** True when the database does not have the report tables yet (the migration has not been applied). */
export function isDprMissing(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === 'PGRST205' || code === '42P01'
}

const retry = (count: number, error: unknown) => !isDprMissing(error) && count < 1

/** Each of these returns only what the signed-in person may see; the database decides that. */
export function useDprWorkItems() {
  return useQuery({
    queryKey: ['dpr', 'work_items'],
    retry,
    queryFn: async () => {
      const { data, error } = await db.from('dpr_work_items').select('*').order('sort_order').order('name')
      if (error) throw error
      return data
    },
  })
}

export function useDprReports() {
  return useQuery({
    queryKey: ['dpr', 'reports'],
    retry,
    queryFn: async () => {
      const { data, error } = await db.from('dpr_reports').select('*').order('report_date', { ascending: false })
      if (error) throw error
      return data
    },
  })
}

export function useDprManpower() {
  return useQuery({
    queryKey: ['dpr', 'manpower'],
    retry,
    queryFn: async () => {
      const { data, error } = await db.from('dpr_manpower').select('*')
      if (error) throw error
      return data
    },
  })
}

export function useDprWorkEntries() {
  return useQuery({
    queryKey: ['dpr', 'work_entries'],
    retry,
    queryFn: async () => {
      const { data, error } = await db.from('dpr_work_entries').select('*')
      if (error) throw error
      return data
    },
  })
}

/** Manpower suppliers in the project's city: names only, so supervisors can pick one without reading the vendor list. */
export function useDprContractors(projectId: string) {
  return useQuery({
    queryKey: ['dpr', 'contractors', projectId],
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.rpc('dpr_contractors', { p_project: projectId })
      if (error) throw error
      return data
    },
  })
}

/** The report of one project and day with all its lines, or null. Always read fresh, so an edit starts from what is saved. */
export function useDprReportForDate(projectId: string, date: string) {
  return useQuery({
    queryKey: ['dpr', 'report', projectId, date],
    retry,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await db
        .from('dpr_reports')
        .select('*, dpr_manpower(*), dpr_work_entries(*), dpr_materials(*), dpr_machinery(*), dpr_photos(*)')
        .eq('project_id', projectId)
        .eq('report_date', date)
        .maybeSingle()
      if (error) throw error
      return data as unknown as DprReportFull | null
    },
  })
}

/** Saves a whole report in one database call: all of it or none of it. */
export function useSaveDpr() {
  const qc = useQueryClient()
  return useMutation({
    meta: { quiet: true },
    // Without a signal the save fails at once and the draft stays, rather than waiting and sending later.
    networkMode: 'always',
    mutationFn: async (payload: DprPayload) => {
      const { data, error } = await db.rpc('save_dpr', { p: payload })
      if (error) throw error
      return data
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['dpr'] })
    },
  })
}

const photos = () => supabase.storage.from('dpr-photos')

/** Puts one photo in the private bucket and records it on the report. The report must already be saved. */
export async function uploadDprPhoto(projectId: string, reportId: string, blob: Blob) {
  const path = `${projectId}/${reportId}/${newId()}.jpg`
  const stored = await photos().upload(path, blob, { contentType: 'image/jpeg' })
  if (stored.error) throw stored.error
  const { error } = await db.from('dpr_photos').insert({ report_id: reportId, project_id: projectId, path })
  if (error) {
    await photos().remove([path])
    throw error
  }
}

/** The record goes first: a file left behind is harmless, a record without its file is a broken picture. */
export async function deleteDprPhoto(photo: DprPhoto) {
  const { data, error } = await db.from('dpr_photos').delete().eq('id', photo.id).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('This photo was not removed.')
  await photos().remove([photo.path])
}

export async function downloadDprPhoto(path: string): Promise<Blob> {
  const { data, error } = await photos().download(path)
  if (error) throw error
  return data
}

/** Short-lived links for looking at photos; the bucket is private. */
export function useDprPhotoUrls(paths: string[]) {
  return useQuery({
    queryKey: ['dpr', 'photo-urls', ...paths],
    enabled: paths.length > 0,
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await photos().createSignedUrls(paths, 3600)
      if (error) throw error
      return new Map(data.map((d) => [d.path ?? '', d.signedUrl]))
    },
  })
}

/** Admin only (the database refuses anyone else). The report's lines go with it; its photo files are removed after. */
export function useDeleteDprReport() {
  const qc = useQueryClient()
  return useMutation({
    meta: { quiet: true },
    mutationFn: async ({ id, paths }: { id: string; paths: string[] }) => {
      const { data, error } = await db.from('dpr_reports').delete().eq('id', id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('This report was not deleted.')
      if (paths.length) await photos().remove(paths)
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['dpr'] })
    },
  })
}

function useRefreshItems() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ['dpr', 'work_items'] })
}

/** Adds a work item, or changes the one named by `id`. */
export function useSaveDprWorkItem() {
  const refresh = useRefreshItems()
  return useMutation({
    mutationFn: async ({ id, values }: { id?: string; values: Partial<DprWorkItemInsert> }) => {
      const { error } = id
        ? await db.from('dpr_work_items').update(values).eq('id', id).select('id').single()
        : await db.from('dpr_work_items').insert(values as DprWorkItemInsert).select('id').single()
      if (error) throw error
    },
    onSuccess: refresh,
  })
}

export function useDeleteDprWorkItem() {
  const refresh = useRefreshItems()
  return useMutation({
    mutationFn: async (id: string) => {
      // A delete the rules refuse removes nothing and says nothing, so check that a row went.
      const { data, error } = await db.from('dpr_work_items').delete().eq('id', id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('This item was not deleted.')
    },
    onSuccess: refresh,
  })
}
