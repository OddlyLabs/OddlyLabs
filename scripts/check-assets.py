from pathlib import Path
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
SVG = "{http://www.w3.org/2000/svg}svg"


def validate():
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
    print(f"Validated {len(paths)} SVGs and both READMEs' image paths")


if __name__ == "__main__":
    validate()
