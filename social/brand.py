"""Shared look for everything social/ renders: the site's green phosphor terminal."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SITE = ROOT.parent

BG = (10, 14, 10)          # --bg
BG_RAISED = (16, 23, 16)   # --bg-raised
FG = (200, 255, 200)       # --fg
ACCENT = (51, 255, 51)     # --accent
DIM = (90, 138, 90)        # --dim
AMBER = (255, 176, 0)      # --amber
CYAN = (111, 233, 255)     # timeline "moment"

FONT_REGULAR = str(SITE / "src/fonts/JetBrainsMono-Regular.woff2")
FONT_BOLD = str(SITE / "src/fonts/JetBrainsMono-Bold.woff2")
PORTRAIT = SITE / "public/images/profile.jpg"

HANDLE_X = "@madchops1"
HANDLE_YT = "@karl.steltenpohl"
SITE_URL = "karlsteltenpohl.com"
