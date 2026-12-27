from base64 import b64encode
from pathlib import Path
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
SVG = "{http://www.w3.org/2000/svg}svg"


def check_animation(name, count, duration):
    data = (ROOT / "assets" / name).read_bytes()
    if (data[:4] != b"RIFF" or data[8:12] != b"WEBP"
            or int.from_bytes(data[4:8], "little") != len(data) - 8):
        raise ValueError(f"Invalid or incomplete WebP: {name}")
    pos = 12
    times = []
    while pos < len(data):
        tag = data[pos:pos + 4]
        size = int.from_bytes(data[pos + 4:pos + 8], "little")
        if tag == b"ANMF":
            times.append(int.from_bytes(data[pos + 20:pos + 23], "little"))
        pos += 8 + size + size % 2
    if pos != len(data) or times != [duration] * count:
        raise ValueError(f"Expected {count} frames at {duration} ms in {name}")
    return data


def validate():
    earth = check_animation("earth-smooth.webp", 648, 20)
    check_animation("black-hole.webp", 280, 25)
    banner = (ROOT / "assets/orbit.svg").read_bytes()
    if b"data:image/webp;base64," + b64encode(earth) not in banner:
        raise ValueError("The banner needs to be rebuilt with the current Earth loop")
    paths = set((ROOT / "assets").rglob("*.svg"))
    for readme in ("README.md", "README.en.md"):
        text = (ROOT / readme).read_text(encoding="utf-8")
        images = re.findall(r'\b(?:src|srcset)="(\./assets/[^"\s]+)"', text)
        if not images:
            raise ValueError(f"No image references found in {readme}")
        for src in images:
            asset = ROOT / src
            if not asset.is_file():
                raise ValueError(f"{readme} references a missing image: {src}")
    for path in sorted(paths):
        try:
            if ET.parse(path).getroot().tag != SVG:
                raise ValueError("missing SVG root element")
        except (ET.ParseError, ValueError) as exc:
            raise SystemExit(f"{path.relative_to(ROOT)}: {exc}") from exc
    print(f"Validated {len(paths)} SVGs, both animations and both READMEs' image paths")


if __name__ == "__main__":
    validate()
