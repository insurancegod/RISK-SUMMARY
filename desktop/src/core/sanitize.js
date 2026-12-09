// HTML sanitizer for pasted/rich content — strips everything not explicitly allowed.

var OK_TAGS = { P:1,DIV:1,BR:1,B:1,STRONG:1,I:1,EM:1,U:1,S:1,STRIKE:1,H1:1,H2:1,H3:1,H4:1,UL:1,OL:1,LI:1,FONT:1,SPAN:1,BLOCKQUOTE:1,SUB:1,SUP:1,MARK:1 };
var OK_CSS = /^(font-weight|font-style|text-decoration|text-decoration-line|font-size|color|background-color)$/i;

export function sanitize(html) {
  var doc = new DOMParser().parseFromString('<div>' + (html || '') + '</div>', 'text/html');
  var root = doc.body.firstChild;
  (function walk(n) {
    Array.prototype.slice.call(n.childNodes).forEach(function (c) {
      if (c.nodeType === 8) { c.remove(); return; }
      if (c.nodeType !== 1) return;
      var t = c.tagName;
      if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|META|LINK|TITLE|svg|math|TEMPLATE)$/i.test(t)) { c.remove(); return; }
      walk(c);
      if (!OK_TAGS[t]) {
        if (/^(TD|TH)$/.test(t)) { c.appendChild(doc.createTextNode(' ')); }
        if (/^(TR|TABLE|SECTION|ARTICLE|H5|H6|PRE)$/.test(t)) { var p = doc.createElement('p'); while (c.firstChild) p.appendChild(c.firstChild); c.replaceWith(p); return; }
        while (c.firstChild) c.parentNode.insertBefore(c.firstChild, c);
        c.remove(); return;
      }
      Array.prototype.slice.call(c.attributes).forEach(function (a) {
        var n = a.name.toLowerCase();
        if (n === 'style') {
          var keep = [];
          a.value.split(';').forEach(function (d) {
            var kv = d.split(':');
            if (kv.length >= 2 && OK_CSS.test(kv[0].trim()) && !/url|expression/i.test(d)) keep.push(kv[0].trim() + ':' + kv.slice(1).join(':').trim());
          });
          if (keep.length) c.setAttribute('style', keep.join(';')); else c.removeAttribute('style');
        }
        else if (n === 'size' && t === 'FONT') {}
        else if (n === 'start' && t === 'OL') {}
        else c.removeAttribute(a.name);
      });
    });
  })(root);
  return root.innerHTML;
}

// Sanitize every rich-text field inside a worksheet. Returns the same object.
export function sanitizeWs(st) {
  (st.sections || []).forEach(function (s) {
    if (s.html != null) s.html = sanitize(s.html);
    if (s.left != null) s.left = sanitize(s.left);
    if (s.right != null) s.right = sanitize(s.right);
    if (s.groups) s.groups.forEach(function (g) { g.rows.forEach(function (r) { r.html = sanitize(r.html); }); });
  });
  return st;
}
