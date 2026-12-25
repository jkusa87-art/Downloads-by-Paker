'use strict';
/* Ile pobrano i wysłano: dzień po dniu, łącznie i rekord prędkości. Zapis tylko na tym komputerze. */
module.exports = function createStats({ fs, path, file, now }) {
  now = now || (() => Date.now());
  const KEEP = 800, day = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fresh = () => ({ since: now(), days: {}, down: 0, up: 0, peak: 0, peakAt: 0 }), num = (x) => (Number.isFinite(+x) && +x > 0 ? +x : 0);
  let s = fresh(), dirty = false, savedAt = 0, seen = null;
  try {
    const o = JSON.parse(fs.readFileSync(file, 'utf8')); if (o && typeof o === 'object') { s.since = num(o.since) || s.since; for (const k of ['down', 'up', 'peak', 'peakAt']) s[k] = num(o[k]); for (const [d, v] of Object.entries(o.days || {})) if (/^\d{4}-\d\d-\d\d$/.test(d) && Array.isArray(v)) s.days[d] = [num(v[0]), num(v[1])]; }
  } catch (e) { /* pierwszy raz */ }
  function save() { if (!dirty) return; try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(s)); fs.renameSync(file + '.tmp', file); dirty = false; savedAt = now(); } catch (e) { /* następnym razem */ } }
  function add(down, up) {
    down = num(down); up = num(up); if (!down && !up) return; const k = day(now()), d = s.days[k] || (s.days[k] = [0, 0]); d[0] += down; d[1] += up; s.down += down; s.up += up; dirty = true;
    const all = Object.keys(s.days); if (all.length > KEEP) for (const x of all.sort().slice(0, all.length - KEEP)) delete s.days[x];
  }
  /* web: zwykłe pobierania (liczymy przyrost), tor: suma bajtów torrentów od startu programu, speed: teraz */
  let tor = { down: 0, up: 0 };
  function sample(web, t, speed) {
    const next = new Map(); let down = 0; for (const i of web) { next.set(i.id, i.got || 0); if (!seen) continue; const was = seen.get(i.id); down += Math.max(0, (i.got || 0) - (was === undefined ? (i.added >= seenAt ? 0 : i.got || 0) : was)); }
    seen = next; seenAt = now(); add(down + Math.max(0, t.down - tor.down), Math.max(0, t.up - tor.up)); tor = { down: t.down, up: t.up };
    if (num(speed) > s.peak) { s.peak = num(speed); s.peakAt = now(); dirty = true; } if (dirty && now() - savedAt > 30000) save();
  }
  let seenAt = now();
  const sum = (n) => { const o = { down: 0, up: 0 }; for (let i = 0; i < n; i++) { const d = new Date(now()); d.setHours(12); d.setDate(d.getDate() - i); const v = s.days[day(d)]; if (v) { o.down += v[0]; o.up += v[1]; } } return o; };
  function view() {
    const best = Object.entries(s.days).sort((a, b) => b[1][0] - a[1][0])[0];
    return { today: sum(1), week: sum(7), month: sum(30), all: { down: s.down, up: s.up }, days: Object.fromEntries(Object.entries(s.days)), day: day(now()), since: s.since, peak: s.peak, peakAt: s.peakAt, best: best && best[1][0] ? { day: best[0], down: best[1][0] } : null };
  }
  const reset = () => { s = fresh(); dirty = true; save(); };
  return { sample, add, view, save, reset };
};
