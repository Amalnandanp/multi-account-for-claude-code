// Charts for the dashboard's Usage section: plain SVG, no library. The page allows no inline styles, so colours come from
// classes (c0…c4 and cx for the rest, in dashboard-usage.css) and sizes from SVG attributes.
// UsageCharts.draw(el, spec) fills an element at its own size and draws again when that changes. Anything with a
// `data-ct` text shows it in the chart tooltip: the first line is the title, "cN|name|value" lines are rows.
(function () {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const r1 = (x) => Math.round(x * 10) / 10;
  const trim = (s) => s.replace(/\.0$/, '');
  /** 950 · 12.4k · 3.1M · 1.2B */
  function num(v) {
    const a = Math.abs(v);
    if (a >= 999.5e6) return `${trim((v / 1e9).toFixed(a < 1e10 ? 1 : 0))}B`;
    if (a >= 999500) return `${trim((v / 1e6).toFixed(a < 1e8 ? 1 : 0))}M`;
    if (a >= 1000) return `${trim((v / 1e3).toFixed(a < 1e4 ? 1 : 0))}k`;
    return String(Math.round(v));
  }
  const pct = (v) => (v > 0 && v < 1 ? '<1%' : `${Math.floor(v + 1e-6)}%`);
  /** How much of a limit is used, as Claude shows it: rounded up. */
  const used = (v) => `${Math.ceil((Number(v) || 0) - 1e-6)}%`;
  /** A round top for the scale and its step. */
  function scale(max, lines = 3) {
    if (!(max > 0)) return { top: 1, step: 1 };
    const raw = max / lines;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find((m) => m * p >= raw) * p;
    return { top: Math.ceil(max / step - 1e-9) * step, step };
  }
  const colTop = (x, y, w, h) => {
    const r = Math.min(3, w / 2, h);
    return `M${r1(x)} ${r1(y + h)}V${r1(y + r)}q0 ${-r} ${r} ${-r}h${r1(w - 2 * r)}q${r} 0 ${r} ${r}V${r1(y + h)}Z`;
  };
  const line = (pts, x, y) => pts.map((p, i) => `${i ? 'L' : 'M'}${r1(x(p[0]))} ${r1(y(p[1]))}`).join('');
  /** Colour by how full, as everywhere else in the extension. */
  const full = (p) => (p >= 100 ? 'f-max' : p >= 90 ? 'f-hot' : p >= 75 ? 'f-warm' : 'f-ok');

  const kinds = {
    /** Stacked columns. { buckets: [{ label, tip, v: [], tips?: [], cls?: [] }], colors: [], fmt, pad } (tips and cls: one per part; pad: room above) */
    cols(s, w, h) {
      const L = s.noAxis ? 0 : 38, B = s.bare ? 4 : 18, T = s.pad || 8;
      const n = s.buckets.length;
      const sums = s.buckets.map((b) => b.v.reduce((a, c) => a + c, 0));
      const { top, step } = s.max ? { top: s.max, step: s.max / 2 } : scale(Math.max(...sums, 0));
      const y = (v) => T + (h - T - B) * (1 - v / top);
      const band = (w - L - 2) / n;
      const bw = Math.min(24, Math.max(2, band * 0.68));
      let out = '';
      (s.dividers || []).forEach((q) => (out += `<path class="grid v" d="M${r1(L + (w - L - 2) * q) + 0.5} ${T}V${h - B}"/>`));
      for (let v = 0; v <= top + step / 9; v += step) out += `<path class="grid" d="M${L} ${r1(y(v)) + 0.5}H${w}"/>${s.noAxis ? '' : `<text class="ax" x="${L - 6}" y="${r1(y(v)) + 3}" text-anchor="end">${esc((s.fmt || num)(v))}</text>`}`;
      const every = Math.ceil(n / Math.max(1, Math.floor((w - L) / (s.labelWidth || 44))));
      s.buckets.forEach((b, i) => {
        const x = L + band * i + (band - bw) / 2;
        const parts = b.v.map((v, k) => [v, k]).filter((p) => p[0] > 0);
        let at = 0;
        let g = '';
        parts.forEach(([v, k], j) => {
          const y1 = y(at + v), y0 = y(at);
          at += v;
          const last = j === parts.length - 1;
          const gap = j ? 1.5 : 0;
          const hh = Math.max(0.75, y0 - y1 - gap);
          const cls = b.cls ? b.cls[k] : s.colors[k];
          const tip = b.tips ? ` data-ct="${esc(b.tips[k])}"` : '';
          g += last ? `<path class="${cls}"${tip} d="${colTop(x, y1, bw, hh)}"/>` : `<rect class="${cls}"${tip} x="${r1(x)}" y="${r1(y1)}" width="${r1(bw)}" height="${r1(hh)}"/>`;
        });
        out += `<g class="slot${b.act ? ' go' : ''}${b.on ? ' on' : ''}" data-ct="${esc(b.tip)}"${b.act ? ` data-act="${esc(b.act)}" data-id="${esc(b.id)}" role="button" tabindex="0" aria-label="${esc(b.tip.replace(/\n|\|/g, ' '))}"` : ''}><rect class="hit" x="${r1(L + band * i)}" y="${T}" width="${r1(band)}" height="${h - T - B}"/>${g}</g>`;
        if (!s.bare && b.label && i % every === 0) out += `<text class="ax" x="${r1(L + band * (i + 0.5))}" y="${h - 4}" text-anchor="middle">${esc(b.label)}</text>`;
      });
      return out;
    },

    /** Two running totals: { slots: [{ label }], now: [], before: [], tip(i) } */
    race(s, w, h) {
      const L = 38, B = 18, T = 8, n = s.slots.length;
      const { top, step } = scale(Math.max(...s.now, ...s.before, 0));
      const band = (w - L - 6) / n;
      const x = (i) => L + band * (i + 1), y = (v) => T + (h - T - B) * (1 - v / top);
      let out = '';
      for (let v = 0; v <= top + step / 9; v += step) out += `<path class="grid" d="M${L} ${r1(y(v)) + 0.5}H${w}"/><text class="ax" x="${L - 6}" y="${r1(y(v)) + 3}" text-anchor="end">${esc(num(v))}</text>`;
      const pts = (a) => [[-1, 0], ...a.map((v, i) => [i, v])];
      if (s.before.some(Boolean)) out += `<path class="ln prev" d="${line(pts(s.before), x, y)}"/>`;
      out += `<path class="wash ink" d="${line(pts(s.now), x, y)}V${r1(y(0))}H${L}Z"/><path class="ln ink" d="${line(pts(s.now), x, y)}"/>`;
      if (s.now.length) out += `<circle class="dot ink" cx="${r1(x(s.now.length - 1))}" cy="${r1(y(s.now[s.now.length - 1]))}" r="4"/>`;
      const every = Math.ceil(n / Math.max(1, Math.floor((w - L) / 48)));
      s.slots.forEach((b, i) => {
        if (i % every === 0) out += `<text class="ax" x="${r1(x(i - 0.5))}" y="${h - 4}" text-anchor="middle">${esc(b.label)}</text>`;
        out += `<g class="slot thin" data-ct="${esc(s.tip(i))}"><rect class="hit" x="${r1(x(i - 0.5))}" y="${T}" width="${r1(band)}" height="${h - T - B}"/><path class="cross" d="M${r1(x(i))} ${T}V${h - B}"/></g>`;
      });
      return out;
    },

    /** One week's limit: { start, reset, now, line, prev, forecast, ticks: [[t, label]], tip(t) } with % on the y axis. */
    week(s, w, h) {
      const L = 38, B = s.bare ? 4 : 18, T = 14;
      const x = (t) => L + ((w - L - 2) * (t - s.start)) / (s.reset - s.start);
      const y = (p) => T + (h - T - B) * (1 - Math.min(p, 100) / 100);
      let out = '';
      for (const v of [0, 50]) out += `<path class="grid" d="M${L} ${r1(y(v)) + 0.5}H${w}"/><text class="ax" x="${L - 6}" y="${r1(y(v)) + 3}" text-anchor="end">${v}%</text>`;
      out += `<path class="limit" d="M${L} ${r1(y(100)) + 0.5}H${w}"/><text class="ax" x="${L - 6}" y="${r1(y(100)) + 3}" text-anchor="end">100%</text>`;
      s.ticks.forEach(([t, l], i) => {
        const x0 = x(t), x1 = x(s.ticks[i + 1] ? s.ticks[i + 1][0] : s.reset);
        if (i) out += `<path class="grid v" d="M${r1(x0) + 0.5} ${T}V${h - B}"/>`;
        if (!s.bare && x1 - x0 > 30) out += `<text class="ax" x="${r1((x0 + x1) / 2)}" y="${h - 4}" text-anchor="middle">${esc(l)}</text>`;
      });
      if (s.prev && s.prev.length > 1) out += `<path class="ln prev" d="${line(s.prev, x, y)}"/>`;
      if (s.line.length) {
        const pts = [[s.start, 0], ...s.line];
        if (s.now) pts.push([s.now, pts[pts.length - 1][1]]);
        const end = pts[pts.length - 1];
        out += `<path class="wash" d="${line(pts, x, y)}V${r1(y(0))}H${r1(x(s.start))}Z"/><path class="ln" d="${line(pts, x, y)}"/>`;
        if (s.forecast && s.forecast.length > 1) out += `<path class="ln fore" d="${line(s.forecast, x, y)}"/>`;
        out += `<circle class="dot" cx="${r1(x(end[0]))}" cy="${r1(y(end[1]))}" r="4"/>`;
      }
      const n = 84;
      const st = (s.reset - s.start) / n;
      for (let i = 0; i < n; i++) {
        const t = s.start + st * (i + 0.5);
        out += `<g class="slot thin" data-ct="${esc(s.tip(t))}"><rect class="hit" x="${r1(x(t - st / 2))}" y="${T}" width="${r1(x(t + st / 2) - x(t - st / 2) + 0.5)}" height="${h - T - B}"/><path class="cross" d="M${r1(x(t))} ${T}V${h - B}"/></g>`;
      }
      return out;
    },

    /** { parts: [{ v, cls, tip }], big, small } */
    donut(s, w, h) {
      const R = Math.min(w, h) / 2 - 2, r = R * 0.68, cx = w / 2, cy = h / 2;
      const total = s.parts.reduce((a, p) => a + p.v, 0);
      const at = (a, q) => `${r1(cx + q * Math.sin(a))} ${r1(cy - q * Math.cos(a))}`;
      let a0 = 0;
      let out = total ? '' : `<circle class="ring" cx="${cx}" cy="${cy}" r="${(R + r) / 2}" stroke-width="${R - r}"/>`;
      for (const p of s.parts) {
        if (!p.v) continue;
        if (p.v / total > 0.9995) {
          out += `<path class="slice ${p.cls}" fill-rule="evenodd" data-ct="${esc(p.tip)}" d="M${cx} ${cy - R}a${R} ${R} 0 1 1 -0.01 0ZM${cx} ${cy - r}a${r} ${r} 0 1 1 -0.01 0Z"/>`;
          break;
        }
        const a1 = a0 + (p.v / total) * Math.PI * 2;
        const e = Math.min(a1, a0 + Math.PI * 2 - 0.0005);
        const big = e - a0 > Math.PI ? 1 : 0;
        out += `<path class="slice ${p.cls}" data-ct="${esc(p.tip)}" d="M${at(a0, R)}A${R} ${R} 0 ${big} 1 ${at(e, R)}L${at(e, r)}A${r} ${r} 0 ${big} 0 ${at(a0, r)}Z"/>`;
        a0 = a1;
      }
      return `${out}<text class="mid" x="${cx}" y="${cy + 3}" text-anchor="middle">${esc(s.big)}</text><text class="ax" x="${cx}" y="${cy + 18}" text-anchor="middle">${esc(s.small || '')}</text>`;
    },

    /** A ring for one %: { p, mark? } */
    ring(s, w, h) {
      const R = Math.min(w, h) / 2 - 5, c = 2 * Math.PI * R, cx = w / 2, cy = h / 2;
      const p = Math.max(0, Math.min(100, s.p));
      return `<circle class="ring" cx="${cx}" cy="${cy}" r="${R}" stroke-width="7"/>${p ? `<circle class="arc ${full(p)}" cx="${cx}" cy="${cy}" r="${R}" stroke-width="7" stroke-dasharray="${r1((c * p) / 100)} ${r1(c)}" transform="rotate(-90 ${cx} ${cy})"/>` : ''}<text class="mid" x="${cx}" y="${cy + 6}" text-anchor="middle">${esc(used(s.p))}</text>`;
    },

    /** Weekdays by hour or by week. { rows: [{ label, v: [], tip: [] }], ticks: [[column, text]] }; v null: no box, -1: an empty one (no data). */
    heat(s, w, h) {
      const L = 38, B = 18;
      const cw = (w - L) / s.rows[0].v.length, ch = (h - B) / s.rows.length;
      const max = Math.max(...s.rows.flatMap((r) => r.v), 0);
      let out = '';
      s.rows.forEach((r, i) => {
        out += `<text class="ax" x="${L - 6}" y="${r1(ch * (i + 0.5) + 3)}" text-anchor="end">${esc(r.label)}</text>`;
        r.v.forEach((v, k) => {
          if (v === null) return;
          const q = v < 0 ? 'x' : v ? Math.max(1, Math.ceil(Math.sqrt(v / max) * 5)) : 0;
          out += `<rect class="cell h${q}" data-ct="${esc(r.tip[k])}" x="${r1(L + cw * k + 1)}" y="${r1(ch * i + 1)}" width="${r1(cw - 2)}" height="${r1(ch - 2)}" rx="2"/>`;
        });
      });
      for (const [k, name] of s.ticks) out += `<text class="ax" x="${r1(L + cw * k + 1)}" y="${h - 4}">${esc(name)}</text>`;
      return out;
    },

    /** { v: [], cls } */
    spark(s, w, h) {
      const max = Math.max(...s.v, 1);
      const bw = w / s.v.length;
      return s.v.map((v, i) => (v ? `<rect class="${s.cls}" x="${r1(bw * i)}" y="${r1(h - Math.max(1.5, (h * v) / max))}" width="${r1(Math.max(1, bw - 1))}" height="${r1(Math.max(1.5, (h * v) / max))}"/>` : '')).join('');
    },
  };

  const specs = new WeakMap();
  function paint(el) {
    const s = specs.get(el);
    const w = el.clientWidth, h = el.clientHeight;
    if (!s || !w || !h) return;
    el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(s.name || '')}">${kinds[s.kind](s, w, h)}</svg>`;
  }
  const ro = new ResizeObserver((list) => list.forEach((e) => paint(e.target)));
  function draw(el, spec) {
    specs.set(el, spec);
    paint(el);
    ro.observe(el);
  }

  // ---------- tooltip ----------
  const tip = document.createElement('div');
  tip.className = 'uc-tip';
  tip.hidden = true;
  document.body.appendChild(tip);
  let tipFor = '';
  function show(e) {
    const el = e.target.closest ? e.target.closest('[data-ct]') : null;
    if (!el) {
      tip.hidden = true;
      return;
    }
    if (tipFor !== el.dataset.ct || tip.hidden) {
      tipFor = el.dataset.ct;
      tip.replaceChildren(
        ...tipFor.split('\n').map((l, i) => {
          const d = document.createElement('div');
          const [c, name, value] = l.split('|');
          if (value === undefined) {
            d.className = i ? 'uc-tip-note' : 'uc-tip-title';
            d.textContent = l;
            return d;
          }
          d.className = 'uc-tip-row';
          const k = document.createElement('i');
          k.className = `key ${c}`;
          const a = document.createElement('span');
          a.textContent = name;
          const b = document.createElement('b');
          b.textContent = value;
          d.append(k, a, b);
          return d;
        })
      );
      tip.hidden = false;
    }
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, e.clientX + 14 + w > vw - 8 ? e.clientX - 14 - w : e.clientX + 14)}px`;
    tip.style.top = `${Math.max(8, Math.min(vh - 8 - h, e.clientY + 14))}px`;
  }
  document.addEventListener('pointermove', show, { passive: true });
  document.addEventListener('pointerdown', show, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => (tip.hidden = true));
  window.addEventListener('scroll', () => (tip.hidden = true), { passive: true, capture: true });

  window.UsageCharts = { draw, num, pct, used, full, esc };
})();
