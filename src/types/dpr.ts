// The daily progress report tables (supabase/migrations/20261222000000_dpr.sql). Kept apart from types/database.ts until
// that file is next generated from the live schema.

export type DprWorkItem = {
  id: string
  project_id: string
  name: string
  unit: string
  total_scope: number | null
  sort_order: number
  archived_at: string | null
  created_by: string | null
  created_at: string
}

export type DprReport = {
  id: string
  project_id: string
  report_date: string
  prepared_by: string
  weather: string | null
  start_time: string | null
  end_time: string | null
  other_work: string | null
  hindrances: string | null
  toolbox_talk: boolean
  incident: boolean
  incident_note: string | null
  plan_tomorrow: string | null
  remarks: string | null
  /** The manpower supplier on site; the name is kept even if the vendor is later removed. */
  contractor_vendor_id: string | null
  contractor_name: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
}

export type DprManpower = {
  id: string
  report_id: string
  trade: string
  source: 'own' | 'agency'
  head_count: number
}

export type DprWorkEntry = {
  id: string
  report_id: string
  project_id: string
  work_item_id: string
  quantity: number
}

export type DprMaterial = {
  id: string
  report_id: string
  name: string
  quantity: number
  unit: string
  sort_order: number
}

export type DprMachine = {
  id: string
  report_id: string
  name: string
  units: number
  hours: number
  sort_order: number
}

export type DprPhoto = {
  id: string
  report_id: string
  project_id: string
  path: string
  caption: string | null
  created_by: string | null
  created_at: string
}

/** One report with all its lines, read in a single request. */
export type DprReportFull = DprReport & {
  dpr_manpower: DprManpower[]
  dpr_work_entries: DprWorkEntry[]
  dpr_materials: DprMaterial[]
  dpr_machinery: DprMachine[]
  dpr_photos: DprPhoto[]
}

/** What save_dpr takes: the whole report. */
export type DprPayload = {
  id?: string
  updated_at?: string
  project_id: string
  report_date: string
  prepared_by: string
  weather: string
  other_work: string
  hindrances: string
  toolbox_talk: boolean
  incident: boolean
  incident_note: string
  plan_tomorrow: string
  remarks: string
  contractor_vendor_id: string
  contractor_name: string
  manpower: { trade: string; source: 'own' | 'agency'; head_count: number }[]
  work: { work_item_id: string; quantity: number }[]
  materials: { name: string; quantity: number; unit: string }[]
  machinery: { name: string; units: number; hours: number }[]
}

type Table<Row, Insert> = { Row: Row; Insert: Insert; Update: Partial<Insert>; Relationships: [] }

export type DprWorkItemInsert = {
  project_id: string
  name: string
  unit: string
  total_scope: number | null
  sort_order?: number
  archived_at?: string | null
}

export type DprDatabase = {
  public: {
    Tables: {
      dpr_work_items: Table<DprWorkItem, DprWorkItemInsert>
      dpr_reports: Table<DprReport, Partial<DprReport>>
      dpr_manpower: Table<DprManpower, Partial<DprManpower>>
      dpr_work_entries: Table<DprWorkEntry, Partial<DprWorkEntry>>
      dpr_materials: Table<DprMaterial, Partial<DprMaterial>>
      dpr_machinery: Table<DprMachine, Partial<DprMachine>>
      dpr_photos: Table<DprPhoto, Partial<DprPhoto>>
    }
    Views: Record<never, never>
    Functions: {
      save_dpr: { Args: { p: DprPayload }; Returns: string }
      dpr_contractors: { Args: { p_project: string }; Returns: { id: string; name: string }[] }
    }
    Enums: Record<never, never>
    CompositeTypes: Record<never, never>
  }
}
