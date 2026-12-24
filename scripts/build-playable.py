#!/usr/bin/env python3
"""Bundle Sunvale into single-file HTML (playable + widget) with no build deps.

Inlines styles.css and the ES modules (imports/exports stripped, dependency
order: constants -> mapgen -> audio -> sim -> renderer -> main).
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
ORDER = ["constants.js", "mapgen.js", "audio.js", "sim.js", "renderer.js", "main.js"]


def bundle_js() -> str:
    parts = []
    for name in ORDER:
        src = (ROOT / "src" / name).read_text()
        src = re.sub(r"^import[\s\S]*?;\n", "", src, flags=re.M)
        src = re.sub(r"^export\s+", "", src, flags=re.M)
        parts.append(f"// ---- src/{name} ----\n{src}")
    return "\n".join(parts)


def main() -> None:
    html = (ROOT / "index.html").read_text()
    css = (ROOT / "styles.css").read_text()
    js = bundle_js()
    html = html.replace(
        '<link rel="stylesheet" href="./styles.css" />', f"<style>\n{css}\n</style>"
    )
    html = html.replace(
        '<script type="module" src="./src/main.js"></script>',
        f"<script>\n{js}\n</script>",
    )
    assert "./styles.css" not in html and "./src/main.js" not in html
    for out in ("sunvale-playable.html", "sunvale-widget.html"):
        (ROOT / out).write_text(html)
        print(out, len(html), "bytes")


if __name__ == "__main__":
    main()
