from playwright.sync_api import sync_playwright
from urllib.parse import urlparse

def measure(url, out):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
        ctx = b.new_context()
        pg = ctx.new_page()
        js = []
        def on_resp(r):
            u = r.url
            if urlparse(u).netloc != urlparse(url).netloc: return
            ct = (r.headers.get("content-type") or "")
            rt = r.request.resource_type
            if rt == "script" or "javascript" in ct:
                try: body = r.body()
                except Exception as e: body = b""
                js.append((u, len(body), ct, rt))
        pg.on("response", on_resp)
        pg.goto(url, wait_until="networkidle")
        pg.wait_for_timeout(500)
        total = sum(n for _, n, _, _ in js)
        print(f"--- {url} total JS decoded={total}")
        for u, n, ct, rt in sorted(js, key=lambda x:-x[1]):
            print(f"  {n:7d} {rt:8s} {ct[:30]:30s} {u}")
        b.close()

measure("http://127.0.0.1:5173/desk.html", None)
