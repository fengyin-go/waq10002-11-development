from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    ctx = b.new_context()
    ctx.add_init_script("localStorage.setItem('s11:external:handover', %s);" % __import__('json').dumps(__import__('json').dumps({"北站交接包":{"复核编号":"FH-X-1","检测编号":"X-1","站点":"北站","检测方式":"m","浓度读数":"1","检测时刻":"t","确认状态":"已确认"}}, ensure_ascii=False)))
    pg = ctx.new_page()
    msgs = []
    pg.on("console", lambda m: msgs.append(f"{m.type}: {m.text}"))
    pg.on("framenavigated", lambda f: print("NAV ->", f.url) if f == pg.main_frame else None)
    pg.goto(""http://127.0.0.1:"+(__import__("sys").argv[1] if len(__import__("sys").argv)>1 else "4173")+"/handover?station=bei"", wait_until="commit")
    for i in range(8):
        pg.wait_for_timeout(500)
        print(i, "url=", pg.url, "card=", pg.locator('[data-testid="handover-card"]').count(), "visible=", pg.locator('[data-testid="handover-card"]:visible').count(), "tag=", (pg.locator('#stationTag').inner_text() if pg.locator('#stationTag').count() else "-"))
    print("console:", msgs[:10])
    b.close()
