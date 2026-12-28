"""Run with Python 3.11+ and a directory containing OpenDART annual BS and PL ZIPs."""
import json, re, sys, zipfile
from pathlib import Path

folder, year = Path(sys.argv[1]), int(sys.argv[2])
rows, sources = {}, []
for kind in ('BS','PL'):
    path = max(folder.glob(f'{year}_4Q_{kind}_*.zip'))
    sources.append(path.name)
    with zipfile.ZipFile(path, metadata_encoding='cp949') as z:
        for name in z.namelist():
            if not name.endswith('.txt'): continue
            consolidated = '_연결_' in name
            field = ('EquityAttributableToOwnersOfParent' if consolidated else 'Equity') if kind=='BS' else 'BasicEarningsLossPerShare'
            with z.open(name) as f:
                col = f.readline().decode('cp949').split('\t').index('당기')
                for line in f:
                    parts = line.split(b'\t')
                    if len(parts)<=col or parts[9]!=b'KRW' or not re.fullmatch(rb'\[[0-9A-Z]{6}\]',parts[1]): continue
                    code = parts[1][1:-1].decode()
                    date = parts[7].decode()
                    if not date.startswith(str(year)+'-'): continue
                    values = rows.setdefault(code,{}).setdefault((consolidated,date),{})
                    if parts[10]!=('ifrs-full_'+field).encode(): continue
                    raw = parts[col].strip().replace(b',',b'')
                    if re.fullmatch(rb'-?\d+(\.\d+)?',raw):
                        values.setdefault(kind,set()).add(float(raw))
out = {}
for code, reports in sorted(rows.items()):
    group, date = max(reports)
    def single(key):
        vals = reports[group,date].get(key,set())
        if len(vals)==1 and min(vals)>0: return min(vals)
    eps, equity = single('PL'), single('BS')
    if eps or equity: out[code]=[date,int(group),eps,equity]
if len(out)<1500: raise ValueError('Incomplete DART coverage')
Path('scripts/lib/public_dart.json').write_text(json.dumps(dict(year=year,sources=sources,rows=out),indent=None,separators=(',',':')).replace('],"','],\n"')+'\n')
print(len(out), out.get('005930'))

