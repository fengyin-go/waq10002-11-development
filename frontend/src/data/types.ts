/** 交班卡摘录在隐患记录上冻结的当时快照（全部为可展示字符串）。 */
export type ReviewSnapshot = {
  reviewNo: string
  originalNo: string
  stationLabel: string
  method: string
  reading: string
  observedAt: string
  confirmStatus: string
  deliveredAt: string
  registeredAt: string
}

/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  /** 隐患记录引用的泄漏检测复核编号。 */
  reviewRef?: string
  /** 登记复核当时使用的摘录快照，后续原检测变化也不覆盖它。 */
  reviewSnapshot?: ReviewSnapshot
  [field: string]: string | number | boolean | ReviewSnapshot | undefined
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
