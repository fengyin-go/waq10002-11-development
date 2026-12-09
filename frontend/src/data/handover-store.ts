import { readFreshRows } from './local-store'
import type { EntryRow } from './types'
import {
  conflictMessage,
  excerptContentKey,
  excerptFromRow,
  inferStation,
  resolveReviewReference,
  type LeakExcerpt,
  type ResolvedReview,
  type ReviewRecord,
} from '@/domain/handover'

// 交班卡摘录与复核登记历史的独立存储。
// 与完整台账 pipeline-patrol:entries 分离：交付动作只写这里，
// 卡片读取这里的有限摘录；打开卡片本身不写任何数据。
const EXCERPTS_KEY = 'pipeline-patrol:leak-handover'
const REVIEW_RECORDS_KEY = 'pipeline-patrol:review-records'

// Node/vitest 环境没有 localStorage 时的进程内兜底。
const memory = new Map<string, string>()

function readStore<T>(key: string, fallback: T): T {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as T) : fallback
    } catch {
      return fallback
    }
  }
  const raw = memory.get(key)
  return raw ? (JSON.parse(raw) as T) : fallback
}

function writeStore(key: string, value: unknown): void {
  const text = JSON.stringify(value)
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(key, text)
    return
  }
  memory.set(key, text)
}

export function resetHandoverData(): void {
  memory.clear()
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(EXCERPTS_KEY)
    window.localStorage.removeItem(REVIEW_RECORDS_KEY)
  }
}

export function loadExcerpts(): LeakExcerpt[] {
  const value = readStore<LeakExcerpt[] | { excerpts: LeakExcerpt[] } | null>(EXCERPTS_KEY, null)
  if (Array.isArray(value)) return value
  if (value && Array.isArray(value.excerpts)) return value.excerpts
  return []
}

export function saveExcerpts(excerpts: LeakExcerpt[]): void {
  writeStore(EXCERPTS_KEY, excerpts)
}

// 把一条泄漏检测原件交付为只读交班卡摘录。
// 同一原件且公开内容未变时重复交付返回同一条摘录与复核编号，避免旧卡编号漂移。
export function publishLeakExcerpt(row: EntryRow, now: Date = new Date()): LeakExcerpt {
  const excerpts = loadExcerpts()
  const station = inferStation(row)
  const existing = excerpts.find((item) => Number(item.sourceId) === Number(row.id))
  if (existing) {
    const candidate = excerptFromRow(row, station, existing.seq, now)
    if (excerptContentKey(candidate) === excerptContentKey(existing)) return existing
    const seq = Math.max(0, ...excerpts.filter((item) => item.stationKey === station.key).map((item) => item.seq)) + 1
    const next = excerptFromRow(row, station, seq, now)
    excerpts.push(next)
    saveExcerpts(excerpts)
    return next
  }
  const seq = excerpts.filter((item) => item.stationKey === station.key).length + 1
  const excerpt = excerptFromRow(row, station, seq, now)
  excerpts.push(excerpt)
  saveExcerpts(excerpts)
  return excerpt
}

export function loadReviewRecords(): ReviewRecord[] {
  const value = readStore<ReviewRecord[] | null>(REVIEW_RECORDS_KEY, null)
  return Array.isArray(value) ? value : []
}

export function saveReviewRecords(records: ReviewRecord[]): void {
  writeStore(REVIEW_RECORDS_KEY, records)
}

// 隐患登记引用摘录时，冻结当时使用的摘录并留痕；后续原检测撤回或换新都不覆盖。
export function recordReviewUse(input: {
  reviewNo: string
  findingId: number
  findingNo: string
  excerpt: LeakExcerpt
  registeredAt?: string
}): ReviewRecord {
  const records = loadReviewRecords()
  const registeredAt = input.registeredAt ?? new Date().toISOString()
  const record: ReviewRecord = {
    reviewNo: input.reviewNo,
    findingId: input.findingId,
    findingNo: input.findingNo,
    findingStatus: '草稿',
    registeredAt,
    excerpt: JSON.parse(JSON.stringify(input.excerpt)) as LeakExcerpt,
  }
  const index = records.findIndex((item) => item.findingId === input.findingId)
  if (index >= 0) records[index] = record
  else records.push(record)
  saveReviewRecords(records)
  return record
}

export function markReviewSubmitted(findingId: number, status: string): void {
  const records = loadReviewRecords()
  const record = records.find((item) => item.findingId === findingId)
  if (record) {
    record.findingStatus = status
    saveReviewRecords(records)
  }
}

export function findReviewRecordByFinding(findingId: number): ReviewRecord | undefined {
  return loadReviewRecords().find((item) => item.findingId === findingId)
}

export function resolveReviewCode(code: string): ResolvedReview | null {
  return resolveReviewReference(
    code,
    loadExcerpts(),
    loadReviewRecords(),
    readFreshRows('leak'),
  )
}

// 提交隐患复核前的冲突核对：返回 null 表示可以继续流转，否则返回看得懂的冲突结论。
export function reviewConflictMessage(reviewRef: string): string | null {
  const resolved = resolveReviewCode(reviewRef)
  if (!resolved) {
    return `未找到复核编号「${reviewRef}」对应的已交付摘录，不能提交隐患复核；请从北站只读交班卡复制复核编号。`
  }
  return conflictMessage(resolved.excerpt, resolved.evaluation)
}
