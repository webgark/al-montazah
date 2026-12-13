"""Publie une nouvelle version : met à jour VERSION (js/app.js), version.json et les ?v= de index.html.
Les téléphones (site et application Android) affichent alors « Mettre à jour »."""
import json, re, time
from pathlib import Path
R = Path(__file__).resolve().parent.parent
v = time.strftime("%Y%m%d%H%M")
app = R / "js/app.js"
app.write_text(re.sub(r'const VERSION = "[^"]*"', f'const VERSION = "{v}"', app.read_text()))
idx = R / "index.html"
idx.write_text(re.sub(r"\?v=[0-9a-z]+", f"?v={v}", idx.read_text()))
(R / "version.json").write_text(json.dumps({"version": v}))
print("version", v)
