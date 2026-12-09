from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
    pg = b.new_page()
    pg.set_content("<h1>ok</h1>")
    print("title:", pg.title(), "text:", pg.inner_text("h1"))
    b.close()
print("playwright chromium OK")
