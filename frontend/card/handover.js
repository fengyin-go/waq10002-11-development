/* 泄漏检测只读交班卡（有限复核摘录）。
 * 零依赖、只读：只读取交付摘录存储与台账当前状态做失效核对，不写入 localStorage，
 * 不加载任何框架。整个文件保持在 8192 字节预算内。 */
(function () {
  'use strict';
  var ENTRIES_KEY = 'pipeline-patrol:entries';
  var EXCERPTS_KEY = 'pipeline-patrol:leak-handover';
  var REVIEWS_KEY = 'pipeline-patrol:review-records';
  var DEFAULT_STATION = '北站';

  function query() {
    var p = new URLSearchParams(location.search);
    return {
      review: p.get('review') || p.get('reviewNo') || p.get('ref') || p.get('code') || p.get('card') || '',
      station: p.get('station') || p.get('site') || p.get('stationName') || p.get('stationCode') || p.get('stop') || '',
      sourceId: p.get('sourceId') || p.get('id') || ''
    };
  }

  function stationOf(raw) {
    if (!raw) return '';
    var s = String(raw).toLowerCase();
    if (/南|south|nan|nz/.test(s)) return '南站';
    if (/北|north|bei|bz/.test(s)) return '北站';
    return '';
  }

  function lsRaw(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function parse(raw, fb) {
    try { return raw ? JSON.parse(raw) : fb; } catch (e) { return fb; }
  }

  function pick(o, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = o[keys[i]];
      if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    }
    return '';
  }

  // 兼容本应用摘录格式与外部预置的同类摘录（中文字段/英文别名）。
  function normalize(o) {
    if (!o || typeof o !== 'object') return null;
    if (o.published === false || o.delivered === false || o.isPublished === false || o['已发布'] === false) return null;
    var reviewId = pick(o, ['reviewNo', 'reviewCode', 'refNo', 'reviewRef', '复核编号', '复核号']);
    var deliveredMarker = o.kind === 'leak-excerpt' ||
      pick(o, ['deliveredAt', 'publishedAt', 'delivered_time', 'deliveryAt', '交付时刻', '已交付']);
    // 必须是“已交付的复核摘录”（带复核编号或交付标记）；完整台账行不算已发布摘录。
    if (!reviewId && !deliveredMarker) return null;
    var reviewNo = reviewId;
    var originalNo = pick(o, ['originalNo', 'detectionNo', 'sourceNo', '检测编号', '登记编号', '原编号']);
    var method = pick(o, ['method', 'testMethod', '检测方式']);
    var reading = pick(o, ['reading', 'readingValue', 'concentration', '浓度读数', '读数']);
    var observedAt = pick(o, ['observedAt', 'measuredAt', 'time', '检测时刻', '时刻']);
    if (!reviewNo && !originalNo) return null;
    if (!method && !reading && !observedAt) return null;
    var stationLabel = pick(o, ['stationLabel', 'station', 'site', 'stationName', '站点', '车站', '站名', '所属站']);
    if (!stationLabel) stationLabel = stationOf(originalNo + ' ' + reviewNo) || stationOf(pick(o, ['stationText', 'stationName']));
    return {
      reviewNo: reviewNo || originalNo,
      originalNo: originalNo || reviewNo,
      method: method || '—',
      reading: reading || '—',
      observedAt: observedAt || '—',
      confirmStatus: pick(o, ['confirmStatus', 'status', 'confirmState', '确认状态']) || '—',
      deliveredAt: pick(o, ['deliveredAt', 'publishedAt', 'delivered_time', '交付时刻']),
      stationLabel: stationLabel || DEFAULT_STATION,
      sourceId: Number(o.sourceId || o.source_id || 0) || 0
    };
  }

  function walk(value, add, depth) {
    if (depth > 4 || value === null || value === undefined) return;
    if (Array.isArray(value)) { value.forEach(function (x) { walk(x, add, depth + 1); }); return; }
    if (typeof value === 'object') {
      var direct = normalize(value);
      if (direct) add(direct);
      Object.keys(value).forEach(function (k) {
        var child = value[k];
        if (child && typeof child === 'object') walk(child, add, depth + 1);
      });
    }
  }

  function collect() {
    var out = [], seen = {};
    function add(e) {
      if (!e) return;
      var key = e.reviewNo + '|' + e.originalNo;
      if (seen[key]) return;
      seen[key] = 1;
      out.push(e);
    }
    var ex = parse(lsRaw(EXCERPTS_KEY), null);
    if (Array.isArray(ex)) ex.forEach(function (o) { add(normalize(o)); });
    else if (ex && Array.isArray(ex.excerpts)) ex.excerpts.forEach(function (o) { add(normalize(o)); });
    var rr = parse(lsRaw(REVIEWS_KEY), null);
    if (Array.isArray(rr)) rr.forEach(function (r) { add(normalize(r.excerpt || r)); });
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key === ENTRIES_KEY || key === EXCERPTS_KEY || key === REVIEWS_KEY) continue;
        walk(parse(lsRaw(key), null), add, 0);
      }
    } catch (e) { /* 存储不可用时只展示已读到的内容 */ }
    return out;
  }

  function leakRows() {
    var all = parse(lsRaw(ENTRIES_KEY), null);
    return all && Array.isArray(all.leak) ? all.leak : null;
  }

  function liveRow(e, rows) {
    rows = rows || leakRows();
    if (!rows) return null;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if ((e.sourceId && Number(r.id) === e.sourceId) ||
          (e.originalNo && String(r['登记编号'] || '') === e.originalNo)) return r;
    }
    return null;
  }

  function select(exs, p) {
    if (p.review) {
      var code = p.review.toLowerCase();
      for (var i = 0; i < exs.length; i++) {
        if (exs[i].reviewNo.toLowerCase() === code || exs[i].originalNo.toLowerCase() === code) return exs[i];
      }
    }
    var want = stationOf(p.station) || DEFAULT_STATION;
    var matches = exs.filter(function (e) { return stationOf(e.stationLabel) === want || e.stationLabel === want; });
    if (p.sourceId) {
      exs.forEach(function (e) { if (String(e.sourceId) === String(p.sourceId)) matches.push(e); });
    }
    if (!matches.length) return null;
    matches.sort(function (a, b) { return String(b.deliveredAt || '').localeCompare(String(a.deliveredAt || '')); });
    return matches[0];
  }

  function evaluate(e) {
    var no = e.originalNo || e.reviewNo;
    var rows = leakRows();
    // 台账数据不在本浏览器中（例如只预置了交付摘录）：按交付快照展示，不臆造冲突。
    if (!rows) return { level: 'snapshot', status: e.confirmStatus || '' };
    var r = liveRow(e, rows);
    if (!r) {
      return { level: 'missing', status: '', conclusion: e.stationLabel + '检测「' + no + '」的原记录在泄漏检测台账中已查无此单，该摘录不能作为当前复核依据；请回到工作台核对原编号。' };
    }
    if (String(r.status) === '已撤回') {
      return { level: 'withdrawn', status: String(r.status), conclusion: e.stationLabel + '检测「' + no + '」已在泄漏检测工作台被真实撤回（当前状态：已撤回）。先前交付的摘录只代表交付时内容，已不能作为当前复核依据；请以工作台当前记录或重新交付的摘录为准。' };
    }
    return { level: 'current', status: String(r.status || e.confirmStatus || '') };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function setText(id, value) { var el = document.getElementById(id); if (el) el.textContent = value == null || value === '' ? '—' : value; }

  var card = document.getElementById('card');
  var empty = document.getElementById('empty');
  var conflict = document.getElementById('conflict');
  var copyBtn = document.getElementById('copyReview');
  var recheckBtn = document.getElementById('recheck');
  var registerLink = document.getElementById('registerLink');

  function render() {
    var p = query();
    var e = select(collect(), p);
    var stationTag = document.getElementById('stationTag');
    if (!e) {
      card.hidden = true;
      conflict.hidden = true;
      empty.hidden = false;
      stationTag.textContent = stationOf(p.station) || DEFAULT_STATION;
      return;
    }
    empty.hidden = true;
    card.hidden = false;
    var ev = evaluate(e);
    stationTag.textContent = e.stationLabel || stationOf(p.station) || DEFAULT_STATION;
    setText('fReviewNo', e.reviewNo);
    setText('fOriginalNo', e.originalNo);
    setText('fMethod', e.method);
    setText('fReading', e.reading);
    setText('fTime', e.observedAt);
    setText('fStatus', ev.status || e.confirmStatus);
    setText('fDeliveredAt', e.deliveredAt ? e.deliveredAt.replace('T', ' ').slice(0, 19) : '—');
    var statusEl = document.getElementById('fStatus');
    statusEl.dataset.state = ev.level;
    card.setAttribute('data-testid', 'handover-card');
    card.setAttribute('data-station', e.stationLabel);
    card.setAttribute('data-review-no', e.reviewNo);
    card.setAttribute('data-original-no', e.originalNo);
    card.setAttribute('data-state', ev.level);
    registerLink.href = '/finding?review=' + encodeURIComponent(e.reviewNo);
    if (ev.level === 'current' || ev.level === 'snapshot') {
      conflict.hidden = true;
    } else {
      conflict.hidden = false;
      document.getElementById('conflictText').textContent = ev.conclusion;
      document.getElementById('conflictOriginalNo').textContent = e.originalNo;
      document.getElementById('conflictStatus').textContent = ev.status || '已不存在';
    }
  }

  copyBtn.addEventListener('click', function () {
    var code = card.getAttribute('data-review-no') || '';
    function done() { copyBtn.textContent = '已复制'; setTimeout(function () { copyBtn.textContent = '复制复核编号'; }, 1500); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(done, function () { fallbackCopy(code, done); });
    } else { fallbackCopy(code, done); }
  });
  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    done();
  }
  recheckBtn.addEventListener('click', render);
  window.addEventListener('storage', function (ev) {
    if (!ev.key || ev.key === ENTRIES_KEY || ev.key === EXCERPTS_KEY || ev.key === REVIEWS_KEY) render();
  });
  window.addEventListener('focus', render);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });
  render();
})();
