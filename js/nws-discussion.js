/* The National Weather Service forecast discussion, split into its own sections. The words are the forecasters' own:
   only the line breaks, section codes and the list of zone codes at the end are cleaned away. */
(function (root) {
  'use strict';
  var KEEP = ['AM', 'PM', 'PST', 'PDT', 'NWS'];
  var tidy = function (s) { s = s.trim().replace(/\s+/g, ' '); return s === s.toUpperCase() ? s.toLowerCase().replace(/[a-z]+/g, function (w) { return KEEP.indexOf(w.toUpperCase()) >= 0 ? w.toUpperCase() : w; }).replace(/^./, function (c) { return c.toUpperCase(); }) : s; };
  var join = function (lines) { return lines.reduce(function (a, l) { l = l.trim(); return !a ? l : /\w-$/.test(a) && /^\d|^[A-Z]/.test(l) ? a + l : a + ' ' + l; }, '').replace(/\s+/g, ' ').trim(); };

  // One section's text as a list of paragraphs, bullets and small headings.
  function blocks(text) {
    var out = [], cur = null, end = function () { if (cur && cur.lines.length) out.push({ kind: cur.kind, text: join(cur.lines) }); cur = null; };
    text.split('\n').forEach(function (raw) {
      var l = raw.trim(), m;
      if (!l) return end();
      if ((m = l.match(/^\.{1,3}([^.].*?)\.{3}$/)) && m[1].length < 70) { end(); out.push({ kind: 'head', text: tidy(m[1]) }); return; }
      if ((m = l.match(/^[-*•]\s+(.*)$/))) { end(); cur = { kind: 'item', lines: [m[1]] }; return; }
      if (!cur) cur = { kind: 'p', lines: [] };
      cur.lines.push(l);
    });
    end();
    return out.filter(function (b) { return b.text; });
  }

  function parse(text) {
    text = String(text || '').replace(/\r/g, '').split(/^\$\$/m)[0];
    var re = /^\.([A-Z][A-Z0-9 \/&,'()-]*?)(?:\s*[\[\/(][^\n]*?[\])\/])?\.{3}/gm, marks = [], m;
    while ((m = re.exec(text))) marks.push({ name: m[1].trim(), from: m.index, body: re.lastIndex });
    var secs = marks.map(function (k, i) {
      var body = text.slice(k.body, i + 1 < marks.length ? marks[i + 1].from : text.length).replace(/^\s*&&\s*$/gm, '');
      var issued = '', range = '';
      // "Issued at 1231 AM PST Mon Dec 28 2026" and "(Today through Tuesday)" sit on their own lines at the top.
      var lines = body.split('\n'), n = 0;
      for (var j = 0; j < lines.length && n < 5; j++) {
        var l = lines[j].trim(), x; if (!l) continue; n++;
        if (!issued && (x = l.match(/^(?:Issued|Updated) at (\d{1,2}?)(\d\d) ([AP]M) P[SD]T (\w{3})/i))) { issued = x[4] + ' ' + x[1] + ':' + x[2] + ' ' + x[3]; lines[j] = ''; }
        else if (!range && (x = l.match(/^\(([^()]{4,70})\)$/))) { range = x[1]; lines[j] = ''; }
        else if (issued && range) break;
      }
      return { name: tidy(k.name.replace(/^PREV\b/, 'PREVIOUS')), issued: issued, range: range, blocks: blocks(lines.join('\n')) };
    }).filter(function (s) { return s.blocks.length && !/watches|warnings|advisories/i.test(s.name); });
    return { headline: headline(secs), sections: secs };
  }

  // The discussion has no headline of its own: use its first key message, or else its opening sentence.
  function headline(secs) {
    var key = secs.find(function (s) { return /^key messages/i.test(s.name); }), t = '';
    if (key) t = (key.blocks.find(function (b) { return b.kind !== 'head'; }) || {}).text || '';
    if (!t) {
      var s = secs.find(function (x) { return !/aviation|marine|beaches|fire|climate|hydro/i.test(x.name) && x.blocks.some(function (b) { return b.kind === 'p'; }); });
      t = s ? s.blocks.find(function (b) { return b.kind === 'p'; }).text : '';
    }
    t = (t.match(/^.*?[a-z0-9)]{2,}[.!](?=\s+[A-Z])/) || [t])[0].replace(/\.+$/, '').trim();
    return t.length > 110 ? t.slice(0, 107).replace(/[\s,;:]+\S*$/, '') + '…' : t;
  }

  var api = { parse: parse };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.DWLDiscussion = api;
})(typeof window === 'undefined' ? this : window);
