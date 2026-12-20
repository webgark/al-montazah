"""Publie une nouvelle version : met à jour version.json et les ?v= de index.html (js/app.js lit sa version dans ?v=).
Les téléphones (site et application Android) affichent alors « Mettre à jour »."""
import json, re, time
from pathlib import Path
R = Path(__file__).resolve().parent.parent
v = time.strftime("%Y%m%d%H%M")
idx = R / "index.html"
idx.write_text(re.sub(r"\?v=[0-9a-z]+", f"?v={v}", idx.read_text()))
(R / "version.json").write_text(json.dumps({"version": v}))
print("version", v)
