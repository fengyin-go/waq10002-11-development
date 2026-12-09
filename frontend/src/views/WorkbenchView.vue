<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <a
          v-if="meta.key === 'leak'"
          class="btn"
          data-testid="open-north-handover-card"
          :href="northCardHref"
        >
          打开北站只读交班卡
        </a>
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div v-if="deliveryFlash" class="delivery-flash" data-testid="delivery-flash">
      <span>已交付交班卡摘录：复核编号 <b data-testid="delivery-review-no">{{ deliveryFlash.reviewNo }}</b>（{{ deliveryFlash.stationLabel }}）。</span>
      <a :href="deliveryFlash.href" target="_blank" rel="noopener" data-testid="open-handover-card">打开只读交班卡</a>
      <button class="link" type="button" data-testid="dismiss-delivery-flash" @click="deliveryFlash = null">关闭提示</button>
    </div>

    <div v-if="meta.key === 'finding' && entryReviewCode && reviewContext" class="review-entry-banner" data-testid="review-entry-banner">
      正在引用北站只读交班卡的复核摘录：复核编号 <b data-testid="review-entry-no">{{ reviewContext.reviewNo }}</b>
      （{{ reviewContext.stationLabel }} · 检测编号 {{ reviewContext.originalNo }} · 交付时确认状态 {{ reviewContext.confirmStatus }}）。
      登记后为草稿，在该行执行「提交确认」真实提交后才变为「待确认」。
    </div>
    <div
      v-if="meta.key === 'finding' && entryReviewCode && reviewContextConflict"
      class="review-entry-conflict"
      data-testid="review-entry-conflict"
      role="alert"
    >
      {{ reviewContextConflict }}
    </div>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-if="meta.key === 'leak'"
              class="link handover-deliver"
              type="button"
              :data-testid="`deliver-handover-${row.id}`"
              @click="deliverCard(row)"
            >
              交付交班卡
            </button>
            <button
              v-if="meta.key === 'finding' && row.reviewRef"
              class="link review-snapshot-link"
              type="button"
              :data-testid="`review-snapshot-${row.id}`"
              @click="openSnapshot(row)"
            >
              查看当时摘录
            </button>
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <div v-if="meta.key === 'finding' && reviewContext" class="review-banner" data-testid="review-context-banner">
          <p class="review-banner-title">引用泄漏检测复核摘录</p>
          <p>复核编号：<b data-testid="review-context-no">{{ reviewContext.reviewNo }}</b>；检测编号：{{ reviewContext.originalNo }}；站点：{{ reviewContext.stationLabel }}；交付时状态：{{ reviewContext.confirmStatus }}</p>
          <p v-if="reviewContextConflict" class="review-banner-conflict" data-testid="review-conflict-warning">{{ reviewContextConflict }}</p>
          <p v-else class="review-banner-ok">登记后为草稿，点击该行「提交确认」真实提交后才变为「待确认」。</p>
        </div>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="snapshotRow" class="modal-backdrop" data-testid="review-snapshot-modal" @click.self="snapshotRow = null">
      <section class="modal snapshot-modal" role="dialog" aria-label="登记时使用的复核摘录">
        <h3>登记时使用的复核摘录（快照）</h3>
        <p class="snapshot-hint">以下内容按隐患登记当时引用的摘录冻结，不随后续原检测撤回或重新交付而改变。</p>
        <dl class="snapshot-list" data-testid="review-snapshot-fields">
          <template v-if="snapshotRow.reviewSnapshot">
            <div><dt>复核编号</dt><dd data-testid="snapshot-review-no">{{ snapshotRow.reviewSnapshot.reviewNo }}</dd></div>
            <div><dt>检测编号</dt><dd data-testid="snapshot-original-no">{{ snapshotRow.reviewSnapshot.originalNo }}</dd></div>
            <div><dt>站点</dt><dd>{{ snapshotRow.reviewSnapshot.stationLabel }}</dd></div>
            <div><dt>检测方式</dt><dd data-testid="snapshot-method">{{ snapshotRow.reviewSnapshot.method }}</dd></div>
            <div><dt>浓度读数</dt><dd data-testid="snapshot-reading">{{ snapshotRow.reviewSnapshot.reading }}</dd></div>
            <div><dt>检测时刻</dt><dd data-testid="snapshot-time">{{ snapshotRow.reviewSnapshot.observedAt }}</dd></div>
            <div><dt>确认状态</dt><dd>{{ snapshotRow.reviewSnapshot.confirmStatus }}</dd></div>
            <div><dt>登记时刻</dt><dd>{{ formatSnapshotTime(snapshotRow.reviewSnapshot.registeredAt) }}</dd></div>
          </template>
          <div v-else><dt>提示</dt><dd>该记录没有携带摘录快照。</dd></div>
        </dl>
        <div class="page-actions">
          <button class="btn primary" type="button" data-testid="close-snapshot" @click="snapshotRow = null">关闭</button>
        </div>
      </section>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text" data-testid="action-error" role="alert">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  type ReviewContext,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import { conflictMessage, type LeakExcerpt } from '@/domain/handover'
import { findReviewRecordByFinding, publishLeakExcerpt, resolveReviewCode } from '@/data/handover-store'

const props = defineProps<{ moduleKey: string }>()
const route = useRoute()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const deliveryFlash = ref<{ reviewNo: string; stationLabel: string; href: string } | null>(null)
const reviewContext = ref<LeakExcerpt | null>(null)
const reviewContextConflict = ref('')
const snapshotRow = ref<EntryRow | null>(null)

const northCardHref = `/handover.html?station=${encodeURIComponent('北站')}`
const entryReviewCode = computed(() => (meta.key === 'finding' ? routeReviewCode().trim() : ''))
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function routeReviewCode(): string {
  const raw = route.query.review
  if (Array.isArray(raw)) return String(raw[0] ?? '')
  return String(raw ?? '')
}

// 从交班卡链接进入隐患登记时，解析复核摘录并核对原检测当前状态。
function loadReviewContext() {
  reviewContext.value = null
  reviewContextConflict.value = ''
  if (meta.key !== 'finding') return
  const code = routeReviewCode().trim()
  if (!code) return
  const resolved = resolveReviewCode(code)
  if (!resolved) {
    reviewContextConflict.value = `未找到复核编号「${code}」对应的已交付摘录，请回北站只读交班卡核对。`
    return
  }
  reviewContext.value = resolved.excerpt
  reviewContextConflict.value = conflictMessage(resolved.excerpt, resolved.evaluation) ?? ''
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  // 卡片「前往隐患记录登记复核」带过来的复核编号预填到登记编号，仍可手工核对修改。
  if (meta.key === 'finding' && reviewContext.value) {
    createValues.value['登记编号'] = reviewContext.value.reviewNo
  }
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    let review: ReviewContext | undefined
    if (meta.key === 'finding') {
      const code = (routeReviewCode() || String(createValues.value['登记编号'] ?? '')).trim()
      if (code) {
        const resolved = resolveReviewCode(code)
        if (resolved) review = { excerpt: resolved.excerpt }
      }
    }
    const result = await createEntry(meta.key, createValues.value, review)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

// 泄漏检测原件的负责人执行「交付交班卡」：只生成有限摘录存储，不改动台账原件。
function deliverCard(row: EntryRow) {
  errorMessage.value = ''
  try {
    const excerpt = publishLeakExcerpt(row)
    const href = `/handover.html?station=${encodeURIComponent(excerpt.stationLabel)}&review=${encodeURIComponent(excerpt.reviewNo)}`
    deliveryFlash.value = { reviewNo: excerpt.reviewNo, stationLabel: excerpt.stationLabel, href }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '交付交班卡失败'
  }
}

function formatSnapshotTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function openSnapshot(row: EntryRow) {
  if (!row.reviewSnapshot && row.reviewRef) {
    const record = findReviewRecordByFinding(Number(row.id))
    if (record) {
      row.reviewSnapshot = {
        reviewNo: record.excerpt.reviewNo,
        originalNo: record.excerpt.originalNo,
        stationLabel: record.excerpt.stationLabel,
        method: record.excerpt.method,
        reading: record.excerpt.reading,
        observedAt: record.excerpt.observedAt,
        confirmStatus: record.excerpt.confirmStatus,
        deliveredAt: record.excerpt.deliveredAt,
        registeredAt: record.registeredAt,
      }
    }
  }
  snapshotRow.value = row
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(() => {
  loadReviewContext()
  void reload()
})
</script>

<style scoped>
.delivery-flash {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  background: #e6ede7;
  border: 1px solid #9eafa4;
  color: #163e32;
  border-radius: 10px;
  padding: 10px 14px;
  margin: 0 0 14px;
  font-size: 13px;
}
.delivery-flash a { color: #175849; font-weight: 700; }
.delivery-flash .link { margin-left: auto; }
.review-banner {
  border: 1px solid #cfdbd5;
  background: #f2f5f0;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
  font-size: 12.5px;
  line-height: 1.7;
  color: #344e40;
}
.review-banner-title { margin: 0 0 4px; font-weight: 700; }
.review-banner p { margin: 2px 0; }
.review-banner-ok { color: #175849; }
.review-banner-conflict { color: #7c2d12; font-weight: 700; }
.review-entry-banner {
  background: #e6ede7;
  border: 1px solid #9eafa4;
  color: #163e32;
  border-radius: 10px;
  padding: 10px 14px;
  margin: 0 0 10px;
  font-size: 13px;
  line-height: 1.7;
}
.review-entry-conflict {
  background: #fdf3ec;
  border: 1px solid #c2410c;
  color: #7c2d12;
  border-radius: 10px;
  padding: 10px 14px;
  margin: 0 0 10px;
  font-size: 13px;
  line-height: 1.7;
  font-weight: 600;
}
.snapshot-modal { width: min(620px, 100%); }
.snapshot-hint { font-size: 12px; color: #50665e; line-height: 1.7; }
.snapshot-list { margin: 0; }
.snapshot-list > div { display: grid; grid-template-columns: 96px 1fr; gap: 8px; border-bottom: 1px solid #e6ede7; padding: 8px 0; }
.snapshot-list dt { font-size: 12px; color: #50665e; }
.snapshot-list dd { margin: 0; font-size: 13px; font-weight: 600; word-break: break-all; }
.review-snapshot-link { color: #175849; font-weight: 700; }
.handover-deliver { color: #8a5a17; font-weight: 700; }
</style>
