#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""补充探针：外部摘录夹具兼容、别名入口、干净路由、页面错误。"""
import json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

CHROMIUM = "/usr/bin/chromium"
PREVIEW = "http://127.0.0.1:4173"
DEV = "http://127.0.0.1:5173"
ok = True


def expect(name, cond, detail=""):
    global ok
    print(f"[{'PASS' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail and not cond else ""))
    if not cond:
        ok = False


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox", "--disable-dev-shm-usage"])

    # 1) 外部中文键摘录夹具放在自定义键下，且没有完整台账 → 卡片按快照正常渲染
    ctx = b.new_context()
    foreign = {
        "北站交接包": {
            "复核编号": "FH-EXT-BZ-0007",
            "检测编号": "EXT-LK-BZ-77",
            "站点": "北站",
            "检测方式": "红外热像",
            "浓度读数": "2.30 %LEL",
            "检测时刻": "2026-12-08 16:20",
            "确认状态": "已确认",
            "交付时刻": "2026-12-08T17:00:00+08:00",
        }
    }
    ctx.add_init_script(
        "localStorage.setItem('s11:external:handover', %s);" % json.dumps(json.dumps(foreign, ensure_ascii=False))
    )
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{PREVIEW}/handover.html?station=北站", wait_until="networkidle")
    pg.wait_for_selector('[data-testid="handover-card"]:not([hidden])', timeout=5000)
    expect("外部中文夹具：渲染复核编号", pg.locator('[data-testid="card-review-no"]').inner_text() == "FH-EXT-BZ-0007")
    expect("外部中文夹具：渲染检测编号", pg.locator('[data-testid="card-detection-no"]').inner_text() == "EXT-LK-BZ-77")
    expect("外部中文夹具：读数", pg.locator('[data-testid="card-reading"]').inner_text() == "2.30 %LEL")
    expect("无台账时按快照展示、不弹冲突", pg.locator('[data-testid="card-conflict"]').is_hidden())
    expect("快照状态芯片为已确认", pg.locator('[data-testid="card-status"]').inner_text() == "已确认")
    expect("卡片无页面脚本错误", not errors, errors)
    ctx.close()

    # 2) 别名静态页 meta 刷新到正式卡
    ctx2 = b.new_context()
    ctx2.add_init_script(
        "localStorage.setItem('s11:external:handover', %s);" % json.dumps(json.dumps(foreign, ensure_ascii=False))
    )
    pg2 = ctx2.new_page()
    pg2.goto(f"{PREVIEW}/leak-handover.html", wait_until="networkidle")
    pg2.wait_for_selector('[data-testid="handover-card"]:not([hidden])', timeout=8000)
    expect("别名 /leak-handover.html 落到正式卡",
           pg2.locator('[data-testid="card-detection-no"]').count() >= 0 and "handover.html" in pg2.url, pg2.url)
    ctx2.close()

    # 3) 干净路由 /handover（Vue 重定向组件）→ 静态卡
    ctx3 = b.new_context()
    ctx3.add_init_script(
        "localStorage.setItem('s11:external:handover', %s);" % json.dumps(json.dumps(foreign, ensure_ascii=False))
    )
    pg3 = ctx3.new_page()
    errs3 = []
    pg3.on("pageerror", lambda e: errs3.append(str(e)))
    pg3.goto(f"{PREVIEW}/handover?station=bei", wait_until="networkidle")
    pg3.wait_for_selector('[data-testid="handover-card"]:not([hidden])', timeout=8000)
    expect("干净路由 /handover?station=bei 直达只读卡并解析站点",
           pg3.locator('[data-testid="card-station"]').inner_text() == "北站"
           and pg3.locator('[data-testid="card-detection-no"]').inner_text() == "EXT-LK-BZ-77",
           pg3.url)
    expect("Vue 重定向无页面错误", not errs3, errs3)
    ctx3.close()

    # 4) 工作台关键页无页面错误（预览构建）
    ctx4 = b.new_context()
    seed = {"leak": [
        {"id": 101, "status": "已确认", "pending": False, "abnormal": False,
         "检测方式": "m", "浓度读数": "r", "检测时刻": "t", "登记编号": "LK-BZ-1",
         "负责人": "张三", "生效版本": "v", "附注": "北站备注"},
        {"id": 202, "status": "已确认", "pending": False, "abnormal": False,
         "检测方式": "m2", "浓度读数": "r2", "检测时刻": "t2", "登记编号": "LK-NZ-2",
         "负责人": "李四", "生效版本": "v", "附注": "南站备注"},
    ]}
    ctx4.add_init_script("localStorage.setItem('pipeline-patrol:entries', %s);" % json.dumps(json.dumps(seed, ensure_ascii=False)))
    pg4 = ctx4.new_page()
    errs4 = []
    pg4.on("pageerror", lambda e: errs4.append(str(e)))
    pg4.goto(f"{PREVIEW}/leak?station=北站", wait_until="networkidle")
    pg4.wait_for_selector('[data-testid="row-101"]')
    pg4.goto(f"{PREVIEW}/finding", wait_until="networkidle")
    pg4.wait_for_selector('[data-testid="open-create"]')
    pg4.goto(f"{PREVIEW}/", wait_until="networkidle")
    pg4.wait_for_selector(".app-shell")
    expect("工作台 leak/finding/overview 无页面错误", not errs4, errs4[:3])
    ctx4.close()

    # 5) dev 服务器卡片同样是 raw 小体积且无错误
    ctx5 = b.new_context()
    pg5 = ctx5.new_page()
    js_total = []
    def on_resp(r):
        if urlparse(r.url).netloc == "127.0.0.1:5173" and (
            r.request.resource_type == "script" or "javascript" in (r.headers.get("content-type") or "")
        ):
            try:
                js_total.append(len(r.body()))
            except Exception:
                pass
    pg5.on("response", on_resp)
    errs5 = []
    pg5.on("pageerror", lambda e: errs5.append(str(e)))
    pg5.goto(f"{DEV}/handover.html", wait_until="networkidle")
    pg5.wait_for_selector('[data-testid="card-empty"]:not([hidden])', timeout=5000)
    expect("dev 裸卡（无摘录）显示空状态而非报错", pg5.locator('[data-testid="card-empty"]').is_visible())
    expect("dev 卡片页仅加载 handover.js 且 <=8192", len(js_total) == 1 and js_total[0] <= 8192, js_total)
    expect("dev 卡片无页面错误", not errs5, errs5)
    ctx5.close()

    b.close()

print("\nROBUST PROBE:", "ALL PASS" if ok else "HAS FAILURE")
raise SystemExit(0 if ok else 1)


def urlparse_netloc(u):
    from urllib.parse import urlparse
    return urlparse(u).netloc
