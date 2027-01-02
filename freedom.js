/* 扶摇 · 自由（10-29 发起人）：收入明细各分表的看板。工资与收入一个板块；股票一个板块，下分交易统计、资金统计、交割单、历史统计。
   数据只从天枢接口 /api/freedom 现取（NAS 私有导出 + NAS 交易目录），不进公开看板、不落本机存储。无框架、无外部依赖；图表为手写 SVG。
   金额与盈亏：股票红盈绿亏；工资类只用主题色。 */
(() => {
  const root = document.getElementById("view-freedom");
  if (!root) return;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fin = (v) => typeof v === "number" && Number.isFinite(v);
  const sum = (a) => a.reduce((s, v) => s + (fin(v) ? v : 0), 0);
  const mean = (a) => { const v = a.filter(fin); return v.length ? sum(v) / v.length : null; };
  const completeSum = (a) => a.length && a.every(fin) ? sum(a) : null;
  const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const motionPaused = () => document.hidden || motionQuery?.matches || document.body.classList.contains("ts-motion-paused");
  const mobile = () => window.matchMedia("(max-width: 640px)").matches;
  const visited = new Set();
  const PREF = "freedom-view-v1";
  const BOARDS = [
    { id: "freedom", title: "自由", sub: "财务自由条件 · 地图与进度" },
    { id: "pay", title: "工资与收入", sub: "工资表 · 收入分析" },
    { id: "stock", title: "股票", sub: "交易 · 资金 · 交割单 · 历史" },
  ];
  const pref = Object.assign({ board: "freedom", stock: "mode", modeView: "trading", year: null }, (() => { try { return JSON.parse(localStorage.getItem(PREF) || "{}"); } catch (_) { return {}; } })());
  if (!BOARDS.some((b) => b.id === pref.board)) pref.board = "freedom";
  if (pref.modeView !== "review") pref.modeView = "trading";
  const savePref = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (_) {} };

  // ── 格式 ──
  const money = (v, d = 1) => {
    if (!fin(v)) return "—";
    const a = Math.abs(v), s = v < 0 ? "-" : "";
    return a >= 1e8 ? s + (a / 1e8).toFixed(2) + " 亿" : a >= 1e4 ? s + (a / 1e4).toFixed(d) + " 万" : s + Math.round(a).toLocaleString("zh-CN");
  };
  const smoney = (v, d = 1) => fin(v) ? (v > 0 ? "+" : "") + money(v, d) : "—";
  const pct = (v, d = 1) => fin(v) ? (v * 100).toFixed(d) + "%" : "—";
  const spct = (v, d = 2) => fin(v) ? (v > 0 ? "+" : "") + (v * 100).toFixed(d) + "%" : "—";
  const tone = (v, emptyFlat = false) => v === 0 && emptyFlat ? "fy-up" : fin(v) && v !== 0 ? (v > 0 ? "fy-up" : "fy-down") : "";
  const md = (d) => d ? d.slice(5).replace("-", ".") : "";
  const ym = (d) => d ? d.slice(0, 7) : "";
  const MONTH = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"];

  // 数值直接呈现最终值，切换时不从零滚动，避免把动画中间值当成真实金额。
  const FMT = { money, smoney, pct, spct, int: (v) => fin(v) ? Math.round(v).toLocaleString("zh-CN") : "—", n1: (v) => fin(v) ? v.toFixed(1) : "—", n2: (v) => fin(v) ? v.toFixed(2) : "—" };
  const kpi = (label, v, fmt, note = "", cls = "", emptyFlat = false) => `<div class="fy-kpi ${cls}"><span>${esc(label)}</span>
    <b class="${cls.includes("tone") ? tone(v, emptyFlat) : ""}" data-to="${fin(v) ? v : ""}" data-fmt="${fmt}">${FMT[fmt](v)}</b>${note ? `<small>${esc(note)}</small>` : ""}</div>`;
  const legend = (items) => `<div class="fy-chart-legend">${items.map(([cls, text]) => `<span><i class="${cls}"></i>${esc(text)}</span>`).join("")}</div>`;
  const fields = (items) => `<dl class="fy-fields">${items.map(([label, value, cls = ""]) => `<div><dt>${esc(label)}</dt><dd class="${cls}">${value}</dd></div>`).join("")}</dl>`;

  // ── 图表：先放占位，量出宽度再画，字号不随缩放变形；首次插入带动画，改尺寸重画不再播 ──
  const charts = new Map();
  let chartSeq = 0;
  const chart = (fn, h = 220, extra = "") => { const id = "c" + (++chartSeq); charts.set(id, { fn, h }); return `<div class="fy-chart ${extra}" data-chart="${id}" style="height:${h}px"></div>`; };
  // 同一网格内的图表统一取最高者的高度，配合 CSS 让同行卡片等高、图表贴底（10-30 发起人：各分支统一）
  function equalizeGrids() {
    root.querySelectorAll(".fy-grid").forEach((g) => {
      const els = [...g.querySelectorAll(".fy-chart[data-chart]")].filter((el) => el.closest(".fy-grid") === g && !el.classList.contains("fy-heat"));
      const hs = els.map((el) => charts.get(el.dataset.chart)?.h).filter((h) => Number.isFinite(h) && h > 0);
      if (els.length < 2 || !hs.length) return;
      const h = Math.max(...hs);
      els.forEach((el) => { const c = charts.get(el.dataset.chart); if (c && c.h !== h) { c.h = h; el.style.height = h + "px"; } });
    });
  }
  function drawCharts(play) {
    equalizeGrids();
    root.querySelectorAll(".fy-chart[data-chart]").forEach((el) => {
      const c = charts.get(el.dataset.chart); if (!c) return;
      const W = Math.max(260, Math.floor(el.clientWidth));
      if (!play && el.dataset.w === String(W)) return;
      el.dataset.w = W;
      el.innerHTML = c.fn(W, c.h);
      el.classList.toggle("fy-play", !!play && !motionPaused());
      const svg = el.querySelector('svg[role="img"]');
      if (svg) {
        const points = svg.querySelectorAll("[data-tip]");
        const heading = el.closest(".panel")?.querySelector("h3")?.textContent || "数据图表";
        svg.setAttribute("aria-label", points.length ? heading + "，可用左右方向键逐项读取" : heading);
        const description = svg.querySelector("desc");
        if (description) {
          description.id = "fy-chart-description-" + el.dataset.chart;
          svg.setAttribute("aria-describedby", description.id);
        }
        if (points.length) svg.setAttribute("role", "group");
        points.forEach((point, i) => {
          point.setAttribute("tabindex", i ? "-1" : "0");
          point.setAttribute("role", "img");
          point.setAttribute("aria-label", point.dataset.tip);
        });
      }
      if (el.classList.contains("fy-heat")) el.scrollLeft = el.scrollWidth;
      const scroller = el.querySelector(".fy-bar-scroll");
      if (scroller) scroller.scrollLeft = scroller.scrollWidth;
    });
  }
  const nice = (max) => { if (!(max > 0)) return 1; const p = Math.pow(10, Math.floor(Math.log10(max))), r = max / p; return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * p; };
  const axisDigits = (step) => step < .01 ? 2 : step < .1 ? 1 : step < 10000 && step >= 100 ? Math.min(2, Math.ceil(Math.log10(10000 / step))) : 0;
  function scale(lo, hi) {
    lo = Math.min(0, lo); hi = Math.max(0, hi);
    if (lo === hi) hi = 1;
    const step = nice((hi - lo) / 4);
    return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
  }
  const tipAttr = (t) => ` data-tip="${esc(t)}"`;
  /** 柱状（可分组、可叠加）+ 折线：series [{key, label, cls, values, stack?}]，line {values, label, fmt, right?}，dayWidth 固定日宽（超宽时左轴固定、右侧横向滑动） */
  function bars(W, H, { labels, series, line = null, fmt = money, lineFmt = null, every = 1, stacked = false, pointTips = [], dayWidth = 0, barLabelFmt = null, noTip = false }) {
    const multiline = labels.some((l) => String(l).includes("|"));
    const L = 54, R = line?.right ? 46 : 14, T = barLabelFmt ? 24 : 14, B = multiline ? 43 : 28, ih = H - T - B, n = labels.length;
    if (!n) return `<div class="fy-empty">暂无可展示数据</div>`;
    const fixed = fin(dayWidth) && dayWidth > 0;
    const plotW = fixed ? Math.max(W - L, n * dayWidth + R) : W - L;
    const iw = fixed ? plotW - R : W - L - R;
    const ox = fixed ? 0 : L;
    const tops = labels.map((_, i) => stacked ? [sum(series.map((s) => Math.max(0, s.values[i] ?? 0))), sum(series.map((s) => Math.min(0, s.values[i] ?? 0)))]
      : [Math.max(0, ...series.map((s) => s.values[i] ?? 0)), Math.min(0, ...series.map((s) => s.values[i] ?? 0))]);
    const lineVals = line ? line.values.filter(fin) : [];
    const sc = scale(Math.min(...tops.map((t) => t[1]), line && !line.right ? Math.min(...lineVals, 0) : 0), Math.max(...tops.map((t) => t[0]), line && !line.right ? Math.max(...lineVals, 0) : 0));
    const y = (v) => T + ih - (v - sc.lo) / (sc.hi - sc.lo) * ih;
    const band = fixed ? dayWidth : iw / n;
    const gw = fixed ? Math.min(band * .62, 28 * series.length) : Math.min(band * .72, 64 * series.length);
    const bw = stacked ? gw : gw / series.length;
    let axisSvg = "", g = "";
    for (let v = sc.lo; v <= sc.hi + 1e-9; v += sc.step) {
      const txt = `<text class="fy-ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(Math.abs(v) < 1e-12 ? 0 : v, axisDigits(sc.step)))}</text>`;
      if (fixed) axisSvg += txt;
      else g += txt;
      g += `<line class="fy-gl${Math.abs(v) < 1e-9 ? " zero" : ""}" x1="${ox}" x2="${ox + iw}" y1="${y(v)}" y2="${y(v)}"/>`;
    }
    // 按实际绘图区密度抽稀，保留首尾；固定日宽时每天标签居中展示。
    const labelWidth = Math.max(32, ...labels.map((l) => Math.max(...String(l).split("|").map((p) => [...p].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 11 : 6.4), 0))) + 16));
    const step = fixed ? 1 : Math.max(every, Math.ceil(labelWidth / band));
    labels.forEach((lab, i) => {
      if (!fixed && i !== 0 && i !== n - 1 && (i % step !== 0 || n - 1 - i < step)) return;
      const x = fixed ? ox + band * i + band / 2 : (i === 0 ? ox : i === n - 1 ? ox + iw : ox + band * i + band / 2);
      const anchor = fixed ? "middle" : (i === 0 ? "start" : i === n - 1 ? "end" : "middle");
      const parts = String(lab).split("|");
      g += `<text class="fy-ax" x="${x}" y="${H - (multiline ? 24 : 8)}" text-anchor="${anchor}">${parts.map((p, j) => `<tspan x="${x}" dy="${j ? 15 : 0}">${esc(p)}</tspan>`).join("")}</text>`;
    });
    let b = "";
    labels.forEach((lab, i) => {
      let up = 0, dn = 0;
      series.forEach((s, k) => {
        const v = s.values[i]; if (!fin(v) || (v === 0 && !s.emptyFlatRed?.[i])) return;
        const x = ox + band * i + (band - gw) / 2 + (stacked ? 0 : k * bw);
        let y0, y1;
        if (stacked) { if (v >= 0) { y0 = y(up); y1 = y(up + v); up += v; } else { y0 = y(dn); y1 = y(dn + v); dn += v; } } else { y0 = y(0); y1 = y(v); }
        const top = v === 0 ? y0 - 1 : Math.min(y0, y1), h = v === 0 ? 2 : Math.max(1, Math.abs(y0 - y1));
        const cls = typeof s.cls === "function" ? s.cls(v, i) : s.cls;
        const barW = Math.max(1, bw - 1);
        b += `<rect class="fy-bar ${cls} ${v < 0 ? "neg" : ""}${stacked ? " stacked" : ""}" style="--i:${i}" x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="${stacked ? 0 : 2}"${noTip ? "" : tipAttr(`${String(lab).replace("|", " · ")} · ${s.label} ${fmt(v)}${v === 0 && s.emptyFlatRed?.[i] ? " · 空仓零盈亏" : ""}`)}/>`;
        if (barLabelFmt && v !== 0) {
          const valText = barLabelFmt(v, i);
          if (valText) b += `<text class="fy-bar-val${cls === "empty-score" ? " muted" : ""}" x="${(x + barW / 2).toFixed(1)}" y="${(top - 5).toFixed(1)}" text-anchor="middle">${esc(valText)}</text>`;
        }
      });
    });
    let l = "";
    if (line && lineVals.length) {
      const lsc = line.right ? scale(Math.min(0, ...lineVals), Math.max(line.max ?? -Infinity, ...lineVals)) : sc;
      const ly = (v) => T + ih - (v - lsc.lo) / (lsc.hi - lsc.lo) * ih;
      const pts = line.values.map((v, i) => fin(v) ? [ox + band * i + band / 2, ly(v)] : null).filter(Boolean);
      l = `<path class="fy-line ${line.cls || ""}" pathLength="1" d="${pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("")}"/>`;
      line.values.forEach((v, i) => { if (fin(v)) l += `<circle class="fy-dot ${line.cls || ""}" style="--i:${i}" cx="${(ox + band * i + band / 2).toFixed(1)}" cy="${ly(v).toFixed(1)}" r="3.2"${noTip ? "" : tipAttr(`${String(labels[i]).replace("|", " · ")} · ${line.label} ${(lineFmt || fmt)(v)}`)}/>`; });
      if (line.right) for (let v = lsc.lo; v <= lsc.hi + 1e-9; v += lsc.step) l += `<text class="fy-ax" x="${ox + iw + 6}" y="${ly(v) + 4}">${esc((lineFmt || fmt)(v, axisDigits(lsc.step)))}</text>`;
    }
    const hits = noTip ? `<desc>${labels.map((label, i) => esc([String(label).replace("|", " · "),
      ...series.map(s => s.label + " " + fmt(s.values[i]))].join("，"))).join("；")}</desc>`
      : pointTips.map((tip, i) => `<rect class="fy-hit" x="${ox + i * band}" y="${T}" width="${band}" height="${ih}"${tipAttr(tip)}/>`).join("");
    if (fixed) {
      return `<svg viewBox="0 0 ${L} ${H}" width="${L}" height="${H}" aria-hidden="true">${axisSvg}</svg><div class="fy-bar-scroll" tabindex="0" aria-label="横向滚动查看各交易日评分"><svg viewBox="0 0 ${plotW} ${H}" width="${plotW}" height="${H}" role="img">${g}${b}${l}${hits}</svg></div>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${g}${b}${l}${hits}</svg>`;
  }
  /** 面积 + 折线（时间序列）：points [{x:label, v}]，可带第二条线 */
  function area(W, H, { pts, label, fmt = money, second = null, markers = [] }) {
    const L = 56, R = 12, T = 12, B = 24, iw = W - L - R, ih = H - T - B, n = pts.length;
    if (!n) return "";
    const all = pts.map((p) => p.v).concat(second ? second.pts.map((p) => p.v) : []).filter(fin);
    if (!all.length) return `<div class="fy-empty">该期间缺少可用数值</div>`;
    const lo0 = Math.min(...all), hi0 = Math.max(...all), pad = (hi0 - lo0) * .08 || Math.abs(hi0) * .1 || 1;
    const lo = lo0 >= 0 && lo0 - pad < 0 ? 0 : lo0 - pad, hi = hi0 + pad;
    const step = nice((hi - lo) / 4), slo = Math.floor(lo / step) * step, shi = Math.ceil(hi / step) * step;
    const x = (i) => L + (n === 1 ? iw / 2 : iw * i / (n - 1)), y = (v) => T + ih - (v - slo) / (shi - slo) * ih;
    let g = "";
    for (let v = slo; v <= shi + 1e-9; v += step) g += `<line class="fy-gl${Math.abs(v) < 1e-9 ? " zero" : ""}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="fy-ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(fmt(v, axisDigits(step)))}</text>`;
    const ticks = Math.min(W < 480 ? 4 : 6, n);
    for (let k = 0; k < ticks; k++) { const i = Math.round((n - 1) * k / Math.max(1, ticks - 1)); g += `<text class="fy-ax" x="${x(i)}" y="${H - 6}" text-anchor="${k === 0 ? "start" : k === ticks - 1 ? "end" : "middle"}">${esc(pts[i].x)}</text>`; }
    const path = (arr) => arr.map((p, i) => fin(p.v) ? `${i && fin(arr[i - 1]?.v) ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}` : "").join("");
    const d = path(pts), base = y(slo <= 0 && shi >= 0 ? 0 : slo);  // 跨零时以 0 为底，否则以下沿为底
    const fill = `${d}L${x(n - 1).toFixed(1)},${base.toFixed(1)}L${x(0).toFixed(1)},${base.toFixed(1)}Z`;
    let m = "";
    markers.forEach((k) => { if (pts[k.i]) m += `<circle class="fy-flow" cx="${x(k.i).toFixed(1)}" cy="${y(pts[k.i].v).toFixed(1)}" r="4"${tipAttr(k.tip)}/>`; });
    // 透明竖条承接悬停，显示当天数值
    const hw = iw / Math.max(1, n - 1);
    let hov = "";
    pts.forEach((p, i) => { hov += `<rect class="fy-hit" x="${(x(i) - hw / 2).toFixed(1)}" y="${T}" width="${hw.toFixed(1)}" height="${ih}"${tipAttr(`${p.x} · ${label} ${fmt(p.v)}${second ? ` · ${second.label} ${(second.fmt || fmt)(second.pts[i]?.v)}` : ""}`)}/>`; });
    const gradId = "fyg" + (++chartSeq);
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img"><defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--ceo)" stop-opacity=".35"/><stop offset="1" stop-color="var(--ceo)" stop-opacity="0"/></linearGradient></defs>
      ${g}<path class="fy-area" d="${fill}" fill="url(#${gradId})"/><path class="fy-line" pathLength="1" d="${d}"/>${second ? `<path class="fy-line alt" pathLength="1" d="${path(second.pts)}"/>` : ""}${m}${hov}</svg>`;
  }
  /** 环形占比：parts [{label, v, cls}] */
  function donut(W, H, { parts, center, sub }) {
    const tot = sum(parts.map((p) => p.v)); if (!(tot > 0)) return "";
    const compact = W < 420;
    const r = compact ? Math.min(72, (H - 90) / 2 - 12) : Math.min(H / 2 - 10, W / 4), cx = compact ? W / 2 : Math.min(W / 2, r + 20), cy = compact ? r + 12 : H / 2, sw = r * .32;
    const C = 2 * Math.PI * r;
    let off = 0, arcs = "", leg = "";
    parts.forEach((p, i) => {
      const len = C * p.v / tot;
      arcs += `<circle class="fy-arc ${p.cls}" style="--i:${i};--len:${len.toFixed(2)};--c:${C.toFixed(2)}" cx="${cx}" cy="${cy}" r="${r}" stroke-width="${sw}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"${tipAttr(`${p.label} ${money(p.v)}（${pct(p.v / tot)}）`)}/>`;
      off += len;
      const ly = compact ? H - 52 + i * 20 : cy - (parts.length - 1) * 13 + i * 26;
      const lx = compact ? W / 2 - 70 : cx + r + sw / 2 + 18;
      leg += `<g class="fy-leg" style="--i:${i}"><rect class="${p.cls}" x="${lx}" y="${ly - 6}" width="10" height="10" rx="2"/><text x="${lx + 16}" y="${ly + 3}">${esc(p.label)} <tspan class="fy-ax">${pct(p.v / tot)}</tspan></text></g>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${arcs}<text class="fy-dc" x="${cx}" y="${cy + 2}" text-anchor="middle">${esc(center)}</text><text class="fy-ax" x="${cx}" y="${cy + 20}" text-anchor="middle">${esc(sub)}</text>${leg}</svg>`;
  }
  // 日历固定四档：非零绝对收益率 <1%、<2%、<3%、≥3%；已确认空仓真零用浅红，其他零值中性。
  const heatTier = (v) => !fin(v) || v === 0 ? 0 : Math.abs(v) < .01 ? 1 : Math.abs(v) < .02 ? 2 : Math.abs(v) < .03 ? 3 : 4;
  const heatLegend = () => `<div class="fy-heat-scale">${[["up", "红盘"], ["down", "亏损"]].map(([cls, label]) => `<div><b>${label}</b>${["0–<1%", "1–<2%", "2–<3%", "≥3%"].map((range, i) => `<span><i class="${cls} tier-${i + 1}"></i>${range}</span>`).join("")}</div>`).join("")}<small><i class="flat"></i>空仓零盈亏为浅红，其他平盘为灰</small></div>`;
  /** 日历热力：days [{d, v}]，按周排列（周一到周五），红盈绿亏 */
  function heat(W, H, { days, fmt = spct }) {
    if (!days.length) return "";
    const monday = Date.parse(weekMonday(days[0].d));
    const col = d => Math.floor((Date.parse(d) - monday) / (7 * 864e5));
    const cols = col(days[days.length - 1].d) + 1, L = 26, T = 20, cell = Math.max(12, Math.min(16, Math.floor((W - L - 4) / cols) - 3)), gap = 3;
    let s = "", lastM = "";
    ["一", "二", "三", "四", "五"].forEach((w, i) => { s += `<text class="fy-ax" x="0" y="${T + i * (cell + gap) + cell - 2}">${w}</text>`; });
    days.forEach(p => {
      const wd = (new Date(p.d).getUTCDay() + 6) % 7; if (wd > 4) return;
      const c = col(p.d), x = L + c * (cell + gap), y = T + wd * (cell + gap);
      const redZero = p.v === 0 && p.emptyFlatRed;
      const tier = redZero ? 1 : heatTier(p.v);
      s += `<rect class="fy-cell ${tier ? (p.v > 0 || redZero ? "up" : "down") : "flat"} tier-${tier}" data-heat-tier="${tier}" style="--i:${c}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2"${tipAttr(`${p.d} ${fmt(p.v)}${p.extra ? " · " + p.extra : ""}`)}/>`;
      if (ym(p.d) !== lastM && wd <= 1) { lastM = ym(p.d); s += `<text class="fy-ax" x="${x}" y="10">${+p.d.slice(5, 7)}月</text>`; }
    });
    const w = L + cols * (cell + gap);
    return `<svg viewBox="0 0 ${w} ${T + 5 * (cell + gap)}" width="${w}" height="${T + 5 * (cell + gap)}" role="img">${s}</svg>`;
  }
  /** 横向条：rows [{label, v, note, cls}] */
  function hbars(W, H, { rows, fmt = (v) => String(v) }) {
    const L = Math.min(96, W * .26), R = Math.min(190, W * .38), rh = Math.min(26, (H - 8) / Math.max(1, rows.length)), max = Math.max(...rows.map((r) => Math.abs(r.v)), 1) * 1.18;
    let s = "";
    rows.forEach((r, i) => {
      const y = 4 + i * rh, w = (W - L - R) * Math.abs(r.v) / max;
      s += `<text class="fy-hl" x="${L - 8}" y="${y + rh / 2 + 4}" text-anchor="end">${esc(r.label.length > 8 ? r.label.slice(0, 8) + "…" : r.label)}</text>
        <rect class="fy-bar h ${r.cls || "pay"}" style="--i:${i}" x="${L}" y="${y + 3}" width="${Math.max(2, w).toFixed(1)}" height="${rh - 7}" rx="3"${tipAttr(`${r.label} · ${fmt(r.v)}${r.note ? " · " + r.note : ""}`)}/>
        <text class="fy-ax" x="${L + w + 6}" y="${y + rh / 2 + 4}">${esc(fmt(r.v))}</text>${r.note ? `<text class="fy-ax" x="${W - 2}" y="${y + rh / 2 + 4}" text-anchor="end">${esc(r.note)}</text>` : ""}`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${s}</svg>`;
  }

  // ── 悬停提示：所有图表元素用 data-tip，统一一个浮层 ──
  const tip = document.createElement("div");
  tip.className = "fy-tip"; tip.hidden = true;
  root.appendChild(tip);
  let tipFrame = null, tipTarget = null, tipRequest = null, tipWidth = 0, tipHeight = 0;
  function hideTip() {
    if (tipFrame !== null) cancelAnimationFrame(tipFrame);
    tipFrame = tipTarget = tipRequest = null;
    if (!tip.hidden) tip.hidden = true;
  }
  function positionTip() {
    tipFrame = null;
    const { point, clientX, clientY } = tipRequest;
    if (!visible() || !root.contains(point)) { hideTip(); return; }
    const r = root.getBoundingClientRect();
    const anchor = clientX == null ? point.getBoundingClientRect() : null;
    if (tipTarget !== point) {
      tipTarget = point;
      tip.textContent = point.dataset.tip;
      tip.hidden = false;
      tipWidth = tip.offsetWidth;
      tipHeight = tip.offsetHeight;
    }
    const x = (clientX ?? (anchor.left + anchor.width / 2)) - r.left;
    const y = (clientY ?? anchor.top) - r.top;
    const left = Math.max(0, Math.min(x + 12, r.width - tipWidth - 8));
    tip.style.transform = `translate(${left}px, ${Math.max(0, y - tipHeight - 10)}px)`;
  }
  function showTip(e) {
    const point = e.target.closest?.("[data-tip]");
    if (!point) { hideTip(); return; }
    tipRequest = { point, clientX: e.clientX, clientY: e.clientY };
    if (tipFrame === null) tipFrame = requestAnimationFrame(positionTip);
  }
  root.addEventListener("mousemove", showTip);
  root.addEventListener("click", showTip);
  root.addEventListener("focusin", e => {
    const point = e.target.closest?.(".fy-chart [data-tip]");
    if (point && point.getAttribute("tabindex") !== "0") {
      point.closest("svg").querySelector('[data-tip][tabindex="0"]')?.setAttribute("tabindex", "-1");
      point.setAttribute("tabindex", "0");
    }
    showTip(e);
  });
  root.addEventListener("focusout", hideTip);
  root.addEventListener("mouseleave", hideTip);
  root.addEventListener("keydown", e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { hideTip(); return; }
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const tab = e.target.closest?.(".fy-seg [role=tab], .fy-chips [role=tab]");
    const point = e.target.closest?.(".fy-chart [data-tip]");
    if (!tab && !point) return;
    const items = tab ? [...tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]')]
      : [...point.closest("svg").querySelectorAll("[data-tip]")];
    const index = items.indexOf(tab || point);
    const next = items[e.key === "Home" ? 0 : e.key === "End" ? items.length - 1
      : (index + (e.key === "ArrowLeft" ? -1 : 1) + items.length) % items.length];
    e.preventDefault();
    if (tab) { next.click(); return; }
    point.setAttribute("tabindex", "-1");
    next.setAttribute("tabindex", "0");
    next.focus({ preventScroll: true });
  });

  // ── 数据 ──
  let S = null, loading = false, error = "";
  let M = { revision: 0, trades: {}, days: {} }, manualReady = false, manualError = "", saving = false;
  // 接口对象的键顺序可能变化，数组顺序则直接影响视图。
  let lastSnapshot = "";
  const snapshot = () => JSON.stringify([S, M, error, manualReady, manualError], (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  const REFRESH_MS = 60000;
  let refreshTimer = null, refreshDeferred = false, refreshConfirm = false, readGeneration = 0;
  const MANUAL_API = "/api/annual/svc/freedom/manual";
  const validManual = (doc) => doc?.schemaVersion === 1 && Number.isSafeInteger(doc.revision) && doc.revision >= 0 && [doc.trades, doc.days].every((v) => v && typeof v === "object" && !Array.isArray(v));
  const visible = () => !root.hidden && !document.hidden;
  const isEditable = (el) => !!el && (el.matches?.("input, textarea, select") || !!el.closest?.("[contenteditable]:not([contenteditable=false])"));
  function editing() {
    const active = document.activeElement;
    if (saving || (root.contains(active) && !active.closest?.("[data-fuyao-review]") && isEditable(active))) return true;
    return [...root.querySelectorAll("form[data-manual-kind] input, form[data-manual-kind] textarea, form[data-manual-kind] select")].some((field) => {
      if (field.type === "checkbox" || field.type === "radio") return field.checked !== field.defaultChecked;
      if (field.tagName === "SELECT") return field.value !== ([...field.options].find(option => option.defaultSelected)?.value ?? field.options[0]?.value ?? "");
      return field.value !== field.defaultValue;
    });
  }
  function refreshStatus() {
    const node = root.querySelector("[data-refresh-status]");
    const confirm = root.querySelector("[data-refresh-confirm]");
    const panel = root.querySelector("#fy-board-panel");
    const top = panel?.getBoundingClientRect().top;
    if (confirm) confirm.hidden = !refreshConfirm || saving || loading;
    if (!node) return;
    const note = refreshDeferred ? "正在编辑或有未保存的复盘；保存或还原输入后自动刷新。" : loading ? "正在读取最新扶摇数据…" : "";
    node.textContent = [error && `刷新未完成：${error}`, manualError, note].filter(Boolean).join(" ");
    node.hidden = !node.textContent;
    // 状态行会在后台请求开始和结束时改变高度，视口已在下方时同步抵消。
    if (top < 0) {
      const delta = panel.getBoundingClientRect().top - top;
      if (delta) window.scrollBy(0, delta);
    }
  }
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = visible() ? setTimeout(load, REFRESH_MS) : null;
  }
  // 手动刷新是用户明确动作：有草稿时先确认；自动刷新仍按 editing() 延后。
  function manualRefresh() {
    if (saving || loading) return;
    if (S && editing()) { refreshConfirm = true; refreshStatus(); return; }
    refreshConfirm = false;
    load();
  }
  function cancelManualRefresh() {
    refreshConfirm = false;
    refreshStatus();
  }
  function discardDraftAndRefresh() {
    if (saving || loading) return;
    refreshConfirm = false;
    // 先按已保存版本重绘，明确丢弃表单里的未保存输入，再读取最新 S 与 manual revision。
    render();
    load();
  }
  function renderRefreshed() {
    // 非编辑控件也可能正由键盘操作；重绘后按稳定属性恢复焦点，不跳到别的行。
    const active = document.activeElement;
    const focus = root.contains(active) ? { tag: active.tagName, data: Object.entries(active.dataset), href: active.getAttribute("href"), text: active.textContent, source: active.matches(".fy-src summary") } : null;
    const row = [...root.querySelectorAll("tr[data-trade]")].find(el => {
      const rect = el.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight;
    });
    const editor = root.querySelector("[data-day-editor]");
    const anchor = editor && editor.getBoundingClientRect().bottom > 0 && editor.getBoundingClientRect().top < window.innerHeight
      ? "[data-day-editor]" : row ? tradeSelector(row.dataset.trade) : null;
    renderAt(anchor);
    if (focus && !root.contains(active)) {
      const matches = [...root.querySelectorAll(focus.source ? ".fy-src summary" : focus.tag)].filter(el => focus.source || (focus.data.length ? focus.data.every(([key, value]) => el.dataset[key] === value) : focus.href ? el.getAttribute("href") === focus.href : el.textContent === focus.text));
      if (matches.length === 1) matches[0].focus({ preventScroll: true });
    }
  }
  async function readJsonSafe(resp) {
    try { return await resp.json(); } catch (_) { return null; }
  }
  async function load() {
    if (loading || saving) return;
    if (S && editing()) { refreshDeferred = true; refreshStatus(); scheduleRefresh(); return; }
    refreshConfirm = false;
    loading = true; refreshDeferred = false;
    const generation = readGeneration;
    if (!S) render(); else refreshStatus();
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch("/api/freedom", { headers: { "X-CEO-Hub": "1" }, cache: "no-store", signal: controller.signal });
      const r = await readJsonSafe(response);
      if (!response.ok || !r || (!r.ok && !r.book)) throw new Error(r?.error || `数据服务异常（HTTP ${response.status}）`);
      let nextManual = null, nextManualError = "";
      try {
        const mr = await fetch(MANUAL_API, { headers: { "X-CEO-Hub": "1" }, cache: "no-store", signal: controller.signal });
        if (!mr.ok) throw new Error("手填服务尚未就绪");
        const doc = await readJsonSafe(mr);
        if (!validManual(doc)) throw new Error("手填服务返回格式不完整");
        nextManual = doc;
      } catch (_) { nextManualError = "手填服务尚未接通；输入框已保留，接通后可保存。"; }
      // 保存与用户输入可能发生在请求途中；旧响应不能覆盖新版本或正在输入的内容。
      if (generation !== readGeneration) return;
      if (S && editing()) { refreshDeferred = true; return; }
      S = r; error = r.ok ? "" : r.error || "数据服务尚未就绪，暂保留已返回的数据。"; manualReady = !!nextManual; manualError = nextManualError;
      if (nextManual) M = nextManual;
      const signature = snapshot();
      if (signature === lastSnapshot) return;
      renderRefreshed();
      lastSnapshot = signature;
    } catch (e) {
      if (generation === readGeneration) error = /^(127\.0\.0\.1|localhost|100\.)/.test(location.hostname) ? e.name === "AbortError" ? "读取超时，稍后自动重试。" : String(e.message || e) : "扶摇只在天枢（NAS 或本机）里打开时显示，公开看板不含个人财务数据。";
    } finally {
      clearTimeout(timeout); loading = false;
      if (!S) render();
      refreshStatus(); scheduleRefresh();
    }
  }

  // ── 板块一：工资与收入 ──
  function payBoard() {
    const years = S.book?.salary || [], inc = S.book?.income || { rows: [] };
    if (!years.length) return `<div class="fy-empty">工资表还没导出</div>`;
    const y = years.find((x) => x.year === pref.year) || years[years.length - 1];
    const cur = years[years.length - 1], prev = years.find((x) => x.year === cur.year - 1);
    const ytd = sum(cur.months.map((m) => m.net)) + (cur.bonus?.net || 0);
    const prevSame = prev ? sum(prev.months.slice(0, cur.paidMonths).map((m) => m.net)) : null;
    // 原表「收入分析」的合计行不等于逐年相加（10-29 核对：公式只覆盖部分年份），这里一律按逐年相加
    const allTotal = completeSum(inc.rows.map((r) => r.netTotal));
    const grossTotal = completeSum(inc.rows.map((r) => r.grossTotal));
    const fundAll = sum(inc.rows.map((r) => r.fund));
    const netAll = sum(inc.rows.map((r) => r.net));
    const rows = inc.rows;
    const head = `<div class="fy-kpis">
      ${kpi(`${cur.year} 年税后累计`, ytd, "money", `${cur.paidMonths} 个月${prevSame ? ` · 同期 ${spct(ytd / prevSame - 1, 1)}` : ""}`)}
      ${kpi(`${cur.year} 年月均税后`, cur.avgNet, "money", prev?.avgNet ? `上年 ${money(prev.avgNet)}` : "")}
      ${kpi("历年税前总收入", grossTotal, "money", fin(grossTotal) ? "税前工资 + 公积金" : "税前口径待完整导出")}
      ${kpi("历年税后总收入", allTotal, "money", fin(allTotal) ? "税后工资 + 公积金" : "税后口径待完整导出")}
      ${kpi("历年公积金", fundAll, "money", `${rows[0]?.year ?? ""}–${rows[rows.length - 1]?.year ?? ""} · 单列，已计入两项总收入`)}</div>`;
    const yearChart = chart((W, H) => bars(W, H, {
      labels: rows.map((r) => String(r.year)), stacked: true,
      series: [{ label: "税后工资", cls: "pay", values: rows.map((r) => r.net) }, { label: "公积金", cls: "fund", values: rows.map((r) => r.fund) }],
      line: { label: "每月收入", values: rows.map((r) => r.totalMonthly), right: true },
    }), 260);
    const mix = fin(allTotal) ? chart((W, H) => donut(W, H, { parts: [{ label: "税后工资", v: netAll, cls: "pay" }, { label: "公积金", v: fundAll, cls: "fund" }],
      center: money(allTotal), sub: "税后工资 + 公积金" }), 260) : `<div class="fy-empty">税后总收入口径待完整导出</div>`;
    const chips = `<div class="fy-chips" role="group" aria-label="工资年度">${years.map((x) => `<button data-year="${esc(x.year)}" aria-pressed="${x.year === y.year}">${esc(x.year)}</button>`).join("")}</div>`;
    const monthChart = chart((W, H) => bars(W, H, {
      labels: MONTH.map((m) => m.replace("月", "")), every: W < 520 ? 2 : 1,
      series: [{ label: "税前", cls: "gross", values: y.months.map((m) => m.gross) }, { label: "税后", cls: "pay", values: y.months.map((m) => m.net) },
        { label: "公积金", cls: "fund", values: y.months.map((m) => fin(m.house) || fin(m.fundExtra) ? (m.house || 0) + (m.fundExtra || 0) : null) }],
    }), 330);
    const tr = (lab, m, cls = "") => `<tr class="${cls}"><td>${esc(lab)}</td><td>${money(m.gross)}</td><td class="fy-hide-s">${money(m.special)}</td><td>${money(m.tax)}</td><td><b>${money(m.net)}</b></td>
      <td class="fy-hide-s">${money(m.house)}</td><td class="fy-hide-s">${money(m.fundExtra)}</td></tr>`;
    const table = `<div class="fy-scroll"><table class="fy-table"><thead><tr><th>月份</th><th>税前</th><th class="fy-hide-s">专项扣除</th><th>个税</th><th>税后</th><th class="fy-hide-s">住房公积金</th><th class="fy-hide-s">补充公积金</th></tr></thead><tbody>
      ${y.months.map((m) => tr(MONTH[m.m - 1], m, fin(m.net) ? "" : "fy-dim")).join("")}
      ${y.bonus && fin(y.bonus.net) ? tr("奖金", { ...y.bonus, house: null, fundExtra: null }) : ""}
      ${y.total ? tr("合计", { ...y.total, house: sum(y.months.map((m) => m.house)) || null, fundExtra: sum(y.months.map((m) => m.fundExtra)) || null }, "fy-sum") : ""}</tbody></table></div>`;
    const incTable = `<div class="fy-scroll fy-desktop-table"><table class="fy-table"><thead><tr><th>年份</th><th>税后工资</th><th>平均月薪</th><th>涨幅</th><th class="fy-hide-s">公积金</th><th>税前总收入</th><th>税后总收入</th><th>每月收入</th><th>涨幅</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.year)}</td><td>${money(r.net)}</td><td>${money(r.avgMonthly)}</td><td class="${tone(r.netGrowth)}">${spct(r.netGrowth, 1)}</td>
        <td class="fy-hide-s">${money(r.fund)}</td><td>${money(r.grossTotal)}</td><td><b>${money(r.netTotal)}</b></td><td>${money(r.totalMonthly)}</td><td class="${tone(r.totalGrowth)}">${spct(r.totalGrowth, 1)}</td></tr>`).join("")}
      ${rows.length ? `<tr class="fy-sum"><td>合计</td><td>${money(netAll)}</td><td>—</td><td>—</td><td class="fy-hide-s">${money(fundAll)}</td><td>${money(grossTotal)}</td><td><b>${money(allTotal)}</b></td><td>—</td><td>—</td></tr>` : ""}
      </tbody></table></div><div class="fy-mobile-list">${rows.slice().reverse().map((r) => `<article class="fy-record"><div class="fy-record-head"><b>${esc(r.year)} 年</b><span>两项总收入均含公积金</span></div>${fields([["税前总收入", money(r.grossTotal)], ["税后总收入", money(r.netTotal)]])}<details><summary>工资、月均与公积金</summary>${fields([["税后工资", money(r.net)], ["平均月薪", money(r.avgMonthly)], ["工资涨幅", spct(r.netGrowth, 1), tone(r.netGrowth)], ["公积金", money(r.fund)], ["每月收入", money(r.totalMonthly)], ["收入涨幅", spct(r.totalGrowth, 1), tone(r.totalGrowth)]])}</details></article>`).join("")}</div>`;
    return `${head}
      <div class="fy-grid g21"><article class="panel"><h3>历年收入 <small>左轴：年度金额 · 右轴：每月金额</small></h3>${legend([["pay", "税后工资"], ["fund", "公积金"], ["line", "每月收入 · 右轴"]])}${yearChart}</article>
        <article class="panel"><h3>税后收入构成 <small>${esc(rows[0]?.year)} 年以来</small></h3>${mix}</article></div>
      <article class="panel"><div class="fy-ph"><h3>月度工资 <small>${esc(y.year)} 年 · 已发 ${esc(y.paidMonths)} 个月${fin(y.avgNet) ? ` · 月均税后 ${money(y.avgNet)}` : ""}</small></h3>${chips}</div>
        ${legend([["gross", "税前工资"], ["pay", "税后工资"], ["fund", "公积金"]])}<div class="fy-grid g11">${monthChart}${table}</div></article>
      <article class="panel"><h3>收入分析 <small>来自原表「收入分析」，合计按逐年相加</small></h3>${incTable}</article>`;
  }

  // ── 板块二：股票 ──
  const STOCK = [{ id: "mode", label: "新模式" }, { id: "trades", label: "交易统计" }, { id: "capital", label: "资金统计" }, { id: "ledger", label: "交割单" }, { id: "history", label: "历史统计" }];
  // 新模式和交易统计共享账本，只有新模式使用日期下界。
  const MODE_START = "2026-11-23";
  const PERF_PERIODS = [
    { id: "day", label: "日", title: "日度表现", axis: "当日盈亏比例", pos: "仓位", up: "当日盈利", down: "当日亏损", line: "仓位 · 右轴", sLabel: "当日盈亏", lLabel: "仓位" },
    { id: "week", label: "周", title: "周度表现", axis: "当周盈亏比例", pos: "平均仓位", up: "当周盈利", down: "当周亏损", line: "平均仓位 · 右轴", sLabel: "当周盈亏", lLabel: "平均仓位" },
    { id: "month", label: "月", title: "月度表现", axis: "当月盈亏比例", pos: "平均仓位", up: "当月盈利", down: "当月亏损", line: "平均仓位 · 右轴", sLabel: "当月盈亏", lLabel: "平均仓位" },
    { id: "year", label: "年", title: "年度表现", axis: "当年盈亏比例", pos: "平均仓位", up: "当年盈利", down: "当年亏损", line: "平均仓位 · 右轴", sLabel: "当年盈亏", lLabel: "平均仓位" },
  ];
  const newTradeState = () => ({ q: "", side: "all", sort: "new", page: 0, open: null, day: null, perfPeriod: "day", perfPage: 0, scorePage: 0 });
  const tstates = { trades: newTradeState(), mode: newTradeState() };
  let tstate = tstates.trades;
  const lstate = { q: "", op: "all", month: "", page: 0 };
  const cstate = { range: mobile() ? "30" : "90", year: "" };

  // 原表颜色承担复盘评价含义；红绿数值与评价填色分开保留。
  const fillColor = (fill) => ["red", "green"].includes(fill?.colorClass) ? fill.colorClass : "";
  const colorClass = (color) => color === "red" ? "fy-eval-red" : color === "green" ? "fy-eval-green" : "";
  const awaitingPnl = (t) => t.pnlStatus === "pending";
  const returnColor = (ret) => fin(ret) && ret !== 0 ? (ret > 0 ? "red" : "green") : "";
  // 原表模式训练：|收益|>5% 的名称格与盈利格填深色（FF5050 / 6AA343·70AD47），≤5% 填浅色（FF9999 / C5E0B4）
  const deepClass = (ret) => fin(ret) && Math.abs(ret) > .05 ? (ret > 0 ? " fy-deep-red" : " fy-deep-green") : "";
  const manualRecord = (kind, id) => M[kind]?.[id]?.sourceStatus === "stale" ? {} : M[kind]?.[id] || {};
  const boardPending = (value) => !String(value ?? "").trim() || /^(待补(?:充)?|待填(?:写)?|待核(?:对|实)?|未填)$/.test(String(value).trim());
  function boardCell(t) {
    if (!boardPending(t.board)) return esc(t.board);
    if (!t.id) return `<span title="源记录标识待核对后可补填">${esc(t.board || "待补")}</span>`;
    return `<form class="fy-board-editor" data-board-editor data-manual-kind="trade" data-manual-id="${esc(t.id)}"><div class="fy-board-controls"><input name="board" required maxlength="40" aria-label="${esc(t.name)}的板块" placeholder="补填板块" autocomplete="off"><button class="fy-save" type="submit" ${!manualReady || saving ? "disabled" : ""}>保存</button></div><p class="fy-form-feedback" role="status"></p></form>`;
  }
  // 总评 = 原表总结列加粗的红/蓝字（交易经验）：红字突出、蓝字一般；手填覆盖优先，清空恢复原表
  const reviewOf = (kind, id, source) => { const m = manualRecord(kind, id), text = m.review ?? source?.review?.text; return text ? { text, tone: m.reviewTone || source?.review?.tone || "blue" } : null; };
  const reviewHtml = (r) => r ? `<span class="fy-review${r.tone === "red" ? " red" : ""}" title="${esc(r.text)}">${esc(r.text)}</span>` : "";
  // 交易行右侧：个人总结（不加粗白字，发起人 10-31）；没有总结时才显示原表总评
  const tradeNoteHtml = (t) => { const text = manualRecord("trades", t.id).summary ?? t.summary; return text ? `<span class="fy-review fy-summary" title="${esc(text)}">${esc(text)}</span>` : reviewHtml(reviewOf("trades", t.id, t)); };
  // 发起人 11-04：总评下加「是否重要」勾选；勾选后明细里该日总评红色加粗，未勾选白色
  const reviewFields = (m, source) => `<label>总评<textarea name="review" rows="2" maxlength="2000" placeholder="交易经验；留空恢复原表">${esc(m.review ?? source?.review?.text ?? "")}</textarea></label><label class="fy-important"><input type="checkbox" name="important" value="1" ${(m.reviewTone || (source?.review && typeof source.review === "object" ? source.review.tone : "")) === "red" ? "checked" : ""}>重要<span>勾选后该日总评在明细里红色加粗</span></label>`;
  const staleNotice = (kind, id) => M[kind]?.[id]?.sourceStatus === "stale" ? `<p class="fy-warn">旧复盘待核对：${esc(M[kind][id].sourceError || "原表记录已变化，请核对后重新保存")}</p>` : "";
  const evaluation = (t, key) => {
    if (key === "position") return evaluation(t, "pnl");
    const m = manualRecord("trades", t.id), actualKey = key;
    const pending = awaitingPnl(t);
    const neutralResult = pending || (t.pnlStatus === "confirmed" && t.ret === 0);
    if (key === "overall") {
      const color = returnColor(pending ? t.estimatedRet : t.ret);
      if (neutralResult || color) return color;
    }
    if (Object.prototype.hasOwnProperty.call(m, actualKey)) return m[actualKey] || "";
    return fillColor(t.evaluations?.[key]?.fill) || (key === "overall" ? fillColor(t.nameFill) : key === "pnl" && !neutralResult ? fillColor(t.returnFill) : "");
  };
  const dayValue = (source) => {
    const m = manualRecord("days", source.d), { score100, ...overrides } = m, day = { ...source, ...overrides };
    if ((fin(m.right) || fin(m.wrong)) && Object.prototype.hasOwnProperty.call(m, "score100")) { day.score100 = fin(score100) ? score100 : null; day.scoreSource = "manual"; day.scoreStatus = fin(score100) ? "verified" : "no-operations"; }
    return day;
  };
  const scoreLabel = (d) => fin(d?.score100) ? `${d.score100} 分${d.scoreStatus === "inconsistent" ? " · 待核对" : d.scoreStatus === "source-only" ? " · 原表保留，次数待补" : ""}` : d?.scoreStatus === "no-operations" ? "当日无操作，不评分" : "评分待补";
  const manualButton = (sourceInvalid = false) => `<button class="fy-save" type="submit" ${!manualReady || saving || sourceInvalid ? "disabled" : ""}>${saving ? "保存中…" : "保存复盘"}</button><small>${sourceInvalid ? "源记录待核对后可保存" : manualReady ? "保存到天枢 · 原表静止后自动回写" : "待手填服务接通"}</small>`;
  function tradeEditor(t) {
    const manual = manualRecord("trades", t.id);
    const colorSelect = (key, label) => `<label>${label}<select name="${key}"><option value="">沿用原表</option><option value="red" ${manual[key] === "red" ? "selected" : ""}>红色评价</option><option value="green" ${manual[key] === "green" ? "selected" : ""}>绿色评价</option></select></label>`;
    return `<form class="fy-manual" data-manual-kind="trade" data-manual-id="${esc(t.id || "")}"><div class="fy-manual-head"><b>手动复盘</b><span>自动项已按原表与规则填入</span></div>${staleNotice("trades", t.id)}<div class="fy-form-grid">${colorSelect("buy", "买入评价")}${colorSelect("sell", "卖出评价")}${colorSelect("pnl", "盈亏评价")}</div><p class="fy-form-note">仓位百分比仅显示数值；整体填色按平仓盈亏自动判断。未平仓不推测结果。</p><label>个人总结<textarea name="summary" rows="3" maxlength="2000" placeholder="填写这笔交易的复盘总结；留空恢复原表">${esc(manual.summary ?? t.summary ?? "")}</textarea></label><div class="fy-form-actions">${manualButton(!t.id)}</div><p class="fy-form-feedback" role="status"></p></form>`;
  }
  function strongOf(date, dayObj, tradeObj) {
    const auto = String(S?.kplStrong?.[date] ?? "").trim();
    if (auto) return { text: auto, source: "kpl" };
    const text = String(manualRecord("days", date).strong ?? dayObj?.strong ?? tradeObj?.strong ?? "").trim();
    return { text, source: text ? "fallback" : "pending" };
  }
  function dayEditor(d, trade) {
    const strong = strongOf(d.d, d, trade);
    const autoField = `<div class="fy-auto-field"><div class="fy-auto-field-head"><span>当天最强</span><small>按开盘啦精选强度前 3 自动填入</small></div>
      <div class="fy-strong-auto">${esc(strong.text) || "等待开盘啦自动同步"}</div>
      ${strong.source === "fallback" ? "<small>沿用原记录 · 等待开盘啦同步</small>" : ""}</div>`;
    const m = manualRecord("days", d.d);
    return `<form class="fy-manual" data-manual-kind="day" data-manual-id="${esc(d.d)}"><div class="fy-manual-head"><b>当日复盘</b><span>操作 ${fin(d.operationCount) ? d.operationCount : "待补"} 只股票 · Excel 百分制</span></div>${staleNotice("days", d.d)}<div class="fy-form-grid"><label>做对只数<input name="right" type="number" min="0" step="1" value="${fin(m.right) ? m.right : ""}" placeholder="${fin(d.right) ? `原表 ${d.right}` : "待手填"}"></label><label>做错只数<input name="wrong" type="number" min="0" step="1" value="${fin(m.wrong) ? m.wrong : ""}" placeholder="${fin(d.wrong) ? `原表 ${d.wrong}` : "可由做对数推导"}"></label></div><p class="fy-form-note">得分 = 四舍五入（做对只数 ÷ 操作股票数 × 100）；做对与做错须合计等于当日买卖的不同股票数。仅填做对可自动推导做错；两项留空恢复原表。</p>${autoField}${reviewFields(m, d)}<div class="fy-form-actions">${manualButton(!fin(d.operationCount) || d.scoreStatus === "ambiguous")}</div><p class="fy-form-feedback" role="status"></p></form>`;
  }

  function weekMonday(iso) {
    const dt = new Date(`${iso}T00:00:00Z`);
    const offset = (dt.getUTCDay() + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - offset);
    return dt.toISOString().slice(0, 10);
  }
  function aggregatePerformance(capDays, dayBy, period) {
    if (period === "day") {
      return capDays.filter(d => d.confirmed !== false).map((d) => ({
        key: d.d,
        label: md(d.d),
        ret: window.CEO_FUYAO_RETURNS.daily(d),
        emptyFlatRed: window.CEO_FUYAO_RETURNS.emptyFlatRed(d),
        pos: fin(dayBy[d.d]?.totalPosition) ? dayBy[d.d].totalPosition : null,
      }));
    }
    const groups = new Map();
    const periodKey = date => period === "week" ? weekMonday(date) : period === "month" ? ym(date) : date.slice(0, 4);
    const seen = new Set(capDays.map(d => d.d));
    const missing = new Set(Object.keys(dayBy).filter(date => !seen.has(date)).map(periodKey));
    for (const d of capDays) {
      const key = periodKey(d.d);
      let g = groups.get(key);
      if (!g) {
        g = { key, returns: window.CEO_FUYAO_RETURNS.range(), pos: [], emptyFlatRed: !missing.has(key) };
        groups.set(key, g);
      }
      g.returns.add(d);
      g.emptyFlatRed &&= window.CEO_FUYAO_RETURNS.emptyFlatRed(d);
      if (d.confirmed === false) continue;
      g.firstDay ??= d.d;
      g.lastDay = d.d;
      if (fin(dayBy[d.d]?.totalPosition)) g.pos.push(dayBy[d.d].totalPosition);
    }
    return [...groups.values()].filter(g => g.firstDay).map((g) => ({
      key: g.key,
      firstDay: g.firstDay, lastDay: g.lastDay,
      label: period === "week" ? md(g.lastDay) : period === "month" ? g.key.slice(2).replace("-", ".") : `${g.key}年`,
      ret: g.returns.rate(), emptyFlatRed: g.emptyFlatRed,
      pos: g.pos.length ? mean(g.pos) : null,
    }));
  }

  // 每日操作评分：有评分日按原表百分制画蓝柱；已确认空仓无操作日画浅灰 50 分柱，持仓未评或待复盘日不充数。
  function buildScoreRows(dayStats, capDays) {
    const emptyCapDates = new Set((capDays || []).filter((d) => window.CEO_FUYAO_RETURNS.emptyFlatRed(d)).map((d) => d.d));
    const rows = [];
    for (const d of dayStats || []) {
      if (fin(d.score100)) {
        rows.push({ ...d, scoreValue: d.score100, emptyScore: false });
      } else if (emptyCapDates.has(d.d) || (d.scoreStatus === "no-operations" && fin(d.totalPosition) && d.totalPosition <= 1e-4)) {
        rows.push({ ...d, scoreValue: 50, emptyScore: true });
      }
    }
    return rows;
  }

  // 图表按从近到远分页，每页仍按时间正序阅读；只截取显示窗口，周期统计使用完整数据。
  function chartWindow(rows, pageKey, label) {
    const size = mobile() ? 10 : 20;
    const last = Math.max(0, Math.ceil(rows.length / size) - 1);
    const page = Math.min(tstate[pageKey], last);
    tstate[pageKey] = page;
    const end = rows.length - page * size;
    const visible = rows.slice(Math.max(0, end - size), end);
    const firstRow = visible[0], lastRow = visible.at(-1);
    const nav = last ? `<nav class="fy-pager" aria-label="${esc(label)}日期范围"><button data-chart-page="${pageKey}" data-offset="${page + 1}" ${page === last ? "disabled" : ""}>更早</button><span>${esc(firstRow.firstDay || firstRow.key || firstRow.d)} 至 ${esc(lastRow.lastDay || lastRow.key || lastRow.d)}</span><button data-chart-page="${pageKey}" data-offset="${page - 1}" ${page === 0 ? "disabled" : ""}>更新</button></nav>` : "";
    return { visible, nav };
  }

  function tradesView(scope = "trades") {
    const asOf = S.book?.asOf;
    const inScope = ({ d }) => !!d && (!asOf || d <= asOf) && (scope !== "mode" || d >= MODE_START);
    const all = (S.book?.trades?.rows || []).filter(inScope).map((t) => ({
      ...t, ret: awaitingPnl(t) ? null : t.ret, board: manualRecord("trades", t.id).board ?? t.board,
    }));
    const notes = (S.book?.trades?.notes || []).filter(inScope);
    const dayStats = (S.book?.trades?.days || []).filter(inScope).map(dayValue).sort((a, b) => a.d.localeCompare(b.d));
    // 新模式与交易统计使用完全一致的表式（均包含原年度计划交易周期/累计/逐日/市场三项面板）
    const annualHost = `<div class="fy-annual-trading" data-annual-trading></div>`;
    const dayBy = Object.fromEntries(dayStats.map((d) => [d.d, d]));
    const legacyStrong = new Map();
    for (const t of all) {
      if (t.strong && !legacyStrong.has(t.d)) legacyStrong.set(t.d, t);
    }
    const capDays = (S.book?.capital?.days || []).filter((d) => inScope(d) && (typeof d.confirmed === "boolean"
      || (fin(d.ret) && d.ret !== 0) || (fin(d.pnl) && d.pnl !== 0) || fin(dayBy[d.d]?.totalPosition))
    ).sort((a, b) => a.d.localeCompare(b.d));
    if (!all.length && !dayStats.length && !capDays.length) return `<div class="fy-empty">${scope === "mode" ? `新模式（${MODE_START} 起）暂无交易记录` : "模式训练还没导出"}</div>${annualHost}`;
    const sg = all.filter((t) => fin(t.ret)), win = sg.filter((t) => t.ret > 0), loss = sg.filter((t) => t.ret < 0);
    const avgWin = mean(win.map((t) => t.ret)), avgLoss = mean(loss.map((t) => t.ret));
    const allDates = [...new Set([...all.map((t) => t.d), ...dayStats.map((d) => d.d)])].filter(Boolean);
    const months = [...new Set(allDates.map((d) => ym(d)))].filter(Boolean).sort();
    const head = `<div class="fy-kpis">
      ${kpi("交易笔数", all.length, "int", `${months.length} 个月 · ${allDates.length} 个记录日${scope === "mode" ? ` · ${md(MODE_START)} 起` : ""}`)}
      ${kpi("胜率", sg.length ? win.length / sg.length : null, "pct", `${win.length} 胜 ${loss.length} 负${all.length - sg.length ? ` · ${all.length - sg.length} 笔未判` : ""}`)}
      ${kpi("平均每笔", mean(sg.map((t) => t.ret)), "spct", "按单笔收益率", "tone")}
      ${kpi("盈亏比", avgWin && avgLoss ? avgWin / -avgLoss : null, "n2", `均盈 ${spct(avgWin)} · 均亏 ${spct(avgLoss)}`)}
      ${kpi("平均仓位", mean(all.map((t) => t.pos)), "pct", "单笔占总资金")}</div>`;
    // 两页的表现柱使用相同的原表收益口径，仓位折线保持按记录日平均。
    const perfMeta = PERF_PERIODS.find((p) => p.id === tstate.perfPeriod) || PERF_PERIODS[0];
    const { visible: perfPts, nav: perfNav } = chartWindow(aggregatePerformance(capDays, dayBy, perfMeta.id), "perfPage", perfMeta.title);
    const perfChips = `<div class="fy-chips" role="tablist" aria-label="表现周期切换">${PERF_PERIODS.map((p) => `<button type="button" id="fy-perf-${p.id}" role="tab" aria-controls="fy-perf-panel" tabindex="${perfMeta.id === p.id ? 0 : -1}" data-tperf="${p.id}" aria-selected="${perfMeta.id === p.id}">${p.label}</button>`).join("")}</div>`;
    const mChart = perfPts.length ? chart((W, H) => bars(W, H, {
      labels: perfPts.map((x) => x.label), every: Math.max(1, Math.ceil(perfPts.length / (W / 46))),
      series: [{ label: perfMeta.sLabel, cls: (v) => v >= 0 ? "up" : "down", values: perfPts.map((x) => x.ret), emptyFlatRed: perfPts.map(x => x.emptyFlatRed) }], fmt: (v, d) => spct(v, d ?? 1),
      line: { label: perfMeta.lLabel, values: perfPts.map((x) => x.pos), right: true, max: 1 }, lineFmt: (v) => pct(v, 0),
      pointTips: perfPts.map((x) => `${x.firstDay && x.firstDay !== x.lastDay ? x.firstDay + " 至 " : ""}${x.lastDay || x.key} · ${perfMeta.sLabel} ${spct(x.ret)}${x.emptyFlatRed ? " · 空仓零盈亏" : ""} · ${perfMeta.pos} ${pct(x.pos)}`),
    }), 240) : `<div class="fy-empty">暂无表现数据</div>`;
    const bins = [-.1, -.07, -.05, -.03, -.01, 0, .01, .03, .05, .07, .1];
    const hist = bins.slice(0, -1).map((lo, i) => ({ lo, hi: bins[i + 1], n: sg.filter((t) => (i === 0 ? t.ret < bins[1] : i === bins.length - 2 ? t.ret >= lo : t.ret >= lo && t.ret < bins[i + 1])).length }));
    const hChart = sg.length ? chart((W, H) => bars(W, H, {
      labels: hist.map((b, i) => i === 0 ? "≤-7" : i === hist.length - 1 ? "≥7" : `${(b.lo * 100).toFixed(0)}~${(b.hi * 100).toFixed(0)}`), every: W < 420 ? 2 : 1,
      series: [{ label: "笔数", cls: (v, i) => hist[i].lo >= 0 ? "up" : "down", values: hist.map((b) => b.n) }],
      fmt: (v) => fin(v) ? String(Math.round(v)) : "—",
      barLabelFmt: (v) => fin(v) && v > 0 ? `${Math.round(v)}笔` : "",
      noTip: true,
    }), 240) : `<div class="fy-empty">暂无已平仓收益样本</div>`;
    const boards = Object.entries(all.reduce((o, t) => { const k = (t.board || "未填").split(/[、,，/]/)[0].trim() || "未填"; (o[k] ||= []).push(t); return o; }, Object.create(null)))
      .map(([label, trades]) => {
        const settled = trades.filter((t) => fin(t.ret));
        const winRate = settled.length ? settled.filter((t) => t.ret > 0).length / settled.length : null;
        return { label, v: trades.length, winRate, avgReturn: mean(settled.map((t) => t.ret)) };
      })
      .sort((a, b) => b.v - a.v).slice(0, 10);
    const bChart = boards.length ? chart((W, H) => hbars(W, H, {
      rows: boards.map((b) => ({
        label: b.label, v: b.v, note: `胜率 ${pct(b.winRate, 0)} · 均 ${spct(b.avgReturn, 1)}`,
        cls: fin(b.avgReturn) ? (b.avgReturn >= 0 ? "up" : "down") : "",
      })),
      fmt: (v) => v + " 笔",
    }), 300) : `<div class="fy-empty">暂无新开板块记录</div>`;
    // Excel 按日以做对只数 / 当日买卖的不同股票数计百分制；空仓无操作日以浅灰 50 分柱标示，固定每日宽度，多日横向滑动，柱顶直标分数。
    const allScored = buildScoreRows(dayStats, capDays);
    const ratedCount = allScored.filter((d) => !d.emptyScore).length;
    const emptyScoreCount = allScored.length - ratedCount;
    const sChart = chart((W, H) => bars(W, H, {
      labels: allScored.map((d) => md(d.d)),
      series: [{ label: "当日评分", cls: (_v, i) => allScored[i]?.emptyScore ? "empty-score" : "pay", values: allScored.map((d) => d.scoreValue) }],
      fmt: (v) => fin(v) ? `${Math.round(v)} 分` : "—",
      barLabelFmt: (v) => fin(v) ? `${Math.round(v)}分` : "",
      noTip: true,
      dayWidth: 44,
    }), 300, "fy-scroll-x");
    // 明细：筛选 + 分页；每天的「模式内最佳机会」笔记作为分隔行
    const q = tstate.q.trim();
    let list = all.filter((t) => (!q || t.code.includes(q) || t.name.includes(q) || (t.board || "").includes(q)) && (tstate.side === "all" || (tstate.side === "win" ? t.ret > 0 : t.ret < 0)));
    list = list.slice().sort(tstate.sort === "new" ? (a, b) => (b.d || "").localeCompare(a.d || "") || (b.no || 0) - (a.no || 0) : tstate.sort === "hi" ? (a, b) => (b.ret ?? -9) - (a.ret ?? -9) : (a, b) => (a.ret ?? 9) - (b.ret ?? 9));
    // 无新买入日总结按规则为空（发起人 10-30）：不显示「待填」类占位笔记
    const noteBy = notes.reduce((o, n) => (dayBy[n.d]?.noNewPosition && /待[填补]\s*$/.test(n.text) ? o : ((o[n.d] ||= []).push(n.text), o)), Object.create(null));
    // 无新开日（11-03 发起人）：没有新建仓、只操作存量持仓的交易日也占一行，沿用原表「无新开」口径；只在默认按日期、无筛选时显示
    const noNewDays = tstate.sort === "new" && !q && tstate.side === "all"
      ? dayStats.filter((d) => d.noNewPosition && !all.some((t) => t.d === d.d)) : [];
    const items = list.map((t) => ({ t })).concat(noNewDays.map((d) => ({ d })));
    if (tstate.sort === "new") items.sort((a, b) => (b.t?.d || b.d?.d || "").localeCompare(a.t?.d || a.d?.d || "") || ((b.t?.no || 0) - (a.t?.no || 0)));
    const per = mobile() ? 15 : 40, pages = Math.max(1, Math.ceil(items.length / per)); tstate.page = Math.min(tstate.page, pages - 1);
    const shown = items.slice(tstate.page * per, tstate.page * per + per);
    // 模式内最佳机会（11-04 发起人三次确认）：当天买入/持仓股涨停或当日涨幅超 10 个点时自动填股票名。
    // 整条与日头前面的「N只·对X/错Y」同色（--muted）、不加粗；写「无」时也是这个灰。
    // 只有当天真有命中，才把命中内容标红。needsReview 只进 title，不再影响颜色。
    const dayNoteHtml = (date) => {
      const best = dayBy[date]?.best;
      const notes = (noteBy[date] || []).map((x) => x.replace(/^\d{4}\s*/, ""));
      const rest = notes.filter((x) => !(best?.text && /模式内最佳机会/.test(x)));
      const hit = best?.status === "hit";
      const tip = best?.text ? `模式内最佳机会：${best.text}${best.needsReview ? "（与原表手填不一致，待复核）" : ""}` : "";
      return (best?.text ? `<span class="fy-day-note fy-day-best" title="${esc(tip)}"><span class="fy-day-best-label">模式内最佳机会：</span><span class="fy-day-best-value${hit ? " fy-best-hit" : ""}">${esc(best.text)}</span></span>` : "")
        + (rest.length ? `<span class="fy-day-note" title="${esc(rest.join("；"))}">${esc(rest.join("；"))}</span>` : "");
    };
    const dayHeader = (date) => {
      const day = dayBy[date];
      const note = dayNoteHtml(date);
      const { text } = strongOf(date, day, legacyStrong.get(date));
      const strongest = text ? `<span class="fy-day-strong" title="当天最强：${esc(text)}"><span class="fy-day-strong-label">最强：</span><span class="fy-day-strong-value">${esc(text)}</span></span>` : "";
      return `<tr class="fy-day"><td colspan="7"><div class="fy-day-head"><b>${esc(date)}</b>${day ? `<span class="fy-score" title="${esc(scoreLabel(day))}">${fin(day.score100) ? day.score100 + "分" : "待补"}</span><span class="fy-day-counts">${fin(day.operationCount) ? day.operationCount : "—"}只 · 对${fin(day.right) ? day.right : "—"}/错${fin(day.wrong) ? day.wrong : "—"}</span>` : `<span class="fy-day-counts">待导出</span>`}${note}${strongest}${day ? `<button data-day="${esc(date)}" aria-label="${esc(date)} 当日复盘">复盘</button>` : ""}</div></td><td class="fy-hide-s fy-review-cell">${reviewHtml(reviewOf("days", date, day))}</td></tr>`;
    };
    let lastD = "", body = "";
    shown.forEach((item, i) => {
      const { t, d } = item, date = t ? t.d : d.d;
      if (tstate.sort === "new" && date !== lastD) { lastD = date; body += dayHeader(date); }
      if (d) {  // 无新开日占位：不展开单笔复盘（当日复盘在每日复盘面板里）
        const ops = fin(d.operationCount) ? d.operationCount : null;
        body += `<tr class="fy-row fy-noop" style="--i:${i}"><td>${esc(md(d.d))}</td><td class="fy-noop-cell"><b>无新开</b><small>${ops ? `存量操作 ${ops} 只` : "当日无操作"}</small></td><td class="fy-hide-s">—</td><td class="fy-hide-m">—</td><td class="fy-hide-m">—</td><td class="fy-mut">—</td><td class="fy-hide-s fy-position">—</td><td class="fy-hide-s fy-review-cell">—</td></tr>`;
        return;
      }
      const pendingPnl = awaitingPnl(t);
      // 底色沿用估算方向，正式收益仍按待核状态留空。
      const displayReturn = pendingPnl ? t.estimatedRet : t.ret;
      const depth = deepClass(displayReturn);
      const pendingTitle = "清仓收益待交割核对" + (fin(t.estimatedRet) ? " · 估算 " + spct(t.estimatedRet) : "");
      const key = t.id || `${t.d}-${t.no}-${t.code}`;
      body += `<tr class="fy-row${tstate.open === key ? " open" : ""}" data-trade="${esc(key)}" style="--i:${i}"><td>${esc(md(t.d))}</td><td class="${colorClass(evaluation(t, "overall"))}${depth}"><b>${esc(t.name)}</b><small>${esc(t.code)}</small><div class="fy-board-mobile">${boardCell(t)}</div></td><td class="fy-hide-s">${boardCell(t)}</td>
        <td class="fy-hide-m ${colorClass(evaluation(t, "buy"))}">${esc(t.buy)}</td><td class="fy-hide-m ${colorClass(evaluation(t, "sell"))}">${esc(t.sell)}</td><td class="${tone(t.ret)} ${colorClass(returnColor(displayReturn))}${depth}"><b>${pendingPnl ? `<span class="fy-warn" title="${esc(pendingTitle)}">待核</span>` : fin(t.ret) ? spct(t.ret) : fin(t.raw) ? `${pct(t.raw, 2)}?` : "—"}</b></td><td class="fy-hide-s fy-position">${pct(t.pos, 2)}</td><td class="fy-hide-s fy-review-cell">${tradeNoteHtml(t)}</td></tr>`;
      if (tstate.open !== key) return;
      const pnlNote = pendingPnl ? `<p class="fy-warn">清仓收益待交割核对${fin(t.estimatedRet) ? " · 估算 " + spct(t.estimatedRet) : ""}</p>`
        : t.pnlStatus === "confirmed" && fin(t.netPnl) ? `<p><i>清仓净盈亏</i>${t.netPnl.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" })} 元</p>` : "";
      body += `<tr class="fy-detail"><td colspan="8"><div><div class="fy-evaluations">${[["buy", "买入", esc(t.buy) || "待补"], ["sell", "卖出", esc(t.sell) || "待补"], ["pnl", "盈亏评价", esc(t.evaluations?.pnl?.text) || "待补"], ["position", "仓位", pct(t.pos, 2)]].map(([k, l, v]) => `<span class="${k === "position" ? "fy-position" : colorClass(evaluation(t, k))}"><i>${l}</i>${v}</span>`).join("")}</div><p><i>当天最强</i>${esc(strongOf(t.d, dayBy[t.d], t).text) || "等待开盘啦自动同步"}</p>${t.mode ? `<p><i>模式总结</i>${esc(t.mode)}</p>` : ""}${pnlNote}${t.reconciliation ? `<p class="fy-warn">${esc(t.reconciliation)}</p>` : ""}${tradeEditor(t)}</div></td></tr>`;
    });
    const tools = `<div class="fy-tools"><input type="search" placeholder="代码 / 名称 / 板块" value="${esc(tstate.q)}" data-tq>
      <div class="fy-seg sm" role="group" aria-label="交易盈亏">${[["all", "全部"], ["win", "盈利"], ["loss", "亏损"]].map(([k, l]) => `<button data-tside="${k}" aria-pressed="${tstate.side === k}">${l}</button>`).join("")}</div>
      <div class="fy-seg sm" role="group" aria-label="交易排序">${[["new", "按日期"], ["hi", "收益高"], ["lo", "收益低"]].map(([k, l]) => `<button data-tsort="${k}" aria-pressed="${tstate.sort === k}">${l}</button>`).join("")}</div>
      <span class="fy-cnt">${list.length} 笔${noNewDays.length ? ` · ${noNewDays.length} 个无新开日` : ""}</span></div>`;
    const reviewDays = dayStats.slice().sort((a, b) => b.d.localeCompare(a.d));
    const selectedDay = reviewDays.find((d) => d.d === tstate.day) || reviewDays[0];
    const dayPanel = selectedDay ? `<article class="panel" data-day-editor><div class="fy-ph"><h3>每日复盘 <small>包含仅操作存量持仓的日期</small></h3><div class="fy-tools"><select data-review-day aria-label="选择复盘日期">${reviewDays.map((d) => `<option value="${esc(d.d)}" ${d.d === selectedDay.d ? "selected" : ""}>${esc(d.d)} · ${scoreLabel(d)}</option>`).join("")}</select></div></div><div class="fy-day-head"><b class="fy-score">${scoreLabel(selectedDay)}</b><span>操作 ${fin(selectedDay.operationCount) ? selectedDay.operationCount : "待补"} 只 · 对 ${fin(selectedDay.right) ? selectedDay.right : "待补"} / 错 ${fin(selectedDay.wrong) ? selectedDay.wrong : "待补"}</span>${fin(selectedDay.totalPosition) ? `<span>当日总仓位 ${pct(selectedDay.totalPosition, 0)}</span>` : ""}${selectedDay.noNewPosition ? `<span>无新开</span>` : ""}</div>${dayNoteHtml(selectedDay.d) ? `<p class="fy-chart-note">${dayNoteHtml(selectedDay.d)}</p>` : ""}${dayEditor(selectedDay, legacyStrong.get(selectedDay.d))}</article>` : "";
    return `${head}
      <div class="fy-grid g11"><article class="panel"><div class="fy-ph"><h3>${perfMeta.title} <small>左轴：${perfMeta.axis} · 右轴：${perfMeta.pos}</small></h3>${perfChips}</div><div id="fy-perf-panel" role="tabpanel" tabindex="0" aria-labelledby="fy-perf-${perfMeta.id}">${legend([["up", perfMeta.up], ["down", perfMeta.down], ["line", perfMeta.line]])}${perfNav}${mChart}<p class="hint">${perfMeta.id === "day" ? "日收益率取自原表当日记录。" : "期间收益率按累计盈亏除以原表调整后的期间本金计算。"} 缺少计算依据时显示“—”。</p></div></article>
        <article class="panel"><h3>单笔收益分布 <small>收益率区间（%）· 笔数</small></h3>${hChart}</article></div>
      <div class="fy-grid g11"><article class="panel"><h3>板块 TOP 10 <small>按笔数，色为平均收益方向</small></h3>${bChart}</article>
        <article class="panel"><h3>每日操作评分 <small>${ratedCount} 个已评分交易日${emptyScoreCount ? ` · ${emptyScoreCount} 个空仓日` : ""} · 百分制</small></h3><p class="fy-chart-note">做对只数 ÷ 操作股票数 × 100；空仓无操作日以浅灰 50 分柱标示，缺少判断的日期留待复盘。</p>${emptyScoreCount ? legend([["pay", "操作评分"], ["empty-score", "空仓日（50 分）"]]) : ""}${allScored.length ? sChart : `<div class="fy-empty">原表缺少做对 / 做错判断，暂不评分</div>`}</article></div>
      ${annualHost}${dayPanel}<article class="panel"><h3>交易明细 <small>点一行展开 · 填色保留原表评价</small></h3>${manualError ? `<p class="fy-warn">${esc(manualError)}</p>` : ""}${tools}
        ${pager(tstate.page, pages, "t", true)}<div class="fy-scroll"><table class="fy-table fy-trades"><thead><tr><th>日期</th><th>股票</th><th class="fy-hide-s">板块</th><th class="fy-hide-m">买入</th><th class="fy-hide-m">卖出</th><th>收益</th><th class="fy-hide-s">仓位</th><th class="fy-hide-s fy-review-cell">总评</th></tr></thead><tbody>${body || `<tr><td colspan="8" class="fy-empty">没有符合条件的交易</td></tr>`}</tbody></table></div>
        ${pager(tstate.page, pages, "t")}</article>`;
  }
  const pager = (p, n, k, top = false) => n <= 1 ? "" : `<nav class="fy-pager${top ? " fy-pager-top" : ""}" aria-label="${k === "t" ? "交易" : "交割单"}分页"><button data-page="${k}:0" ${p <= 0 ? "disabled" : ""}>首页</button><button data-page="${k}:${p - 1}" ${p <= 0 ? "disabled" : ""}>上一页</button><span>第 ${p + 1} / ${n} 页</span><button data-page="${k}:${p + 1}" ${p >= n - 1 ? "disabled" : ""}>下一页</button><button data-page="${k}:${n - 1}" ${p >= n - 1 ? "disabled" : ""}>末页</button></nav>`;

  function capitalView() {
    const c = S.book?.capital;
    if (!c?.days?.length) return `<div class="fy-empty">回本计划还没导出</div>`;
    const inScope = d => d.d && (!S.book.asOf || d.d <= S.book.asOf);
    const sourceDays = c.days.filter(inScope);
    const days = sourceDays.filter(d => d.confirmed !== false && fin(d.pnl)
      && (d.confirmed === true || d.pnl !== 0 || fin(d.actualEquity ?? d.cash)));
    if (!days.length) return `<div class="fy-empty">暂无已确认的资金实绩</div>`;
    const last = days[days.length - 1];
    const emptyDay = window.CEO_FUYAO_RETURNS.emptyFlatRed;
    const redDay = d => d.pnl > 0 || emptyDay(d);
    const tradeDays = (S.book.trades?.days || []).filter(inScope);
    const sourceDates = new Set(sourceDays.map(d => d.d));
    const missing = tradeDays.filter(t => !sourceDates.has(t.d));
    const allEmpty = (key, periodOf) => {
      const rows = sourceDays.filter(d => periodOf(d.d) === key);
      return rows.length > 0 && rows.every(emptyDay) && !missing.some(t => periodOf(t.d) === key);
    };
    const actualEquity = (d) => fin(d.actualEquity) ? d.actualEquity : d.cash;
    let peak = -Infinity, dd = 0;
    days.forEach((d) => { if (fin(d.cum)) { peak = Math.max(peak, d.cum); dd = Math.min(dd, d.cum - peak); } });
    const flows = sourceDays.filter(d => fin(d.flow) && d.flow !== 0);
    const periodPnl = rows => sum(rows.map(d => Math.round(d.pnl * 100))) / 100;
    const thisM = ym(last.d), mDays = days.filter((d) => ym(d.d) === thisM);
    const monthsInScope = (c.months || []).filter(inScope);
    const mPlan = monthsInScope.findLast(m => ym(m.d) === thisM);
    const monthRateOf = (rows, planRow) => {
      if (fin(planRow?.actual)) return planRow.actual;
      const acc = window.CEO_FUYAO_RETURNS?.range?.();
      if (!acc) return null;
      for (const r of rows) acc.add(r);
      return acc.rate();
    };
    const thisMActual = monthRateOf(mDays, mPlan);
    const winDays = days.filter(redDay).length, lossDays = days.filter((d) => d.pnl < 0).length;
    const head = `<div class="fy-kpis">
      ${kpi("实际总资产", actualEquity(last), "money", `${md(last.d)} · 原表实际资产口径`)}
      ${kpi("累计盈利", last.cum, "smoney", `${days.length} 个交易日 · 红 ${winDays} 亏 ${lossDays}`, "tone")}
      ${kpi("最大回撤", dd, "smoney", "按累计盈利从高点回落", "tone")}
      ${kpi(`${+thisM.slice(5)} 月盈亏`, periodPnl(mDays), "smoney", mPlan ? `计划 ${spct(mPlan.plan, 1)} · 实际 ${spct(thisMActual, 1)}` : `${mDays.length} 个交易日`, "tone", allEmpty(thisM, ym))}
      ${kpi("资金加减", sum(flows.map((d) => d.flow)), "smoney", `${flows.length} 次`)}</div>`;
    const eq = chart((W, H) => area(W, H, { pts: days.map((d) => ({ x: md(d.d), v: actualEquity(d) })), label: "实际总资产", second: { label: "累计盈利", pts: days.map((d) => ({ v: d.cum })) },
      markers: days.map((d, i) => fin(d.flow) && d.flow !== 0 ? { i, tip: `${d.d} 资金${d.flow > 0 ? "转入" : "转出"} ${money(Math.abs(d.flow))}${d.flowNote ? " · " + d.flowNote : ""}` } : null).filter(Boolean) }), 280);
    const recent = cstate.range === "all" ? days : days.slice(-Number(cstate.range));
    const daily = chart((W, H) => bars(W, H, { labels: recent.map((d) => md(d.d)), series: [{ label: "日盈亏", cls: (v) => v >= 0 ? "up" : "down", values: recent.map((d) => d.pnl), emptyFlatRed: recent.map(emptyDay) }], fmt: smoney }), 220);
    const rangeChips = `<div class="fy-chips" role="group" aria-label="收益时段">${[["30", "近 30 日"], ["90", "近 90 日"], ["all", "全部"]].map(([v, label]) => `<button data-daily-range="${v}" aria-pressed="${cstate.range === v}">${label}</button>`).join("")}</div>`;
    const heatYears = [...new Set(days.map((d) => d.d.slice(0, 4)))];
    const heatYear = heatYears.includes(cstate.year) ? cstate.year : heatYears[heatYears.length - 1];
    const heatDays = days.filter((d) => d.d.startsWith(heatYear));
    const heatChips = `<div class="fy-chips" role="group" aria-label="日历年度">${heatYears.map((y) => `<button data-heat-year="${esc(y)}" aria-pressed="${heatYear === y}">${esc(y)}</button>`).join("")}</div>`;
    const hm = chart((W) => heat(W, 0, { days: heatDays.map((d) => ({ d: d.d, v: window.CEO_FUYAO_RETURNS.daily(d), emptyFlatRed: emptyDay(d), extra: smoney(d.pnl) + (emptyDay(d) ? " · 空仓零盈亏" : "") })) }), 120, "fy-heat");
    const wk = (c.weeks || []).filter(inScope).slice(-26);
    const wChart = chart((W, H) => bars(W, H, { labels: wk.map((w) => md(w.d)), every: Math.ceil(wk.length / (W / 50)),
      series: [{ label: "计划", cls: "ghost", values: wk.map((w) => w.plan) }, { label: "实际", cls: (v) => v >= 0 ? "up" : "down", values: wk.map((w) => w.actual), emptyFlatRed: wk.map(w => allEmpty(weekMonday(w.d), weekMonday)) }], fmt: (v, d) => spct(v, d ?? 1) }), 300);
    const months = [...new Set(days.map((d) => ym(d.d)))];
    const mRows = months.map((m) => { const a = days.filter((d) => ym(d.d) === m), p = monthsInScope.findLast(x => ym(x.d) === m);
      return { m, n: a.length, pnl: periodPnl(a), end: actualEquity(a[a.length - 1]), plan: p?.plan, actual: monthRateOf(a, p), win: a.filter(redDay).length, emptyFlatRed: allEmpty(m, ym) }; }).reverse();
    const table = `<div class="fy-scroll"><table class="fy-table"><thead><tr><th>月份</th><th>交易日</th><th>盈亏</th><th class="fy-hide-s">红盘天数</th><th>月末实际资产</th><th class="fy-hide-s">计划</th><th>实际</th></tr></thead><tbody>
      ${mRows.map((r, i) => `<tr style="--i:${i}"><td>${esc(r.m)}</td><td>${r.n}</td><td class="${tone(r.pnl, r.emptyFlatRed)}"><b>${smoney(r.pnl)}</b></td><td class="fy-hide-s">${r.win}/${r.n}</td><td>${money(r.end)}</td><td class="fy-hide-s">${spct(r.plan, 1)}</td><td class="${tone(r.actual, r.emptyFlatRed)}">${spct(r.actual, 1)}</td></tr>`).join("")}</tbody></table></div>`;
    return `${head}
      <article class="panel"><h3>资产曲线 <small>${esc(days[0].d)} — ${esc(last.d)} · 原表实际资产</small></h3>${legend([["line", "实际总资产"], ["line alt", "累计盈利"], ["flow", "资金加减"]])}${eq}</article>
      <article class="panel"><div class="fy-ph"><h3>每日盈亏 <small>${esc(recent[0].d)} — ${esc(recent[recent.length - 1].d)} · ${recent.length} 个交易日</small></h3>${rangeChips}</div>${legend([["up", "红盘（含空仓零盈亏）"], ["down", "亏损"]])}${daily}</article>
      <article class="panel"><div class="fy-ph"><h3>每日盈亏日历 <small>${esc(heatYear)} 年 · 每列一周，周一至周五</small></h3>${heatChips}</div><p class="fy-chart-note">${esc(heatDays[0].d)} — ${esc(heatDays[heatDays.length - 1].d)} · 红盘含空仓零盈亏，亏损对应四档绿色</p>${hm}<div class="fy-calendar-foot">${heatLegend()}<span class="fy-scroll-hint">横滑查看 · 默认定位近期</span></div></article>
      <div class="fy-grid g11"><article class="panel"><h3>周度计划与实际 <small>近 ${wk.length} 周收益率</small></h3>${legend([["ghost", "计划"], ["up", "实际红盘"], ["down", "实际亏损"]])}${wChart}</article>
        <article class="panel"><h3>月度汇总 <small>来自「回本计划」</small></h3>${table}</article></div>`;
  }

  function ledgerView() {
    const L = S.ledger;
    if (!L?.rows?.length) return `<div class="fy-empty">NAS 上没有找到交割单完整版</div>`;
    const R = L.rows, trade = R.filter((r) => r[4] === "买入" || r[4] === "卖出");
    const buy = trade.filter((r) => r[4] === "买入"), sell = trade.filter((r) => r[4] === "卖出");
    const days = new Set(trade.map((r) => r[0])), codes = new Set(trade.map((r) => r[2]));
    const D = (r) => `${r[0].slice(0, 4)}-${r[0].slice(4, 6)}-${r[0].slice(6, 8)}`;
    const months = [...new Set(R.map((r) => r[0].slice(0, 6)))].sort();
    const head = `<div class="fy-kpis">
      ${kpi("成交记录", R.length, "int", `${D(R.reduce((a, b) => (a[0] < b[0] ? a : b)))} 起`)}
      ${kpi("交易日", days.size, "int", `${codes.size} 只股票`)}
      ${kpi("买入 / 卖出", buy.length, "int", `卖出 ${sell.length} 笔 · 其他 ${R.length - trade.length} 行`)}
      ${kpi("买入金额", sum(buy.map((r) => Math.abs(r[8]))), "money", "成交金额合计")}
      ${kpi("日均笔数", trade.length / (days.size || 1), "n1", "买卖合计")}</div>`;
    const mChart = chart((W, H) => bars(W, H, { labels: months.map((m) => m.slice(2, 4) + "." + m.slice(4)), every: Math.ceil(months.length / (W / 46)),
      series: [{ label: "买入", cls: "up", values: months.map((m) => sum(buy.filter((r) => r[0].startsWith(m)).map((r) => Math.abs(r[8])))) },
        { label: "卖出", cls: "down", values: months.map((m) => sum(sell.filter((r) => r[0].startsWith(m)).map((r) => Math.abs(r[8])))) }] }), 240);
    const top = Object.values(trade.reduce((o, r) => { (o[r[2]] ||= { code: r[2], name: r[3], n: 0, amt: 0 }); o[r[2]].n++; o[r[2]].amt += Math.abs(r[8]); return o; }, Object.create(null))).sort((a, b) => b.n - a.n).slice(0, 10);
    const tChart = chart((W, H) => hbars(W, H, { rows: top.map((t) => ({ label: t.name, v: t.n, note: money(t.amt), cls: "pay" })), fmt: (v) => v + " 笔" }), 280, "fy-ledger-frequency");
    const q = lstate.q.trim();
    const list = R.filter((r) => (!q || r[2].includes(q) || r[3].includes(q)) && (lstate.op === "all" || (lstate.op === "other" ? r[4] !== "买入" && r[4] !== "卖出" : r[4] === lstate.op)) && (!lstate.month || r[0].startsWith(lstate.month)))
      .sort((a, b) => (b[0] + b[1]).localeCompare(a[0] + a[1]));
    const per = mobile() ? 15 : 50, pages = Math.max(1, Math.ceil(list.length / per)); lstate.page = Math.min(lstate.page, pages - 1);
    const selectedRows = list.slice(lstate.page * per, lstate.page * per + per);
    const fmt2 = (v) => fin(v) ? v.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";
    const fmt0 = (v) => fin(v) ? Math.round(v).toLocaleString("zh-CN") : "—";
    const rows = selectedRows.map((r, i) => `<tr style="--i:${i}"><td>${esc(D(r))}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td><b>${esc(r[3])}</b></td>
      <td class="${r[4] === "买入" ? "fy-up" : r[4] === "卖出" ? "fy-down" : "fy-mut"}">${esc(r[4])}</td><td>${esc(r[5])}</td><td>${fmt0(r[6])}</td><td>${fin(r[7]) ? r[7].toFixed(3) : "—"}</td><td><b>${fmt2(r[8])}</b></td>
      <td>${r.length > 9 ? fmt0(r[9]) : "—"}</td><td>${r.length > 10 ? fmt0(r[10]) : "—"}</td><td>${r.length > 11 ? fmt2(r[11]) : "—"}</td><td>${r.length > 12 ? fmt2(r[12]) : "—"}</td><td>${r.length > 13 ? fmt2(r[13]) : "—"}</td><td>${r.length > 14 ? fmt2(r[14]) : "—"}</td></tr>`).join("");
    const mobileRows = `<div class="fy-mobile-list">${selectedRows.map((r) => `<article class="fy-record"><div class="fy-record-head"><b>${esc(r[3])}</b><span class="${r[4] === "买入" ? "fy-up" : r[4] === "卖出" ? "fy-down" : "fy-mut"}">${esc(r[4])}</span></div><div class="fy-record-meta">${esc(D(r))} · ${esc(r[1])}<span>${esc(r[2])}</span></div>${fields([["成交金额", fmt2(r[8])], ["成交数量", fmt0(r[6])], ...(r.length > 11 ? [["发生金额", fmt2(r[11])]] : [])])}<details><summary>均价、余额与税费</summary>${fields([["成交均价", fin(r[7]) ? r[7].toFixed(3) : "—"], ["摘要", esc(r[5]) || "—"], ...(r.length > 14 ? [["余额", fmt0(r[9])], ["股票余额", fmt0(r[10])], ["手续费", fmt2(r[12])], ["印花税", fmt2(r[13])], ["其他杂费", fmt2(r[14])]] : [])])}</details></article>`).join("") || `<div class="fy-empty">没有符合条件的记录</div>`}</div>`;
    const tools = `<div class="fy-tools"><input type="search" placeholder="代码 / 名称" value="${esc(lstate.q)}" data-lq>
      <div class="fy-seg sm" role="group" aria-label="交易类型">${[["all", "全部"], ["买入", "买入"], ["卖出", "卖出"], ["other", "其他"]].map(([k, l]) => `<button data-lop="${k}" aria-pressed="${lstate.op === k}">${l}</button>`).join("")}</div>
      <select data-lm><option value="">全部月份</option>${months.slice().reverse().map((m) => `<option value="${esc(m)}" ${lstate.month === m ? "selected" : ""}>${esc(m.slice(0, 4))}.${esc(m.slice(4))}</option>`).join("")}</select>
      <span class="fy-cnt">${list.length} 行</span></div>`;
    return `${head}
      <p class="fy-archive-link">原件已收录石渠 <a href="#agent:knowledge">查看原件 →</a></p>
      <div class="fy-grid g21"><article class="panel"><h3>月度成交额 <small>按月汇总成交金额</small></h3>${legend([["up", "买入"], ["down", "卖出"]])}${mChart}</article>
        <article class="panel"><h3>交易最多的股票 <small>按买卖笔数</small></h3>${tChart}</article></div>
      <article class="panel"><h3>成交明细</h3>${tools}${pager(lstate.page, pages, "l", true)}<div class="fy-scroll fy-desktop-table"><table class="fy-table fy-ledger"><thead><tr><th>成交日期</th><th>成交时间</th><th>证券代码</th><th>证券名称</th><th>操作</th><th>摘要</th><th>成交数量</th><th>成交均价</th><th>成交金额</th><th>余额</th><th>股票余额</th><th>发生金额</th><th>手续费</th><th>印花税</th><th>其他杂费</th></tr></thead><tbody>${rows || `<tr><td colspan="15" class="fy-empty">没有符合条件的记录</td></tr>`}</tbody></table></div>${mobileRows}${pager(lstate.page, pages, "l")}</article>`;
  }

  function historyView() {
    const h = S.book?.history;
    if (!h?.yearly?.length) return `<div class="fy-empty">投资收入还没导出</div>`;
    const last = h.yearly[h.yearly.length - 1], best = h.yearly.reduce((a, b) => (b.pnl > a.pnl ? b : a));
    const account = h.account;
    const rateDate = account?.rateAsOf ? `券商截至 ${account.rateAsOf}` : "";
    const head = account ? `<div class="fy-kpis">
      ${kpi("开户以来收益", account.pnl, "smoney", `截至 ${String(account.asOf || "待核对").slice(0, 10)}`, "tone")}
      ${kpi("累计收益率", account.returnRate, "spct", rateDate || `开户 ${account.openedAt || "待核对"}`, "tone")}
      ${kpi("年化收益率", account.annualized, "spct", rateDate || "券商账户口径", "tone")}
      ${kpi("期末资产", account.assets, "money", "按每日总资产刷新")}
      ${kpi("净转入", account.netDeposits, "smoney", "累计转入减转出")}</div>` : `<div class="fy-kpis">
      ${kpi("历年累计盈利", last.cum, "smoney", `${h.yearly[0].year}–${last.year}`, "tone")}
      ${kpi(`${last.year} 年盈利`, last.pnl, "smoney", "", "tone")}
      ${kpi("最好的一年", best.pnl, "smoney", `${best.year} 年`, "tone")}
      ${h.invested ? kpi("投入收益", h.invested.pnl, "smoney", `累计 ${smoney(h.invested.cum)}`, "tone") : ""}
      ${h.rate ? kpi("收益率", h.rate.value, "spct", h.rate.note || "", "tone") : ""}</div>`;
    const yChart = chart((W, H) => bars(W, H, { labels: h.yearly.map((y) => String(y.year)), series: [{ label: "年度盈利", cls: (v) => v >= 0 ? "up" : "down", values: h.yearly.map((y) => y.pnl) }],
      fmt: smoney, line: { label: "累计盈利", values: h.yearly.map((y) => y.cum) } }), 260);
    const table = `<div class="fy-scroll"><table class="fy-table"><thead><tr><th>年份</th><th>年度盈利</th><th>累计盈利</th></tr></thead><tbody>
      ${h.yearly.slice().reverse().map((y, i) => `<tr style="--i:${i}"><td>${esc(y.year)}</td><td class="${tone(y.pnl)}"><b>${smoney(y.pnl)}</b></td><td class="${tone(y.cum)}">${smoney(y.cum)}</td></tr>`).join("")}</tbody></table></div>`;
    return `${head}
      <div class="fy-grid g21"><article class="panel"><h3>历年盈亏 <small>年度金额与表内累计${account && fin(account.pnl) && fin(last.cum) && Math.abs(account.pnl - last.cum) > 1 ? " · 与账户累计口径有差异" : ""}</small></h3>${legend([["up", "年度盈利"], ["down", "年度亏损"], ["line", "逐年累计"]])}${yChart}</article><article class="panel"><h3>逐年明细 <small>2026 与账户快照按每日数据刷新 · 历史年度按「投资收入」表</small></h3>${table}</article></div>`;
  }

  // ── 总渲染 ──
  let annualHostMounted = null, reviewHostMounted = null, reviewNas = false;
  if (!STOCK.some(s => s.id === pref.stock)) pref.stock = "mode";
  function unmountStockModule() {
    if (annualHostMounted) window.CEO_ANNUAL_TRADING?.unmount?.(annualHostMounted);
    if (reviewHostMounted) window.CEO_FUYAO_REVIEW?.unmount(reviewHostMounted);
    annualHostMounted = reviewHostMounted = null;
  }
  function mountStockModule() {
    if (root.hidden) return;
    const reviewHost = root.querySelector("[data-fuyao-review]");
    const nas = window.DASHBOARD?.public === false && document.body.classList.contains("wb-nas");
    const review = window.CEO_FUYAO_REVIEW;
    if (reviewHost && review) {
      const trades = nas ? S?.book?.trades || null : null;
      if (reviewHost !== reviewHostMounted || nas !== reviewNas) {
        reviewHostMounted = reviewHost;
        reviewNas = nas;
        review.mount(reviewHost, { nas, trades });
      } else {
        review.updateTrades(reviewHost, trades);
      }
    }
    const annualHost = root.querySelector("[data-annual-trading]");
    if (annualHost && annualHost !== annualHostMounted && window.CEO_ANNUAL_TRADING) {
      annualHostMounted = annualHost;
      const scope = pref.stock === "mode" ? "mode" : "trades";
      window.CEO_ANNUAL_TRADING.mount(annualHost, {
        scope,
        startDate: scope === "mode" ? MODE_START : null,
        book: S?.book || null,
        positionAdvice: S?.positionAdvice || null,
        marketDaily: S?.marketDaily || null,
      });
    }
  }
  const tradeSelector = id => `tr[data-trade="${CSS.escape(id)}"]`;
  let renderedView = "", releaseHeight = 0;
  function render(play = false) {
    renderAt(null, play);
  }
  function renderAt(anchorSelector, play = false) {
    const view = pref.board + "/" + pref.stock;
    const preserve = renderedView === view && !root.hidden;
    renderedView = view;
    if (releaseHeight) {
      cancelAnimationFrame(releaseHeight);
      root.style.minHeight = "";
      releaseHeight = 0;
    }
    const x = window.scrollX, y = window.scrollY;
    const top = preserve && anchorSelector ? root.querySelector(anchorSelector)?.getBoundingClientRect().top : null;
    // 卸载年度交易面板也会同步缩短文档，必须在卸载前锁高。
    if (preserve) root.style.minHeight = root.offsetHeight + "px";
    try {
      renderContent(play);
    } finally {
      if (preserve) {
        const next = top != null && root.querySelector(anchorSelector);
        const target = next ? window.scrollY + next.getBoundingClientRect().top - top : y;
        window.scrollTo(x, target);
        releaseHeight = requestAnimationFrame(() => {
          root.style.minHeight = "";
          releaseHeight = 0;
        });
      }
    }
  }
  function renderContent(play) {
    refreshConfirm = false;
    charts.clear(); chartSeq = 0;
    tstate = tstates[pref.stock === "mode" ? "mode" : "trades"];
    const viewKey = pref.board === "stock" ? pref.stock : pref.board;
    const firstVisit = !!S && play && !visited.has(viewKey);
    if (S) visited.add(viewKey);
    const src = S?.book?.source?.modifiedAt, gen = S?.book?.generatedAt;
    const md = S?.marketDaily;
    const inMode = pref.board === "stock" && pref.stock === "mode";
    const inReview = inMode && pref.modeView === "review";
    const when = (t) => t ? new Date(t).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }) : "—";
    const formatMarketDailyIndices = (labels) => {
      if (!Array.isArray(labels) || !labels.length) return "";
      const specs = [
        { code: "883910", rawIdx: 2, tag: "核心", tone: "primary", short: "热股", re: /(?:ths)?883910|同花顺(?:热门股|热股)|热门股|热股/i, note: "最重要·先导指标：破线一般会带下另外两个，走强也会先于指数" },
        { code: "883957", rawIdx: 0, tag: "其次", tone: "secondary", short: "全A", re: /(?:ths)?883957|同花顺全\s*A|全\s*A/i, note: "其次重要·大盘广度基准：确认全市场整体强弱" },
        { code: "883902", rawIdx: 1, tag: "辅助", tone: "bonus", short: "昨成交前十", re: /(?:ths)?883902|同花顺成交额前10|昨日?成交前十|前十|前10|昨10/i, note: "辅助·锦上添花：提高行情级别；单上一般不出手，缺热股配合多为普通大蓝筹" },
      ];
      const byCode = new Map();
      const unmatched = [];
      const extras = [];
      const stripLeadingTag = (s) => s.replace(/^(?:[\s【\[]*(?:核心|其次|辅助|锦上添花)[\]】\s·:：-]*)+/, "").trim();
      // 第一遍：所有带显式代码或已知名称的项先按身份精确归槽（与 annual.js 同一契约）
      labels.forEach((v, idx) => {
        const clean = stripLeadingTag(String(v ?? "").trim());
        if (!clean) return;
        const hit = specs.find((sp) => sp.re.test(clean));
        if (hit && !byCode.has(hit.code)) {
          const rest = clean.replace(hit.re, "").replace(/^[\s:：·-]+/, "").trim();
          byCode.set(hit.code, rest ? `${hit.short} ${rest}` : hit.short);
        } else if (hit) {
          extras.push(clean);
        } else {
          unmatched.push({ clean, idx });
        }
      });
      // 第二遍：剩余无标识裸符号项按物理槽位（0=全A, 1=昨成交前十, 2=热股）填入空槽；越界或已占则归入「其他」
      const specByRaw = new Map(specs.map((sp) => [sp.rawIdx, sp]));
      unmatched.forEach(({ clean, idx }) => {
        const sp = specByRaw.get(idx);
        if (sp && !byCode.has(sp.code)) {
          byCode.set(sp.code, `${sp.short} ${clean}`);
        } else {
          extras.push(clean);
        }
      });
      const parts = specs.map((sp) => {
        const text = byCode.get(sp.code) || `${sp.short} —`;
        return `<span class="fy-idx-item" data-idx-code="${sp.code}" title="${esc(sp.note)}"><span class="fy-idx-tag is-${sp.tone}">${sp.tag}</span><span class="fy-idx-txt">${esc(text)}</span></span>`;
      });
      extras.forEach((ex) => {
        parts.push(`<span class="fy-idx-item"><span class="fy-idx-tag is-bonus">其他</span><span class="fy-idx-txt">${esc(ex)}</span></span>`);
      });
      return ` · 三指数 ${parts.join('<span class="fy-idx-sep">/</span>')}`;
    };
    const mdText = md && md.date
      ? (md.status === "ready"
        ? `市场行情 ${esc(md.date.slice(5))} · ${esc(md.state)} ${esc(md.suggestPct ?? "—")}%${formatMarketDailyIndices(md.indexLabels)}`
        : `市场行情 ${esc(md.date.slice(5))} · 待观澜收盘${md.through ? `（截至 ${esc(md.through.slice(5))}）` : ""}`)
      : "";
    const fyLogo = window.TianShuScenes?.logo ? window.TianShuScenes.logo("freedom") : '<div class="ts-head-logo" data-logo="freedom" aria-hidden="true"></div>';
    const hero = `<header class="ts-page-head fy-hero">
      <div class="ts-head-main">
        ${fyLogo}
        <div class="ts-head-copy">
          <div class="ts-head-title"><h2>扶摇 <span>· 自由</span></h2></div>
          <p class="ts-head-desc">抟扶摇而上者九万里 —— 收入、积累与交易，一笔一笔算清楚</p>
          ${mdText ? `<p class="ts-head-meta fy-market-daily">${mdText}</p>` : ""}
        </div>
      </div>
      <div class="ts-head-actions">
        ${inMode ? "" : '<button type="button" class="ts-head-btn" data-mode-view="review">周期复盘</button>'}
        <details class="ts-head-details">
          <summary class="ts-head-btn">${S ? `数据来源 · ${when(gen)}` : "数据与更新说明"}</summary>
          <div class="ts-head-popover">
            ${S ? `<div><b>数据来源</b><br>原表 ${when(src)}<br>导出 ${when(gen)}${md?.generatedAt ? `<br>行情汇总 ${when(md.generatedAt)}` : ""}${Array.isArray(S.ledger?.rows) ? `<br>交割单 ${S.ledger.rows.length} 行` : ""}</div><hr>` : ""}
            <div><b>自动同步机制</b><br>15:00–15:30 自动汇总行情<br>发图或回复「今日空仓」后自动同步扶摇与 Excel</div>
          </div>
        </details>
        <a class="ts-head-btn" href="https://github.com/Fuguang-Z/ashare-market-state-pipeline/actions/workflows/daily.yml" target="_blank" rel="noopener noreferrer">更新市场 ↗</a>
        <button class="ts-head-btn icon fy-reload" type="button" data-reload title="重新读取" aria-label="重新读取扶摇数据">↻</button>
      </div>
    </header>`;
    // 私有账本轮询原地更新页头和实际操作，保留复盘工作台的交互状态。
    if (inReview && root.querySelector("[data-fuyao-review]")) {
      root.querySelector(".fy-hero").outerHTML = hero;
      refreshStatus();
      mountStockModule();
      return;
    }
    const boardIdx = Math.max(0, BOARDS.findIndex((b) => b.id === pref.board));
    const boards = `<div class="fy-seg lg" role="tablist" aria-label="扶摇板块" style="--k:${boardIdx};--n:${BOARDS.length}"><span class="fy-pill"></span>
      ${BOARDS.map((b) => `<button type="button" role="tab" id="fy-board-${b.id}" aria-controls="fy-board-panel" tabindex="${pref.board === b.id ? 0 : -1}" data-board="${b.id}" aria-selected="${pref.board === b.id}"><b>${b.title}</b><small>${b.sub}</small></button>`).join("")}</div>`;
    let body;
    const ledgerStatus = loading ? `<div class="fy-loading"><i></i><i></i><i></i><span>正在从天枢读取…</span></div>` : `<div class="fy-empty">${esc(error || "尚未读取")}</div>`;
    if (!S && !inMode) body = ledgerStatus;
    else if (pref.board === "freedom") body = window.CEO_FUYAO_FIRE ? window.CEO_FUYAO_FIRE.renderView(S) : `<div class="fy-empty">财务自由测算模块尚未加载</div>`;
    else if (pref.board === "pay") body = payBoard();
    else {
      const k = STOCK.findIndex((s) => s.id === pref.stock);
      const modeNav = inMode ? `<div class="fy-mode-switch" role="group" aria-label="新模式视图">${[["trading", "交易统计"], ["review", "周期复盘"]].map(([id, label]) =>
        `<button type="button" data-mode-view="${id}" aria-pressed="${pref.modeView === id}">${label}</button>`).join("")}</div>` : "";
      const pane = inReview ? `<div data-fuyao-review>${window.CEO_FUYAO_REVIEW ? "正在载入周期复盘…" : "周期复盘组件加载失败，请重新载入页面。"}</div>` : !S ? ledgerStatus :
        pref.stock === "capital" ? capitalView() : pref.stock === "ledger" ? ledgerView() : pref.stock === "history" ? historyView() : tradesView(pref.stock === "mode" ? "mode" : "trades");
      body = `<div class="fy-seg sub" role="tablist" aria-label="股票视图" style="--k:${Math.max(0, k)};--n:${STOCK.length}"><span class="fy-pill"></span>${STOCK.map((s) => `<button type="button" role="tab" id="fy-stock-${s.id}" aria-controls="fy-stock-panel" tabindex="${pref.stock === s.id ? 0 : -1}" data-stock="${s.id}" aria-selected="${pref.stock === s.id}">${s.label}</button>`).join("")}</div>
        <div id="fy-stock-panel" role="tabpanel" aria-labelledby="fy-stock-${pref.stock}" tabindex="0">${modeNav}<div class="fy-pane">${pane}</div></div>`;
    }
    clearTimeout(typing);
    hideTip();
    unmountStockModule();
    root.innerHTML = `${hero}<p class="fy-form-note" data-refresh-status role="status" hidden></p>
      <p class="fy-form-note" data-refresh-confirm role="alert" hidden><span>有未保存的复盘内容；重新读取会放弃这些草稿。</span>
        <button type="button" data-refresh-cancel>取消，保留草稿</button>
        <button type="button" data-refresh-discard>放弃未保存内容并刷新</button></p>${boards}<div id="fy-board-panel" role="tabpanel" aria-labelledby="fy-board-${pref.board}" tabindex="0" class="fy-body${play ? firstVisit ? " fy-enter" : " fy-swap" : ""}">${body}</div>`;
    root.appendChild(tip);
    refreshStatus();
    if (S && pref.board === "freedom" && window.CEO_FUYAO_FIRE) {
      window.CEO_FUYAO_FIRE.mount(root.querySelector(".fy-body"), S);
    }
    mountStockModule();
    if (root.clientWidth) drawCharts(firstVisit);
    else requestAnimationFrame(() => { if (root.clientWidth) drawCharts(firstVisit); });
  }

  // ── 交互 ──
  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-board-editor], [data-fy-fire], [data-fuyao-review]")) return;
    const t = e.target.closest("button, tr[data-trade]");
    if (!t) return;
    if (t.dataset.modeView === "review" || t.dataset.modeView === "trading") {
      pref.board = "stock"; pref.stock = "mode"; pref.modeView = t.dataset.modeView;
      savePref(); render(true);
      root.querySelector(`.fy-mode-switch [data-mode-view="${pref.modeView}"]`)?.focus({ preventScroll: true });
    }
    else if (t.dataset.board) { pref.board = t.dataset.board; savePref(); render(true); root.querySelector('.fy-seg.lg [aria-selected="true"]')?.focus({ preventScroll: true }); }
    else if (t.dataset.stock) { pref.stock = t.dataset.stock; savePref(); render(true); root.querySelector('.fy-seg.sub [aria-selected="true"]')?.focus({ preventScroll: true }); }
    else if (t.dataset.year) { pref.year = +t.dataset.year; savePref(); render(); drawCharts(true); }
    else if (t.dataset.dailyRange) { cstate.range = t.dataset.dailyRange; render(); }
    else if (t.dataset.heatYear) { cstate.year = t.dataset.heatYear; render(); }
    else if (t.dataset.reload !== undefined) { manualRefresh(); }
    else if (t.dataset.refreshCancel !== undefined) { cancelManualRefresh(); }
    else if (t.dataset.refreshDiscard !== undefined) { discardDraftAndRefresh(); }
    else if (t.dataset.tside) { tstate.side = t.dataset.tside; tstate.page = 0; render(); }
    else if (t.dataset.tsort) { tstate.sort = t.dataset.tsort; tstate.page = 0; render(); }
    else if (t.dataset.tperf) { tstate.perfPeriod = t.dataset.tperf; tstate.perfPage = 0; render(); root.querySelector('.fy-chips [aria-selected="true"]')?.focus({ preventScroll: true }); }
    else if (t.dataset.chartPage) { tstate[t.dataset.chartPage] = Number(t.dataset.offset); render(); }
    else if (t.dataset.lop) { lstate.op = t.dataset.lop; lstate.page = 0; render(); }
    else if (t.dataset.day) { tstate.day = t.dataset.day; render(); root.querySelector("[data-day-editor]")?.scrollIntoView({ block: "start", behavior: motionPaused() ? "auto" : "smooth" }); }
    else if (t.dataset.page) { const [k, p] = t.dataset.page.split(":"); (k === "t" ? tstate : lstate).page = +p; render(); }
    else if (t.dataset.trade) { tstate.open = tstate.open === t.dataset.trade ? null : t.dataset.trade; renderAt(tradeSelector(t.dataset.trade)); }
    if (t.hasAttribute("aria-pressed") && !t.isConnected && document.activeElement === document.body) {
      const fields = Object.entries(t.dataset);
      const selected = [...root.querySelectorAll("button[aria-pressed]")].find(button =>
        fields.length && fields.every(([key, value]) => button.dataset[key] === value));
      selected?.focus({ preventScroll: true });
    }
  });
  root.addEventListener("submit", async (e) => {
    const form = e.target.closest("form[data-manual-kind]");
    if (!form) return;
    e.preventDefault();
    if (!manualReady || saving) return;
    const fd = new FormData(form), kind = form.dataset.manualKind, id = form.dataset.manualId;
    // 只提交用户改过的字段，沿用原表的文字不会因改了填色而固化成覆盖。
    const values = {};
    for (const [k, v] of fd.entries()) {
      if (k === "strong" || k === "important") continue;  // 复选框不直接入库，下面换算成 reviewTone
      const field = form.elements.namedItem(k);
      if (!field) continue;
      const initial = field.tagName === "SELECT" ? [...field.options].find((o) => o.defaultSelected)?.value || field.options[0]?.value || "" : field.defaultValue;
      if (String(v).trim() !== String(initial).trim()) values[k] = String(v).trim() || null;
    }
    // 「重要」勾选：勾了存 red（明细红色加粗），取消存 blue（白色）；服务端只收 red/blue
    if (kind === "day") {
      const box = form.elements.namedItem("important");
      if (box && box.checked !== box.defaultChecked) values.reviewTone = box.checked ? "red" : "blue";
    }
    const feedback = form.querySelector(".fy-form-feedback"), button = form.querySelector("[type=submit]");
    if (kind === "day" && ("right" in values || "wrong" in values)) {
      const right = String(fd.get("right") || "").trim(), wrong = String(fd.get("wrong") || "").trim();
      if (!right && !wrong) { values.right = null; values.wrong = null; }
      else {
        if (values.right === null) { delete values.right; values.wrong = Number(wrong); }
        if (values.wrong === null) { delete values.wrong; values.right = Number(right); }
        for (const k of ["right", "wrong"]) {
          if (k in values) {
            const num = Number(values[k]);
            if (!Number.isInteger(num) || num < 0) {
              feedback.textContent = "做对/做错只数须为非负整数";
              return;
            }
            values[k] = num;
          }
        }
      }
    }
    if (form.hasAttribute("data-board-editor") && (boardPending(fd.get("board")) || /[\x00-\x1f\x7f]/.test(String(fd.get("board"))))) {
      feedback.textContent = "请填写实际板块名称（1～40 字）"; return;
    }
    if (!Object.keys(values).length) { feedback.textContent = "没有需要保存的变更"; return; }
    saving = true; readGeneration++; refreshConfirm = false; button.disabled = true; feedback.textContent = "正在保存到天枢…"; refreshStatus();
    let savedDoc = null;
    const saveController = new AbortController(), saveTimeout = setTimeout(() => saveController.abort(), 15000);
    try {
      const r = await fetch(MANUAL_API, { method: "POST", headers: { "Content-Type": "application/json", "X-CEO-Hub": "1" }, body: JSON.stringify({ revision: M.revision, kind, id, values }), signal: saveController.signal });
      const doc = await readJsonSafe(r);
      if (!r.ok) throw new Error(r.status === 409 ? "数据版本或来源已变化，本次内容未覆盖。请点右上角 ↻，确认放弃这份草稿以读取最新版本后再保存；取消会保留当前输入。" : doc?.message || doc?.error || `保存失败（HTTP ${r.status}），请重试`);
      if (!validManual(doc)) throw new Error("服务返回格式不完整，未确认保存成功");
      savedDoc = doc;
    } catch (err) {
      feedback.textContent = err?.name === "AbortError" ? "保存超时，请稍后重试" : String(err?.message || err);
      button.disabled = false;
      saving = false;
      refreshStatus();
      scheduleRefresh();
      return;
    } finally {
      clearTimeout(saveTimeout);
    }
    M = savedDoc; saving = false; refreshDeferred = false; refreshConfirm = false;
    try {
      const board = form.hasAttribute("data-board-editor");
      const anchor = board ? tradeSelector(id) :
        `form[data-manual-kind="${CSS.escape(kind)}"][data-manual-id="${CSS.escape(id)}"]:not([data-board-editor])`;
      renderAt(anchor);
      lastSnapshot = snapshot();
      const updated = root.querySelector(anchor);
      if (board && updated) {
        // 保存后行内表单已换成板块文字，桌面与手机各有一个显示位置。
        for (const cell of updated.querySelectorAll(".fy-board-mobile, td:nth-child(3)")) {
          const status = document.createElement("small");
          status.setAttribute("role", "status");
          status.textContent = "已保存到天枢";
          cell.appendChild(status);
        }
      } else if (updated) {
        updated.querySelector(".fy-form-feedback").textContent = "已保存到天枢";
        updated.querySelector("[type=submit]")?.focus?.({ preventScroll: true });
      }
    } finally { scheduleRefresh(); }
  });
  let typing = null, searchComposing = false;
  function scheduleSearchApply(el) {
    clearTimeout(typing);
    typing = setTimeout(() => {
      if (searchComposing || !visible() || !el.isConnected) return;
      const st = el.matches("[data-tq]") ? tstate : lstate, sel = el.matches("[data-tq]") ? "[data-tq]" : "[data-lq]";
      const hadFocus = document.activeElement === el;
      st.q = el.value; st.page = 0;
      if (hadFocus) render();
      else if (!editing()) renderRefreshed();
      const again = root.querySelector(sel);
      if (hadFocus && again) {
        again.focus({ preventScroll: true });
        try { again.setSelectionRange(again.value.length, again.value.length); } catch (_) {}
      }
    }, 220);
  }
  root.addEventListener("compositionstart", (e) => {
    if (e.target.matches?.("[data-tq], [data-lq]")) { searchComposing = true; clearTimeout(typing); }
  });
  root.addEventListener("compositionend", (e) => {
    if (e.target.matches?.("[data-tq], [data-lq]")) { searchComposing = false; scheduleSearchApply(e.target); }
  });
  root.addEventListener("input", (e) => {
    const el = e.target;
    if (!el.matches("[data-tq], [data-lq]")) return;
    if (e.isComposing || searchComposing) return;
    scheduleSearchApply(el);
  });
  root.addEventListener("change", (e) => {
    if (e.target.matches("[data-lm]")) { lstate.month = e.target.value; lstate.page = 0; render(); }
    else if (e.target.matches("[data-review-day]")) { tstate.day = e.target.value; renderAt("[data-review-day]"); }
  });
  let rs = null, wasMobile = mobile();
  window.addEventListener("resize", () => { hideTip(); clearTimeout(rs); rs = setTimeout(() => { if (root.hidden) return; if (wasMobile !== mobile()) { wasMobile = mobile(); if (editing()) { refreshDeferred = true; refreshStatus(); return; } tstate.page = lstate.page = 0; render(); } else drawCharts(false); }, 150); });

  // 只在页面可见时轮询；切回扶摇或浏览器前台立即核对，编辑期间保留原 DOM。
  const shown = () => {
    if (root.hidden) unmountStockModule();
    if (!visible()) { hideTip(); clearTimeout(refreshTimer); clearTimeout(typing); refreshTimer = null; return; }
    mountStockModule();
    if (S && root.clientWidth) drawCharts(false);
    load();
  };
  new MutationObserver(shown).observe(root, { attributes: true, attributeFilter: ["hidden"] });
  // 复用工作台异步确认的 NAS 模式；公开看板无须探测笔记接口。
  new MutationObserver(mountStockModule).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("visibilitychange", shown);
  let blurTimer;
  root.addEventListener("focusout", () => {
    clearTimeout(blurTimer);
    if (refreshDeferred) blurTimer = setTimeout(() => {
      if (refreshDeferred && visible() && !editing()) load();
    }, 120);
  });
  shown();
})();
