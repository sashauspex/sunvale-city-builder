import functools
import http.server
import os
import socketserver
import threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server():
    handler = functools.partial(QuietHandler, directory=ROOT)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{port}"


def main():
    httpd, url = start_server()
    errors = []

    try:
        with sync_playwright() as p:
            launch_kwargs = {"headless": True}
            if os.path.exists("/usr/bin/google-chrome"):
                launch_kwargs["executable_path"] = "/usr/bin/google-chrome"
            browser = p.chromium.launch(**launch_kwargs)
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            page = context.new_page()

            page.on("console", lambda msg: errors.append(f"console.error: {msg.text}") if msg.type == "error" else None)
            page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))

            page.goto(url, wait_until="networkidle")

            # Verify initial HUD values
            pop_text = page.locator("#metric-pop").text_content().strip()
            funds_text = page.locator("#metric-funds").text_content().strip()
            assert int(pop_text.replace(",", "")) > 0, f"Expected starter pop > 0, got {pop_text}"
            assert funds_text.startswith("$"), f"Expected funds string, got {funds_text}"

            # Pause simulation
            page.click("#speed-0")

            # Select Road tool & drag across canvas
            page.click('[data-tool="road"]')
            box = page.locator("#city-canvas").bounding_box()
            assert box and box["width"] > 200, "Canvas bounding box missing"

            start_x = box["x"] + box["width"] * 0.35
            start_y = box["y"] + box["height"] * 0.35
            page.mouse.move(start_x, start_y)
            page.mouse.down()
            page.mouse.move(start_x + 120, start_y, steps=6)
            page.mouse.up()

            funds_after_road = page.locator("#metric-funds").text_content().strip()
            assert funds_after_road != funds_text, "Road placement should change treasury"

            # Zone residential adjacent to new road
            page.click('[data-tool="residential"]')
            page.mouse.click(start_x + 44, start_y - 44)

            # Advance 3 months via +1 Mo
            page.click("#btn-step")
            page.click("#btn-step")
            page.click("#btn-step")

            cal_after = page.locator("#hud-calendar").text_content().strip()
            assert cal_after == "Апр 2026", f"Expected Apr 2026, got {cal_after}"

            # Open Budget modal and adjust tax slider
            page.click("#btn-budget")
            page.locator("#tax-slider").fill("12")
            page.locator("#tax-slider").dispatch_event("input")
            tax_val = page.locator("#tax-rate-value").text_content().strip()
            assert tax_val == "12%", f"Expected 12%, got {tax_val}"
            page.click('[data-close="modal-budget"]')

            # Goal card (Mayor's Mandate) is visible
            goal_text = page.locator("#goal-note").text_content().strip()
            assert "Цель" in goal_text, f"Expected goal card, got {goal_text}"
            services_text = page.locator("#metric-services").text_content().strip()
            assert "%" in services_text, f"Expected services metric, got {services_text}"

            # Toggle Traffic + Services + Land Value overlays & Help modal
            page.click('[data-overlay="traffic"]')
            page.click('[data-overlay="services"]')
            page.click('[data-overlay="landValue"]')
            page.click("#btn-help")
            page.click("#btn-help-start")

            # Save to localStorage and verify across reload
            page.click("#btn-save-modal")
            page.click("#btn-save-now")
            page.click('[data-close="modal-save"]')

            page.reload(wait_until="networkidle")
            cal_reloaded = page.locator("#hud-calendar").text_content().strip()
            assert cal_reloaded == "Апр 2026", f"Expected Apr 2026 after reload, got {cal_reloaded}"

            # Inspect a tile
            page.click('[data-tool="inspect"]')
            page.mouse.click(start_x + 44, start_y)
            insp_title = page.locator("#insp-title").text_content().strip()
            assert insp_title != "Выберите клетку", f"Expected tile inspector update, got {insp_title}"

            # Advance to month 6: a city event must appear and be resolvable
            for _ in range(6):
                if page.locator("#modal-event").is_visible():
                    break
                page.click("#btn-step")
            assert page.locator("#modal-event").is_visible(), "City event modal should appear"
            page.locator(".event-choice").first.click()
            assert not page.locator("#modal-event").is_visible(), "Event modal should close after choice"

            assert len(errors) == 0, f"Browser errors occurred: {errors}"
            print("E2E Playwright test passed: HUD, goal card, services, road/zone placement, +1 month step, tax slider, overlays, inspector, save/load, and city event choice verified with 0 console/page errors.")
            browser.close()
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
