import json, sys
from playwright.sync_api import sync_playwright
port = sys.argv[1] if len(sys.argv) > 1 else "5173"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    ctx = b.new_context()
    ctx.add_init_script("localStorage.setItem('s11:external:handover', %s);" % json.dumps(json.dumps({"北站交接包":{"复核编号":"FH-X-1","检测编号":"X-1","站点":"北站","检测方式":"m","浓度读数":"1","检测时刻":"t","确认状态":"已确认"}}, ensure_ascii=False)))
    pg = ctx.new_page()
    pg.goto(f"http://127.0.0.1:{port}/handover?station=bei", wait_until="networkidle")
    pg.wait_for_timeout(1500)
    print("url=", pg.url)
    print("card visible=", pg.locator('[data-testid="handover-card"]:visible').count())
    print("tag=", pg.locator('#stationTag').inner_text() if pg.locator('#stationTag').count() else "-")
    print("review=", pg.locator('[data-testid="card-review-no"]').inner_text() if pg.locator('[data-testid="card-review-no"]').count() else "-")
    b.close()
