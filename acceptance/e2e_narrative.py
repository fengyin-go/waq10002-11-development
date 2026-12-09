#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""端到端验收脚本：泄漏检测只读交班卡完整叙事。
用 /opt/s11-browser/bin/python -I e2e_narrative.py 运行（系统 Chromium）。
"""
import json
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse

BASE = "http://127.0.0.1:4173"
CHROMIUM = "/usr/bin/chromium"
RESULT = {"checks": [], "js_measure": {}}

failures = []


def check(name, cond, detail=""):
    ok = bool(cond)
    RESULT["checks"].append({"name": name, "ok": ok, "detail": str(detail)[:500]})
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        failures.append(name)


NORTH = {
    "id": 101, "status": "已确认", "pending": False, "abnormal": False,
    "检测方式": "激光甲烷遥测",
    "浓度读数": "0.82 %LEL",
    "检测时刻": "2026-12-09 09:30",
    "登记编号": "LK-BZ-20261209-01",
    "负责人": "王建国（北站值班站长，手机13800001111）",
    "生效版本": "v1.2",
    "附注": "北站东侧K12+300阀组附近检出甲烷异常，复核注意风向；原始内部备注：勿外传。",
}
SOUTH = {
    "id": 202, "status": "已确认", "pending": False, "abnormal": False,
    "检测方式": "火焰离子化检测",
    "浓度读数": "1.46 %LEL",
    "检测时刻": "2026-12-09 10:12",
    "登记编号": "LK-NZ-20261209-02",
    "负责人": "李南（南站负责人）",
    "生效版本": "v1.1",
    "附注": "南站调压柜出口读数偏高；南站原始附注：需复查。",
}
ENTRIES_SEED = {"leak": [NORTH, SOUTH]}

SEED_JS = "localStorage.setItem('pipeline-patrol:entries', %s);" % json.dumps(
    json.dumps(ENTRIES_SEED, ensure_ascii=False), ensure_ascii=False)


def tid(selector_id):
    return f'[data-testid="{selector_id}"]'


def measure_js(pw, url, seed_storage=None, label=""):
    """全新浏览器冷加载，汇总同源 script 响应的解码体积。"""
    resources = []
    browser = pw.chromium.launch(executable_path=CHROMIUM,
                                 args=["--no-sandbox", "--disable-dev-shm-usage"])
    ctx = browser.new_context()
    if seed_storage:
        scripts = []
        for key, value in seed_storage.items():
            scripts.append("localStorage.setItem(%s, %s);" % (
                json.dumps(key), json.dumps(json.dumps(value, ensure_ascii=False))))
        ctx.add_init_script("\n".join(scripts))
    page = ctx.new_page()

    def on_response(resp):
        u = resp.url
        if urlparse(u).netloc != urlparse(url).netloc:
            return
        if resp.request.resource_type == "script" or "javascript" in (resp.headers.get("content-type") or ""):
            try:
                body = resp.body()
            except Exception:
                body = b""
            resources.append((u, len(body)))

    page.on("response", on_response)
    page.goto(url, wait_until="networkidle")
    page.wait_for_timeout(400)
    browser.close()
    total = sum(n for _, n in resources)
    RESULT["js_measure"][label or url] = {"total": total, "resources": resources}
    print(f"[JS-SIZE] {label or url}: total decoded same-origin JS = {total} bytes")
    for u, n in sorted(resources, key=lambda x: -x[1]):
        print(f"    {n:6d}  {u}")
    return total, resources


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROMIUM,
                                    args=["--no-sandbox", "--disable-dev-shm-usage"])
        ctx = browser.new_context(permissions=["clipboard-read", "clipboard-write"])

        # ---------- 播种两笔合成记录 ----------
        seed_page = ctx.new_page()
        seed_page.goto(f"{BASE}/handover.html", wait_until="networkidle")
        seed_page.evaluate(SEED_JS)
        entries_seed_raw = seed_page.evaluate("localStorage.getItem('pipeline-patrol:entries')")
        seed_page.close()

        # ---------- 阶段1：带北站参数的泄漏工作台仍是完整原台账 ----------
        leak_page = ctx.new_page()
        leak_page.goto(f"{BASE}/leak?station=%E5%8C%97%E7%AB%99", wait_until="networkidle")
        leak_page.wait_for_selector(tid("row-101"))
        leak_page.wait_for_selector(tid("row-202"))
        leak_text = leak_page.inner_text("body")
        confirm_buttons = leak_page.locator('[data-testid^="action-"][data-testid$="-确认记录"]')
        check("工作台带北站参数仍展示北站附注", "北站东侧K12+300阀组附近" in leak_text, leak_text[:200])
        check("工作台仍展示南站附注", "南站调压柜出口读数偏高" in leak_text)
        check("两个确认记录按钮仍在", confirm_buttons.count() == 2, f"count={confirm_buttons.count()}")
        check("工作台仍显示负责人个人信息（原件台账保持完整）", "王建国" in leak_text and "李南" in leak_text)
        check("北站/南站两行都在（浏览参数不过滤原台账）",
              leak_page.locator(tid("row-101")).count() == 1 and leak_page.locator(tid("row-202")).count() == 1)

        # ---------- 阶段2：交付北站复核摘录 ----------
        leak_page.click(tid("deliver-handover-101"))
        leak_page.wait_for_selector(tid("delivery-flash"), timeout=5000)
        review_no = leak_page.locator(tid("delivery-review-no")).inner_text().strip()
        check("交付后生成复核编号", review_no.startswith("FH-BZ-"), review_no)
        excerpts_raw = leak_page.evaluate("localStorage.getItem('pipeline-patrol:leak-handover')")
        excerpts = json.loads(excerpts_raw)
        check("摘录存储恰好一条北站摘录", len(excerpts) == 1 and excerpts[0]["stationLabel"] == "北站",
              excerpts_raw[:300])
        check("摘录白名单字段正确",
              excerpts[0]["originalNo"] == "LK-BZ-20261209-01"
              and excerpts[0]["method"] == "激光甲烷遥测"
              and excerpts[0]["reading"] == "0.82 %LEL"
              and excerpts[0]["observedAt"] == "2026-12-09 09:30"
              and excerpts[0]["confirmStatus"] == "已确认")
        check("摘录不含负责人/附注",
              "王建国" not in excerpts_raw and "勿外传" not in excerpts_raw and "13800001111" not in excerpts_raw)
        entries_after_deliver = leak_page.evaluate("localStorage.getItem('pipeline-patrol:entries')")
        check("交付动作不改动完整台账 entries", entries_after_deliver == entries_seed_raw)

        # ---------- 阶段3：北站只读卡内容与隔离 ----------
        card_page = ctx.new_page()
        card_url = f"{BASE}/handover.html?station=%E5%8C%97%E7%AB%99"
        card_page.goto(card_url, wait_until="networkidle")
        card_page.wait_for_selector(tid("handover-card") + ":not([hidden])", timeout=5000)
        card_before_open = card_page.evaluate("localStorage.getItem('pipeline-patrol:entries')")
        card_text = card_page.inner_text("body")
        check("卡片显示复核编号", card_page.locator(tid("card-review-no")).inner_text().strip() == review_no, review_no)
        check("卡片显示检测编号", card_page.locator(tid("card-detection-no")).inner_text().strip() == "LK-BZ-20261209-01")
        check("卡片显示方式", card_page.locator(tid("card-method")).inner_text().strip() == "激光甲烷遥测")
        check("卡片显示读数", card_page.locator(tid("card-reading")).inner_text().strip() == "0.82 %LEL")
        check("卡片显示时刻", card_page.locator(tid("card-time")).inner_text().strip() == "2026-12-09 09:30")
        check("卡片显示确认状态=已确认", card_page.locator(tid("card-status")).inner_text().strip() == "已确认")
        for forbidden in ["王建国", "13800001111", "勿外传", "原始内部备注", "附注", "负责人",
                          "南站", "李南", "LK-NZ", "调压柜", "火焰离子化"]:
            check(f"卡片不含禁用内容：{forbidden}", forbidden not in card_text, card_text[:400])
        check("卡片没有确认/撤回类按钮",
              card_page.locator("button:has-text('确认记录')").count() == 0
              and card_page.locator("button:has-text('撤回')").count() == 0
              and card_page.locator('[data-testid^="action-"]').count() == 0)
        check("卡片提供重新核对与登记入口",
              card_page.locator(tid("card-recheck")).count() == 1
              and card_page.locator(tid("card-register-finding")).count() == 1)
        check("登记链接携带复核编号",
              f"/finding?review={review_no}" in card_page.locator(tid("card-register-finding")).get_attribute("href"))

        # 参数别名与复核编号直开
        card_page.goto(f"{BASE}/handover.html?station=bei", wait_until="networkidle")
        card_page.wait_for_selector(tid("handover-card") + ":not([hidden])")
        check("station=bei 别名解析到北站卡",
              card_page.locator(tid("card-detection-no")).inner_text().strip() == "LK-BZ-20261209-01")
        card_page.goto(f"{BASE}/handover.html?review={review_no}", wait_until="networkidle")
        card_page.wait_for_selector(tid("handover-card") + ":not([hidden])")
        check("review 参数直开同一张卡",
              card_page.locator(tid("card-review-no")).inner_text().strip() == review_no)
        # 南站参数：没有南站交付摘录 → 空状态，绝不展示南站台账行
        card_page.goto(f"{BASE}/handover.html?station=%E5%8D%97%E7%AB%99", wait_until="networkidle")
        card_page.wait_for_selector(tid("card-empty") + ":not([hidden])")
        south_probe = card_page.inner_text("body")
        check("请求南站卡时不泄漏南站记录", "LK-NZ" not in south_probe and "调压柜" not in south_probe)
        # 打开卡片不写台账
        card_after = card_page.evaluate("localStorage.getItem('pipeline-patrol:entries')")
        check("反复打开卡片不改变完整台账数据", card_after == card_before_open == entries_seed_raw)

        # 复制按钮可用（不产生数据变更）
        card_page.goto(card_url, wait_until="networkidle")
        card_page.wait_for_selector(tid("card-copy-review"))
        card_page.click(tid("card-copy-review"))
        card_page.wait_for_timeout(300)
        check("复制复核编号有反馈", "已复制" in card_page.locator(tid("card-copy-review")).inner_text())

        # ---------- 阶段4：空缓存 JS 体积闸门（生产预览） ----------
        size_seed = {
            "pipeline-patrol:entries": ENTRIES_SEED,
            "pipeline-patrol:leak-handover": excerpts,
        }
        total_js, resources = measure_js(p, f"{BASE}/handover.html?station=%E5%8C%97%E7%AB%99",
                                         seed_storage=size_seed, label="preview-north-card")
        check("同源 JavaScript 解码体积 <= 8192 字节", total_js <= 8192, f"total={total_js}")
        card_own = [n for u, n in resources if u.endswith("/handover.js")]
        check("卡片自身 handover.js <= 8192", bool(card_own) and card_own[0] <= 8192, card_own)

        # dev 服务器下 public 静态卡同样不注入 Vite 客户端
        dev_total, dev_res = measure_js(
            p, "http://127.0.0.1:5173/handover.html?station=%E5%8C%97%E7%AB%99",
            seed_storage=size_seed, label="dev-north-card")
        check("dev 模式卡片页 JS 体积 <= 8192（public 原始产物）", dev_total <= 8192,
              f"total={dev_total} resources={dev_res}")

        # ---------- 阶段5：接班人登记复核（撤回前的“先前登记”） ----------
        card_page.goto(card_url, wait_until="networkidle")
        card_page.wait_for_selector(tid("handover-card") + ":not([hidden])")
        with card_page.expect_navigation():
            card_page.click(tid("card-register-finding"))
        card_page.wait_for_selector(tid("open-create"))
        card_page.wait_for_selector(tid("review-entry-banner"), timeout=5000)
        banner_no = card_page.locator(tid("review-entry-no")).inner_text().strip()
        check("隐患页入口显示复核上下文横幅", banner_no == review_no, banner_no)

        card_page.click(tid("open-create"))
        card_page.wait_for_selector(tid("create-modal"))
        card_page.wait_for_selector(tid("review-context-banner"), timeout=5000)
        modal_no = card_page.locator(tid("review-context-no")).inner_text().strip()
        check("登记弹窗内显示复核编号", modal_no == review_no, modal_no)
        prefilled = card_page.locator(tid("create-登记编号")).input_value()
        check("登记表单预填复核编号到登记编号", prefilled == review_no, prefilled)
        card_page.fill(tid("create-隐患类型"), "北站泄漏复核待办（撤回前登记）")
        card_page.fill(tid("create-发现时刻"), "2026-12-09 11:00")
        card_page.fill(tid("create-所在桩号"), "北站 K12+300")
        card_page.click(tid("submit-create"))
        card_page.wait_for_selector(tid("create-modal"), state="detached", timeout=5000)
        card_page.wait_for_timeout(500)
        happy_fid = card_page.evaluate(
            "JSON.parse(localStorage.getItem('pipeline-patrol:entries')).finding.at(-1).id")
        happy_row = card_page.locator(tid(f"row-{happy_fid}"))
        check("登记后立即是草稿（不是待确认）", "草稿" in happy_row.inner_text(), happy_row.inner_text()[:120])
        check("新隐患带当时摘录快照按钮", card_page.locator(tid(f"review-snapshot-{happy_fid}")).count() == 1)

        card_page.click(tid(f"action-{happy_fid}-提交确认"))
        card_page.wait_for_timeout(600)
        happy_row2 = card_page.locator(tid(f"row-{happy_fid}"))
        check("真实提交后状态变为待确认", "待确认" in happy_row2.inner_text(), happy_row2.inner_text()[:120])

        card_page.click(tid(f"review-snapshot-{happy_fid}"))
        card_page.wait_for_selector(tid("review-snapshot-modal") + ":not([hidden])")
        snap_text = card_page.locator(tid("review-snapshot-fields")).inner_text()
        check("当时摘录弹窗保留原读数/方式/时刻",
              "0.82 %LEL" in snap_text and "激光甲烷遥测" in snap_text and "2026-12-09 09:30" in snap_text,
              snap_text[:300])
        card_page.click(tid("close-snapshot"))
        card_page.wait_for_selector(tid("review-snapshot-modal"), state="detached")
        review_records = json.loads(card_page.evaluate("localStorage.getItem('pipeline-patrol:review-records')") or "[]")
        happy_record = next((r for r in review_records if r["findingId"] == happy_fid), None)
        check("复核登记历史冻结了当时摘录且状态待确认",
              happy_record is not None and happy_record["excerpt"]["reading"] == "0.82 %LEL"
              and happy_record["findingStatus"] == "待确认",
              json.dumps(happy_record, ensure_ascii=False)[:300] if happy_record else "missing")
        finding_rows = json.loads(card_page.evaluate("localStorage.getItem('pipeline-patrol:entries')"))["finding"]
        happy_entry = next(r for r in finding_rows if r["id"] == happy_fid)
        check("隐患行内携带快照对象", happy_entry.get("reviewSnapshot", {}).get("reading") == "0.82 %LEL")

        # ---------- 阶段6：另一窗口真实撤回；已打开的旧卡遇到冲突 ----------
        old_card = ctx.new_page()
        old_card.goto(f"{BASE}/handover.html?station=%E5%8C%97%E7%AB%99&review={review_no}",
                      wait_until="networkidle")
        old_card.wait_for_selector(tid("handover-card") + ":not([hidden])")
        check("撤回前旧卡状态正常", old_card.locator(tid("card-status")).inner_text().strip() == "已确认")

        withdraw_page = ctx.new_page()
        withdraw_page.goto(f"{BASE}/leak", wait_until="networkidle")
        withdraw_page.wait_for_selector(tid("row-101"))
        withdraw_page.click(tid("action-101-撤回记录"))
        withdraw_page.wait_for_function(
            "document.querySelector('[data-testid=\"row-101\"]').innerText.includes('已撤回')", timeout=8000)
        check("另一窗口真实撤回北站原检测", True)

        conflict_seen = False
        try:
            old_card.wait_for_selector(tid("card-conflict") + ":not([hidden])", timeout=4000)
            conflict_seen = True
        except Exception:
            old_card.click(tid("card-recheck"))
            try:
                old_card.wait_for_selector(tid("card-conflict") + ":not([hidden])", timeout=3000)
                conflict_seen = True
            except Exception:
                conflict_seen = False
        check("已打开的旧卡自动/核对后呈现冲突结论", conflict_seen)
        old_conflict_text = old_card.locator(tid("card-conflict")).inner_text()
        check("冲突结论含原编号与撤回含义",
              "LK-BZ-20261209-01" in old_conflict_text and "撤回" in old_conflict_text, old_conflict_text[:300])
        check("冲突块原编号元素正确", old_card.locator(tid("card-original-no")).inner_text().strip() == "LK-BZ-20261209-01")
        check("卡片状态芯片转为失效态", old_card.locator(tid("card-status")).get_attribute("data-state") == "withdrawn")
        # 重新打开旧卡 URL 仍给出同样结论
        old_card.reload(wait_until="networkidle")
        old_card.wait_for_selector(tid("card-conflict") + ":not([hidden])", timeout=5000)
        check("重开旧卡仍显示失效结论与原编号",
              "LK-BZ-20261209-01" in old_card.locator(tid("card-conflict")).inner_text())

        # ---------- 阶段7：从卡片转到隐患入口继续登记，提交遇到冲突 ----------
        conflict_page = ctx.new_page()
        conflict_page.goto(f"{BASE}/finding?review={review_no}", wait_until="networkidle")
        conflict_page.wait_for_selector(tid("review-entry-conflict"), timeout=5000)
        warn_text = conflict_page.locator(tid("review-entry-conflict")).inner_text()
        check("隐患入口横幅提前给出冲突结论和原编号",
              "LK-BZ-20261209-01" in warn_text and "撤回" in warn_text, warn_text[:300])

        conflict_page.click(tid("open-create"))
        conflict_page.wait_for_selector(tid("create-modal"))
        conflict_page.fill(tid("create-隐患类型"), "北站泄漏复核-撤回后第二次登记")
        conflict_page.fill(tid("create-发现时刻"), "2026-12-09 12:00")
        conflict_page.fill(tid("create-所在桩号"), "北站 K12+300")
        conflict_page.click(tid("submit-create"))
        conflict_page.wait_for_selector(tid("create-modal"), state="detached", timeout=5000)
        conflict_fid = conflict_page.evaluate(
            "JSON.parse(localStorage.getItem('pipeline-patrol:entries')).finding.at(-1).id")
        check("冲突后仍可登记草稿待复核事项", conflict_fid != happy_fid, f"happy={happy_fid} second={conflict_fid}")
        second_row_before = conflict_page.locator(tid(f"row-{conflict_fid}")).inner_text()
        check("第二次登记初始为草稿", "草稿" in second_row_before)

        conflict_page.click(tid(f"action-{conflict_fid}-提交确认"))
        conflict_page.wait_for_selector(tid("action-error"), timeout=5000)
        err_text = conflict_page.locator(tid("action-error")).inner_text()
        check("冲突提交被拦截并返回含原编号的结论",
              "LK-BZ-20261209-01" in err_text and "撤回" in err_text, err_text[:400])
        conflict_page.wait_for_timeout(400)
        second_row_after = conflict_page.locator(tid(f"row-{conflict_fid}")).inner_text()
        check("被拦截后状态仍是草稿（未变成待确认）", "草稿" in second_row_after and "待确认" not in second_row_after.split("可执行动作")[0],
              second_row_after[:160])

        # 先前登记的那条复核仍是待确认且快照原样
        happy_row_now = conflict_page.locator(tid(f"row-{happy_fid}")).inner_text()
        check("撤回事件不影响先前已提交复核的待确认状态", "待确认" in happy_row_now)

        # ---------- 阶段8：后来的新记录不能冒充当时摘录 ----------
        later_page = ctx.new_page()
        later_page.goto(f"{BASE}/leak", wait_until="networkidle")
        later_page.wait_for_selector(tid("row-202"))
        later_page.click(tid("open-create"))
        later_page.wait_for_selector(tid("create-modal"))
        later_page.fill(tid("create-检测方式"), "红外成像复检")
        later_page.fill(tid("create-浓度读数"), "5.55 %LEL")
        later_page.fill(tid("create-检测时刻"), "2026-12-09 15:00")
        later_page.fill(tid("create-登记编号"), "LK-BZ-20261209-09")
        later_page.click(tid("submit-create"))
        later_page.wait_for_selector(tid("create-modal"), state="detached", timeout=5000)
        later_page.wait_for_timeout(500)
        new_leak_id = later_page.evaluate(
            "JSON.parse(localStorage.getItem('pipeline-patrol:entries')).leak.at(-1).id")
        later_page.click(tid(f"action-{new_leak_id}-确认记录"))
        later_page.wait_for_function(
            f"document.querySelector('[data-testid=\"row-{new_leak_id}\"]').innerText.includes('已确认')",
            timeout=8000)
        later_page.click(tid(f"deliver-handover-{new_leak_id}"))
        later_page.wait_for_selector(tid("delivery-flash"), timeout=5000)
        review_no_2 = later_page.locator(tid("delivery-review-no")).inner_text().strip()
        check("后来的北站检测交付了新复核编号", review_no_2 != review_no and review_no_2.startswith("FH-BZ-"), review_no_2)

        # 旧复核快照仍是 0.82
        conflict_page.reload(wait_until="networkidle")
        conflict_page.wait_for_selector(tid(f"review-snapshot-{happy_fid}"), timeout=8000)
        conflict_page.click(tid(f"review-snapshot-{happy_fid}"))
        conflict_page.wait_for_selector(tid("review-snapshot-modal") + ":not([hidden])")
        snap2 = conflict_page.locator(tid("review-snapshot-fields")).inner_text()
        check("后来记录出现后，先前摘录仍为当时读数 0.82",
              "0.82 %LEL" in snap2 and "5.55" not in snap2, snap2[:300])
        conflict_page.click(tid("close-snapshot"))

        # 任意页面都能读同一 localStorage
        records_final = json.loads(conflict_page.evaluate(
            "localStorage.getItem('pipeline-patrol:review-records')") or "[]")
        old_record = next(r for r in records_final if r["findingId"] == happy_fid)
        check("历史复核存储中的摘录不被后来记录覆盖",
              old_record["excerpt"]["reading"] == "0.82 %LEL"
              and old_record["excerpt"]["originalNo"] == "LK-BZ-20261209-01")

        # 新卡展示新读数；旧编号卡仍指向旧摘录
        new_card = ctx.new_page()
        new_card.goto(f"{BASE}/handover.html?review={review_no_2}", wait_until="networkidle")
        new_card.wait_for_selector(tid("handover-card") + ":not([hidden])")
        check("新复核卡展示后来读数 5.55",
              new_card.locator(tid("card-reading")).inner_text().strip() == "5.55 %LEL")
        old_card.goto(f"{BASE}/handover.html?review={review_no}", wait_until="networkidle")
        old_card.wait_for_selector(tid("handover-card") + ":not([hidden])")
        check("旧复核编号卡仍展示当时读数 0.82（且带失效结论）",
              old_card.locator(tid("card-reading")).inner_text().strip() == "0.82 %LEL"
              and old_card.locator(tid("card-conflict")).is_visible())

        browser.close()

    out = Path("/workspace/acceptance/e2e-result.json")
    out.write_text(json.dumps(RESULT, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n==== {len(RESULT['checks']) - len(failures)}/{len(RESULT['checks'])} checks passed ====")
    if failures:
        print("FAILED:", failures)
        sys.exit(1)


if __name__ == "__main__":
    main()
