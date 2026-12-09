import { describe, it, expect, beforeEach } from 'vitest'
import { createEntry, runAction, listEntries } from '@/api/local-service'
import { resetRows, saveRows } from '@/data/local-store'
import { MODULES } from '@/data/modules'
import type { EntryRow } from '@/data/types'
import {
  normalizeStationQuery,
  inferStation,
  excerptFromRow,
  evaluateExcerpt,
  resolveReviewReference,
} from '@/domain/handover'
import {
  publishLeakExcerpt,
  resetHandoverData,
  recordReviewUse,
  findReviewRecordByFinding,
  resolveReviewCode,
  reviewConflictMessage,
} from '@/data/handover-store'

function northRow(overrides: Partial<EntryRow> = {}): EntryRow {
  return {
    id: 101,
    status: '已确认',
    pending: false,
    abnormal: false,
    检测方式: '激光甲烷遥测',
    浓度读数: '0.82 %LEL',
    检测时刻: '2026-12-09 09:30',
    登记编号: 'LK-BZ-20261209-01',
    负责人: '王建国（北站值班站长）',
    生效版本: 'v1',
    附注: '北站东侧阀组附近检出，勿外传的原始备注',
    ...overrides,
  }
}

function southRow(): EntryRow {
  return {
    id: 202,
    status: '已确认',
    pending: false,
    abnormal: false,
    检测方式: '火焰离子化',
    浓度读数: '1.46 %LEL',
    检测时刻: '2026-12-09 10:10',
    登记编号: 'LK-NZ-20261209-02',
    负责人: '李南站长（南站）',
    生效版本: 'v1',
    附注: '南站调压柜原始附注',
  }
}

beforeEach(() => {
  MODULES.forEach((m) => resetRows(m.key))
  resetHandoverData()
  saveRows('leak', [northRow(), southRow()])
})

describe('站点参数归一', () => {
  it('识别中文、拼音、英文和编码写法', () => {
    expect(normalizeStationQuery('北站')?.label).toBe('北站')
    expect(normalizeStationQuery('bei')?.label).toBe('北站')
    expect(normalizeStationQuery('NORTH')?.label).toBe('北站')
    expect(normalizeStationQuery('BZ')?.code).toBe('BZ')
    expect(normalizeStationQuery('南站')?.label).toBe('南站')
    expect(normalizeStationQuery('nan')?.label).toBe('南站')
    expect(normalizeStationQuery('') ).toBeNull()
  })

  it('从合成记录推断所属站点且不依赖卡片展示', () => {
    expect(inferStation(northRow()).label).toBe('北站')
    expect(inferStation(southRow()).label).toBe('南站')
  })
})

describe('复核摘录投影', () => {
  it('只保留公开五要素加复核编号，不含负责人与附注', () => {
    const excerpt = publishLeakExcerpt(northRow())
    expect(excerpt.reviewNo).toMatch(/^FH-BZ-\d{8}-\d{3}$/)
    expect(excerpt.originalNo).toBe('LK-BZ-20261209-01')
    expect(excerpt.method).toBe('激光甲烷遥测')
    expect(excerpt.reading).toBe('0.82 %LEL')
    expect(excerpt.observedAt).toBe('2026-12-09 09:30')
    expect(excerpt.confirmStatus).toBe('已确认')
    const serialized = JSON.stringify(excerpt)
    expect(serialized).not.toContain('王建国')
    expect(serialized).not.toContain('原始备注')
    expect(serialized).not.toContain('南站')
  })

  it('同一原件重复交付保持同一复核编号；内容变化生成新版本', () => {
    const first = publishLeakExcerpt(northRow())
    const again = publishLeakExcerpt(northRow())
    expect(again.reviewNo).toBe(first.reviewNo)

    const corrected = northRow({ 浓度读数: '0.91 %LEL' })
    const next = publishLeakExcerpt(corrected)
    expect(next.reviewNo).not.toBe(first.reviewNo)
    expect(next.reading).toBe('0.91 %LEL')
    expect(first.reading).toBe('0.82 %LEL')
  })
})

describe('撤回冲突与历史摘录', () => {
  it('原检测撤回后评估为失效，结论带原编号', () => {
    const excerpt = publishLeakExcerpt(northRow())
    const withdrawn = northRow({ status: '已撤回', abnormal: true })
    const evaluation = evaluateExcerpt(excerpt, [withdrawn, southRow()])
    expect(evaluation.state).toBe('withdrawn')
    if (evaluation.state === 'withdrawn') {
      expect(evaluation.conclusion).toContain('LK-BZ-20261209-01')
      expect(evaluation.conclusion).toContain('已撤回')
    }
  })

  it('隐患引用复核编号：真实提交前是草稿，提交后才待确认；撤回后提交被冲突拦截', () => {
    const excerpt = publishLeakExcerpt(northRow())

    const created = createEntry('finding', {
      隐患类型: '泄漏复核-北站',
      发现时刻: '2026-12-09 11:00',
      所在桩号: '北站 K12+300',
      登记编号: excerpt.reviewNo,
      负责人: '接班班组',
      生效版本: 'v1',
      附注: '引用交班卡复核',
    }, { excerpt })
    expect(created.ok).toBe(true)
    const findingId = Number(listEntries('finding').items.at(-1)?.id)
    const draft = listEntries('finding').items.find((r) => Number(r.id) === findingId)
    expect(draft?.status).toBe('草稿')
    expect(draft?.reviewRef).toBe(excerpt.reviewNo)
    expect(draft?.reviewSnapshot?.reading).toBe('0.82 %LEL')

    // 正常提交 → 待确认
    const submitted = runAction('finding', findingId, '提交确认')
    expect(submitted.ok).toBe(true)
    expect(listEntries('finding').items.find((r) => Number(r.id) === findingId)?.status).toBe('待确认')
    expect(findReviewRecordByFinding(findingId)?.findingStatus).toBe('待确认')

    // 另一个窗口把北站原检测真实撤回（重新造一条草稿隐患模拟第二轮登记）
    saveRows('leak', [northRow({ status: '已撤回', abnormal: true }), southRow()])
    const second = createEntry('finding', {
      隐患类型: '泄漏复核-北站-第二次',
      发现时刻: '2026-12-09 12:00',
      所在桩号: '北站 K12+300',
      登记编号: excerpt.reviewNo,
      负责人: '接班班组',
      生效版本: 'v1',
      附注: '',
    }, { excerpt })
    expect(second.ok).toBe(true)
    const secondId = Number(listEntries('finding').items.at(-1)?.id)
    const blocked = runAction('finding', secondId, '提交确认')
    expect(blocked.ok).toBe(false)
    expect(blocked.message).toContain('LK-BZ-20261209-01')
    expect(blocked.message).toContain('已撤回')
    expect(listEntries('finding').items.find((r) => Number(r.id) === secondId)?.status).toBe('草稿')
    expect(reviewConflictMessage(excerpt.reviewNo)).toContain('复核冲突')
  })

  it('先前登记保存的摘录快照不被后来记录冒充', () => {
    const firstExcerpt = publishLeakExcerpt(northRow())
    recordReviewUse({
      reviewNo: firstExcerpt.reviewNo,
      findingId: 9001,
      findingNo: 'FIND-REVIEW-1',
      excerpt: firstExcerpt,
      registeredAt: '2026-12-09T11:00:00.000Z',
    })

    // 原检测读数被修正并重新交付了新摘录，随后原检测撤回
    const corrected = northRow({ 浓度读数: '9.99 %LEL', status: '已撤回', abnormal: true })
    publishLeakExcerpt(corrected)
    saveRows('leak', [corrected, southRow()])

    const record = findReviewRecordByFinding(9001)
    expect(record?.excerpt.reading).toBe('0.82 %LEL')
    expect(record?.excerpt.method).toBe('激光甲烷遥测')

    const resolved = resolveReviewCode(firstExcerpt.reviewNo)
    expect(resolved?.excerpt.reading).toBe('0.82 %LEL')
    expect(resolved?.evaluation.state).toBe('withdrawn')

    // 纯函数解析同样能从历史复核记录里找回当时摘录
    const viaHistory = resolveReviewReference(
      firstExcerpt.reviewNo,
      [],
      [record!],
      [corrected, southRow()],
    )
    expect(viaHistory?.excerpt.reading).toBe('0.82 %LEL')
  })

  it('查无引用编号时给出明确失败而不是放行', () => {
    expect(reviewConflictMessage('FH-BZ-NOT-EXIST')).toContain('未找到复核编号')
  })
})
