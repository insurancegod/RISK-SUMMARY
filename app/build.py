import pathlib, re
A = pathlib.Path(__file__).resolve().parent          # app/
ROOT = A.parent                                       # project root
V = ROOT / 'vendor'

def safe(js): return js.replace('</script', '<\\/script')

parts = {
    '/*__CSS__*/': (A / 'style.css').read_text(),
    '/*__H2C__*/': safe((V / 'html2canvas' / 'html2canvas.min.js').read_text()),
    '/*__JSPDF__*/': safe((V / 'jspdf' / 'jspdf.umd.min.js').read_text()),
    '/*__APP__*/': safe((A / 'app.js').read_text()),
    '/*__PDF__*/': safe((A / 'pdf.js').read_text()),
}
s = (A / 'shell.html').read_text()
for k, v in parts.items():
    assert k in s, 'missing marker ' + k
    s = s.replace(k, v)
out = ROOT / 'risk-summary.html'
out.write_text(s)
print(out, out.stat().st_size)
