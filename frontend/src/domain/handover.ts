import type { EntryRow, ReviewSnapshot } from '@/data/types'

// 泄漏检测只读交班卡（复核摘录）的领域逻辑。
// 卡片只交付班组核对所需的有限字段：复核编号、原检测编号、方式、读数、时刻、确认状态；
// 原始附注、负责人等个人信息不进入摘录，也不允许从卡片回写完整台账。

export type StationKey = 'bei' | 'nan' | 'unknown'

export interface StationInfo {
  key: StationKey
  label: string
  code: string
}

export interface LeakExcerpt {
  kind: 'leak-excerpt'
  reviewNo: string
  stationKey: StationKey
  stationLabel: string
  stationCode: string
  sourceModule: 'leak'
  sourceId: number
  originalNo: string
  method: string
  reading: string
  observedAt: string
  confirmStatus: string
  deliveredAt: string
  seq: number
}

export interface ReviewRecord {
  reviewNo: string
  findingId: number
  findingNo: string
  findingStatus: string
  registeredAt: string
  excerpt: LeakExcerpt
}

export type CardEvaluation =
  | { state: 'current'; liveStatus: string }
  | { state: 'withdrawn'; liveStatus: string; conclusion: string }
  | { state: 'missing'; liveStatus: ''; conclusion: string }

const NORTH: StationInfo = { key: 'bei', label: '北站', code: 'BZ' }
const SOUTH: StationInfo = { key: 'nan', label: '南站', code: 'NZ' }
const UNKNOWN_STATION: StationInfo = { key: 'unknown', label: '未指定站点', code: 'NA' }

// 浏览参数里的站点写法很多：中文站名、拼音、英文、编码都归一到同一站点。
export function normalizeStationQuery(raw: string | null | undefined): StationInfo | null {
  if (!raw) return null
  const text = String(raw).trim().toLowerCase()
  if (!text) return null
  if (/南|south|nan|nz/.test(text)) return SOUTH
  if (/北|north|bei|bz/.test(text)) return NORTH
  return null
}

function stationFromText(text: string): StationInfo | null {
  if (!text) return null
  const lower = text.toLowerCase()
  if (/南站|南\s*站|south\s*station|\bsouth\b|\bnan\b|\bnz\b/.test(lower)) return SOUTH
  if (/北站|北\s*站|north\s*station|\bnorth\b|\bbei\b|\bbz\b/.test(lower)) return NORTH
  return null
}

// 从完整台账行推断站点。只用于归类交付，推断时扫描的文本不会渲染到卡片上。
export function inferStation(row: EntryRow): StationInfo {
  const priorityKeys = ['站点', '车站', '站名', '所属站', ' station', 'site', 'station']
  const priorityText = priorityKeys
    .map((key) => (row[key] === undefined ? '' : String(row[key])))
    .join(' ')
  const priorityHit = stationFromText(priorityText)
  if (priorityHit) return priorityHit

  const codeText = String(row['登记编号'] ?? '')
  const codeHit = stationFromText(codeText)
  if (codeHit) return codeHit

  // 合成记录通常把站名写在附注或负责人描述里；仅作归类依据。
  const allText = Object.values(row)
    .filter((value): value is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof value))
    .join(' ')
  const northHits = (allText.match(/北站|北\s*站|north|\bbei\b|\bbz\b/gi) ?? []).length
  const southHits = (allText.match(/南站|南\s*站|south|\bnan\b|\bnz\b/gi) ?? []).length
  if (northHits === 0 && southHits === 0) return UNKNOWN_STATION
  return northHits >= southHits ? NORTH : SOUTH
}

function pad3(value: number): string {
  return String(value).padStart(3, '0')
}

export function formatDateStamp(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

export function buildReviewNo(station: StationInfo, date: Date, seq: number): string {
  return `FH-${station.code}-${formatDateStamp(date)}-${pad3(seq)}`
}

function textOf(row: EntryRow, field: string): string {
  const value = row[field]
  return value === undefined || value === null ? '' : String(value).trim()
}

// 白名单投影：摘录里永远只有这几个公开字段。
export function excerptFromRow(
  row: EntryRow,
  station: StationInfo,
  seq: number,
  now: Date = new Date(),
): LeakExcerpt {
  const originalNo = textOf(row, '登记编号')
  return {
    kind: 'leak-excerpt',
    reviewNo: buildReviewNo(station, now, seq),
    stationKey: station.key,
    stationLabel: station.label,
    stationCode: station.code,
    sourceModule: 'leak',
    sourceId: Number(row.id) || 0,
    originalNo,
    method: textOf(row, '检测方式'),
    reading: textOf(row, '浓度读数'),
    observedAt: textOf(row, '检测时刻'),
    confirmStatus: textOf(row, 'status') || textOf(row, '确认状态'),
    deliveredAt: now.toISOString(),
    seq,
  }
}

export function excerptContentKey(excerpt: LeakExcerpt): string {
  return [
    excerpt.sourceId,
    excerpt.originalNo,
    excerpt.stationLabel,
    excerpt.method,
    excerpt.reading,
    excerpt.observedAt,
    excerpt.confirmStatus,
  ].join('|')
}

export function toReviewSnapshot(excerpt: LeakExcerpt, registeredAt: string): ReviewSnapshot {
  return {
    reviewNo: excerpt.reviewNo,
    originalNo: excerpt.originalNo,
    stationLabel: excerpt.stationLabel,
    method: excerpt.method,
    reading: excerpt.reading,
    observedAt: excerpt.observedAt,
    confirmStatus: excerpt.confirmStatus,
    deliveredAt: excerpt.deliveredAt,
    registeredAt,
  }
}

function findLiveLeakRow(excerpt: LeakExcerpt, freshLeakRows: EntryRow[]): EntryRow | undefined {
  return freshLeakRows.find((row) => {
    if (excerpt.sourceId && Number(row.id) === excerpt.sourceId) return true
    return excerpt.originalNo !== '' && String(row['登记编号'] ?? '') === excerpt.originalNo
  })
}

// 用台账当前状态核对已交付摘录：撤回/缺失即失效，需要给出看得懂的结论和原编号。
export function evaluateExcerpt(excerpt: LeakExcerpt, freshLeakRows: EntryRow[]): CardEvaluation {
  const live = findLiveLeakRow(excerpt, freshLeakRows)
  if (!live) {
    return {
      state: 'missing',
      liveStatus: '',
      conclusion: `${excerpt.stationLabel}检测「${excerpt.originalNo || excerpt.reviewNo}」的原记录在泄漏检测台账中已查无此单，该摘录不能作为当前复核依据；请回到工作台核对原编号。`,
    }
  }
  const liveStatus = String(live.status ?? '')
  if (liveStatus === '已撤回') {
    return {
      state: 'withdrawn',
      liveStatus,
      conclusion: `${excerpt.stationLabel}检测「${excerpt.originalNo}」已在泄漏检测工作台被真实撤回（当前状态：已撤回）。先前交付的摘录只能说明交付时的内容，已不能作为当前复核依据；请以工作台当前记录或重新交付的摘录为准。`,
    }
  }
  return { state: 'current', liveStatus: liveStatus || excerpt.confirmStatus }
}

export function conflictMessage(excerpt: LeakExcerpt, evaluation: CardEvaluation): string | null {
  if (evaluation.state === 'current') return null
  return `复核冲突：${evaluation.conclusion}`
}

export interface ResolvedReview {
  excerpt: LeakExcerpt
  evaluation: CardEvaluation
}

// 接班人在隐患记录里填写的引用可能是复核编号，也可能直接是原检测编号；
// 摘录存储与历史复核快照都参与解析，保证先前登记使用的摘录仍可查到。
export function resolveReviewReference(
  code: string,
  excerpts: LeakExcerpt[],
  reviewRecords: ReviewRecord[],
  freshLeakRows: EntryRow[],
): ResolvedReview | null {
  const wanted = code.trim().toLowerCase()
  if (!wanted) return null

  const snapshotExcerpts = reviewRecords.map((record) => record.excerpt)
  const candidates = [...excerpts, ...snapshotExcerpts]
  const matched = candidates.find((excerpt) => {
    return (
      excerpt.reviewNo.toLowerCase() === wanted ||
      excerpt.originalNo.toLowerCase() === wanted
    )
  })
  if (matched) {
    return { excerpt: matched, evaluation: evaluateExcerpt(matched, freshLeakRows) }
  }

  // 兜底：引用的是台账里的原检测编号，但尚未生成摘录存储记录时，
  // 只有已确认的原检测才能被当作已交付依据解析。
  const ledgerRow = freshLeakRows.find(
    (row) => String(row['登记编号'] ?? '').trim().toLowerCase() === wanted,
  )
  if (ledgerRow && ledgerRow.status === '已确认') {
    const station = inferStation(ledgerRow)
    const excerpt = excerptFromRow(ledgerRow, station, 0)
    excerpt.reviewNo = `FH-${station.code}-LEGACY`
    return { excerpt, evaluation: evaluateExcerpt(excerpt, freshLeakRows) }
  }
  return null
}
