"""Bundle the offline game, blind pilot and Unity sources with the Python standard library."""

import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
OUT = ROOT / "dist"
GAME = "BrainEngine-Duel.html"
PILOT = "BrainEngine-Duel-Pilot.html"


def standalone():
    page = (WEB / "index.html").read_text(encoding="utf-8")
    css = (WEB / "style.css").read_text(encoding="utf-8")
    page = page.replace('<link rel="stylesheet" href="style.css">', f"<style>\n{css}</style>")

    def script(match):
        source = (WEB / match[1]).read_text(encoding="utf-8")
        if "</script" in source.lower():
            raise ValueError(f"Cannot inline {match[1]}")
        return f"<script>\n{source}</script>"

    page = re.sub(r'<script src="([a-z]+[.]js)"></script>', script, page)
    if ' src="' in page or ' href="' in page:
        raise ValueError("The game still has external dependencies")
    notice = "\n".join((ROOT / "Runtime" / name).read_text(encoding="utf-8")
                       for name in ("NOTICE.txt", "Apache-2.0.txt"))
    return page.replace("</body>", f'<script type="text/plain" id="licenses">\n{notice}</script>\n</body>')


def archive(name, files):
    with ZipFile(OUT / name, "w") as bundle:
        for dest, source in sorted(files.items()):
            # Use fixed timestamps and file modes for repeatable archives.
            info = ZipInfo(dest)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            bundle.writestr(info, source.read_bytes(), compress_type=ZIP_DEFLATED)


def build():
    OUT.mkdir(exist_ok=True)
    html = standalone()
    (OUT / GAME).write_bytes(html.encode())
    (OUT / PILOT).write_bytes(html.replace("<body>", "<body data-pilot>", 1).encode())
    archive("BrainEngine-Duel-Pilot.zip", {
        GAME: OUT / GAME, PILOT: OUT / PILOT,
        "docs/pilot.md": ROOT / "docs/pilot.md",
        "tools/pilot_report.py": ROOT / "tools/pilot_report.py",
    })
    unity = {"docs/unity.md": ROOT / "docs/unity.md"}
    for directory in ("Runtime", "Unity"):
        for path in (ROOT / directory).rglob("*"):
            if path.suffix in {".cs", ".asmdef", ".txt"}:
                unity["Assets/BrainEngineDuel/" + path.relative_to(ROOT).as_posix()] = path
    archive("BrainEngine-Duel-Unity.zip", unity)
    print(f"Offline game, pilot and Unity source kit written to {OUT}")


if __name__ == "__main__":
    build()
