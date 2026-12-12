/* 轻体 · 体检趋势与影像对照。绘图和交互仅使用浏览器原生能力。 */
(function () {
  "use strict";

  const marks = {
    normal: "正常", high: "偏高", low: "偏低", borderline: "边缘", abnormal: "异常",
  };
  const abnormal = (flag) => ["high", "low", "borderline", "abnormal"].includes(flag);
  const status = (flag) => Object.hasOwn(marks, flag) ? marks[flag] : flag || "未标注";
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => entities[ch]);
  const finite = Number.isFinite;
  const unitValue = (v, unit) => unit && !String(v).trimEnd().endsWith(unit) ? `${v} ${unit}` : String(v);

  // 两个小数相减时沿用输入的小数位，避免把二进制尾差绘成一串额外数字。
  function difference(a, b) {
    function places(n) {
      const [mantissa, exponent = 0] = String(n).split("e");
      return Math.max(0, (mantissa.split(".")[1]?.length || 0) - Number(exponent));
    }
    const digits = Math.max(places(a), places(b));
    return digits <= 100 ? Number((a - b).toFixed(digits)) : Number((a - b).toPrecision(15));
  }

  function reference(chart, value, flag, point) {
    const { refLow, refHigh } = chart;
    const current = String(chart.refText || "").trim();
    const yearRef = point.yearRef?.trim() || "";
    const limits = [];
    if (finite(point.yearRefLow)) limits.push(`当年下界 ${point.yearRefLow}`);
    if (finite(point.yearRefHigh)) limits.push(`当年上界 ${point.yearRefHigh}`);
    const oldRange = (yearRef && yearRef !== current) ||
      (finite(point.yearRefLow) && point.yearRefLow !== refLow) ||
      (finite(point.yearRefHigh) && point.yearRefHigh !== refHigh);
    const report = yearRef ? `当年参考 ${yearRef}` : limits.join("、") || "当年报告";
    const reportPrefix = yearRef || limits.length ? `${report} ` : report;
    const label = status(flag);
    const tone = abnormal(flag) ? flag : "normal";

    // 数轴共用现行界限，严格单侧不等式的端点也按参考文本判读。
    const high = finite(refHigh) && (value > refHigh || (value === refHigh && /^[<＜]\s*[+\-\d.]/.test(current)));
    const low = finite(refLow) && (value < refLow || (value === refLow && /^[>＞]\s*[+\-\d.]/.test(current)));
    if (high || low) {
      const amount = high ? difference(value, refHigh) : difference(refLow, value);
      const limit = high ? "上限" : "下限";
      const distance = amount ? `${high ? "高于" : "低于"}现行${limit} ${unitValue(amount, chart.unit)}` :
        `达到现行${limit}（不含端点）`;
      if (flag === "normal") {
        return { tone, badge: "", detail: `${reportPrefix}正常（${distance}）`, state: "当年正常" };
      }
      const severity = flag === "borderline" || flag === "abnormal" ? label : high ? "超标" : "偏低";
      const badge = amount ? `${severity} ${high ? "↑" : "↓"}${amount}` : `达${limit}`;
      return { tone, badge: abnormal(flag) ? badge : "", detail: distance + (oldRange ? ` · ${report}` : "") };
    }
    if (finite(refLow) || finite(refHigh)) {
      if (flag === "high" || flag === "low") {
        const badge = `${oldRange ? "旧标" : "报告"}${label}`;
        return { tone: "legacy", badge, state: badge, detail: `按现行范围正常 · ${reportPrefix}曾标${label}` };
      }
      return { tone, badge: abnormal(flag) ? label : "", detail: "现行参考范围内" +
        (oldRange || abnormal(flag) ? ` · ${reportPrefix}${label}` : "") };
    }
    return { tone, badge: abnormal(flag) ? label : "", detail: `${reportPrefix}标记为${label}` };
  }

  function yearChange(p, previous, unit) {
    if (!previous || p.year - previous.year !== 1 || !finite(previous.value)) return "上年无可比记录";
    const delta = difference(p.value, previous.value);
    return delta === 0 ? "与上年持平" : `较上年 ${delta > 0 ? "+" : ""}${unitValue(delta, unit)}`;
  }

  // 为每年预留独立的标签列。长小数、异常角标和多年度数据只扩展内部画布。
  function textWidth(text, size) {
    return Array.from(text).reduce((width, ch) => width + (ch.charCodeAt(0) < 128 ? 0.68 : 1.08) * size, 0);
  }

  function chartLayout(chart, records) {
    const top = 46, bottom = 160, yearY = 212;
    const nums = records.map((p) => p.value).filter(finite);
    const limits = [chart.refLow, chart.refHigh].filter(finite);
    const min = Math.min(...nums, ...limits), max = Math.max(...nums, ...limits);
    const padding = (max === min ? Math.abs(max) || 1 : max - min) * 0.16;
    const y = (v) => +(bottom - (v - min + padding) / (max - min + 2 * padding) * (bottom - top)).toFixed(3);

    const columns = records.map((p, i) => {
      if (!finite(p.value)) return { p, year: String(p.year), width: 54 };
      const raw = String(p.raw ?? p.value);
      const value = /^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+\-]?\d+)?$/.test(raw.trim()) ? raw.trim() : String(p.value);
      const relation = reference(chart, p.value, p.flag, p);
      const labelWidth = Math.max(textWidth(value, 14), textWidth(relation.badge, 11) + 12);
      return { p, year: String(p.year), value, ...relation, y: y(p.value),
        raw: unitValue(raw, chart.unit), change: yearChange(p, records[i - 1], chart.unit),
        width: Math.max(54, Math.ceil(labelWidth + 8)) };
    });
    const colWidth = Math.max(54, ...columns.map((col) => col.width));
    const width = Math.max(336, colWidth * columns.length + 8);
    const step = (width - 8) / columns.length;
    columns.forEach((col, i) => { col.x = +(4 + step * (i + 0.5)).toFixed(3); col.chartWidth = width; });
    return { top, bottom, yearY, width, columns, y, hasValues: nums.length > 0 };
  }

  function band(chart, layout) {
    const low = finite(chart.refLow), high = finite(chart.refHigh);
    if (!low && !high) return "";
    const { top, bottom, width, y } = layout;
    const left = 4, right = width - 4;
    const highY = high ? y(chart.refHigh) : top, lowY = low ? y(chart.refLow) : bottom;
    const bounds = String(chart.refText || "").match(/\d+(?:\.\d+)?/g) || [];
    const boundText = (v) => bounds.find((s) => Number(s) === v) ?? String(v);
    const label = low && high ? `范围 ${boundText(chart.refLow)}–${boundText(chart.refHigh)}` :
      high ? `上限 ${boundText(chart.refHigh)}` : `下限 ${boundText(chart.refLow)}`;
    const boundary = (edge, pos) => `<line class="px-chart-boundary" data-edge="${edge}" x1="${left}" x2="${right}" y1="${pos}" y2="${pos}" />`;
    return `<rect class="px-chart-band" x="${left}" y="${highY}" width="${right-left}" height="${Math.max(0, lowY - highY)}" />
      ${high ? boundary("upper", highY) : ""}${low ? boundary("lower", lowY) : ""}
      <text class="px-chart-band-label" x="${right}" y="15" text-anchor="end">现行${esc(label)}</text>`;
  }

  function svgPoint(col, above, selected) {
    const { p, x, y, value, badge, tone } = col;
    const special = abnormal(tone);
    const dy = above ? -14 : 21;
    const chipY = above ? y + dy - 29 : y + dy + 6;
    const chipWidth = Math.ceil(textWidth(badge, 11) + 12);
    const chipX = Math.max(2, Math.min(col.chartWidth - chipWidth - 2, x - chipWidth / 2));
    const description = [col.year, col.raw, `报告${status(p.flag)}`, col.change, col.detail].join("，");
    return `<g class="px-chart-node px-chart-${tone}" data-px-point="" data-px-year="${esc(col.year)}" role="button" tabindex="${selected ? 0 : -1}" aria-pressed="${selected}"
        aria-label="${esc(description)}" data-date="${esc(p.date || p.year)}" data-raw="${esc(col.raw)}" data-change="${esc(col.change)}" data-relation="${esc(col.detail)}">
      <title>${esc(description)}</title>
      <circle class="px-chart-hit" cx="${x}" cy="${y}" r="14" />
      <circle class="px-chart-cursor" cx="${x}" cy="${y}" r="11" />
      ${special ? `<circle class="px-chart-ring" cx="${x}" cy="${y}" r="7" />` : ""}
      <circle class="px-chart-dot" cx="${x}" cy="${y}" r="${special ? 3.3 : 3.8}" />
      <text class="px-chart-value" x="${x}" y="${y + dy}" text-anchor="middle">${esc(value)}</text>
      ${badge ? `<g class="px-chart-badge"><rect x="${chipX}" y="${chipY}" width="${chipWidth}" height="16" rx="3" />
        <text x="${chipX + chipWidth / 2}" y="${chipY + 12}" text-anchor="middle">${esc(badge)}</text></g>` : ""}
    </g>`;
  }

  function chartFigure(chart, years = []) {
    const records = [...(chart.points || [])];
    const measuredYears = new Set(records.map(p => p.year));
    for (const year of years) {
      if (!measuredYears.has(year)) records.push({year});
    }
    records.sort((a,b) => a.year - b.year);
    const layout = chartLayout(chart, records);
    const { width, columns, yearY } = layout;
    const latest = columns.filter((col) => finite(col.y)).at(-1);
    const flagged = records.some((p) => abnormal(p.flag));
    let path = "";
    columns.forEach((col, i) => {
      if (!finite(col.y)) return;
      const prev = columns[i - 1];
      const connected = prev && finite(prev.y) && col.p.year - prev.p.year === 1;
      path += `${connected ? " L" : " M"}${col.x} ${col.y}`;
    });
    const state = latest?.state || status(chart.statusLatest || latest?.p.flag);
    const latestFlag = Object.hasOwn(marks, chart.statusLatest) ? chart.statusLatest : latest?.p.flag;
    const latestTone = latest?.state ? latest.tone : abnormal(latestFlag) ? latestFlag : "normal";
    const minWidth = width > 336 ? Math.round(width * .85) : 0;
    const svg = latest ? `<div class="px-chart-scroll"><svg class="px-chart-svg" width="${width}" style="min-width:${minWidth}px" viewBox="0 0 ${width} 220" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="${esc(chart.name)}历年趋势">
        <desc>可点击数据点，或聚焦图表后使用左右方向键逐年查看。</desc>
        ${band(chart, layout)}
        <path class="px-chart-trace" d="${path.trim()}" pathLength="1" />
        ${columns.map((col, i) => {
          const node = finite(col.y) ? svgPoint(col, col.y < 91 ? false : col.y > 119 ? true : i % 2 === 0, col === latest) : "";
          return `${node}<text class="px-chart-year" x="${col.x}" y="${yearY}" text-anchor="middle">${esc(col.year)}</text>`;
        }).join("")}</svg></div>
      <div class="px-chart-readout" aria-live="polite" aria-atomic="true">
        <time data-px-read="date">${esc(latest.p.date || latest.year)}</time><b data-px-read="raw">${esc(latest.raw)}</b>
        <span data-px-read="change">${esc(latest.change)}</span><span data-px-read="relation">${esc(latest.detail)}</span></div>` :
      '<p class="px-chart-empty">暂无可绘制的年度数值。</p>';
    return `<article class="px-chart-figure" data-px-chart="${flagged ? "flagged" : "normal"}" data-px-chart-id="${esc(chart.id)}">
        <header class="px-chart-heading"><h4>${esc(chart.name || chart.shortName)}</h4>
          <span class="px-chart-status px-chart-${latestTone}">${esc(state)}</span></header>
        <div class="px-chart-stat"><strong>${esc(latest?.value ?? "—")}</strong><span>${esc(chart.unit)}</span>
          ${latest ? `<small>${esc(latest.year)} 年最新值</small>` : ""}</div>
        <p class="px-chart-reference">现行参考范围　${esc(chart.refText || "未提供")}</p>
        ${svg}<p class="px-chart-summary">${esc(chart.summary)}</p></article>`;
  }

  function ctComparison(records) {
    const entries = [...records].sort((a, b) => a.year - b.year);
    return `<section class="px-ct-section"><h3>胸部 CT 历年对照</h3>
      ${entries.length ? `<ol class="px-ct-strip" tabindex="0" aria-label="历年胸部 CT 横向对照">${entries.map((entry) => `<li>
        <div class="px-ct-date"><strong>${esc(entry.year)}</strong><time>${esc(entry.date)}</time></div>
        <dl><dt>病灶变化</dt><dd>${esc(entry.noduleNotes || "—")}</dd><dt>诊断意见</dt><dd>${esc(entry.impression || "—")}</dd></dl>
        <details data-px-ct-year="${esc(entry.year)}"><summary>完整影像所见</summary><p>${esc(entry.findings || "—")}</p>
          ${entry.sourceFile ? `<small>来源　${esc(entry.sourceFile)}</small>` : ""}</details></li>`).join("")}</ol>`
        : '<p class="px-chart-empty">暂无胸部 CT 对照记录。</p>'}</section>`;
  }

  function render(keyCharts = [], ctComparisons = [], yearsCovered = []) {
    const charts = keyCharts || [];
    const years = [...new Set([...(yearsCovered || []), ...charts.flatMap(chart =>
      (chart.points || []).map(point => point.year))])].filter(Number.isInteger);
    return `<section class="px-trends" id="px-trends"><div class="px-trend-heading"><h3>关键指标历年趋势</h3>
      <div class="px-chart-switch" role="group" aria-label="筛选趋势图">
        <button type="button" data-px-chart-filter="all" aria-pressed="true">全部关键指标</button>
        <button type="button" data-px-chart-filter="flagged" aria-pressed="false">仅看曾超标指标</button>
      </div></div><div class="px-chart-grid">${charts.map(chart => chartFigure(chart, years)).join("")}</div>
      <p class="px-chart-empty" data-px-chart-empty ${charts.length ? "hidden" : ""}>${charts.length ? "没有曾超标的关键指标。" : "暂无关键指标记录。"}</p></section>
      ${ctComparison(ctComparisons || [])}`;
  }

  function selectPoint(point) {
    const figure = point.closest("[data-px-chart]");
    for (const node of figure.querySelectorAll("[data-px-point]")) {
      node.setAttribute("aria-pressed", String(node === point));
      node.setAttribute("tabindex", node === point ? "0" : "-1");
    }
    for (const field of figure.querySelectorAll("[data-px-read]")) {
      field.textContent = point.dataset[field.dataset.pxRead];
    }
  }

  function bind(host, state = {}) {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const figures = [...host.querySelectorAll("[data-px-chart]")];
    const ctReports = [...host.querySelectorAll("[data-px-ct-year]")];
    const selections = new Map(state.chartYears);
    const openYears = new Set(state.openCtYears);
    for (const figure of figures) {
      const year = selections.get(figure.dataset.pxChartId);
      if (year === undefined) continue;
      const point = [...figure.querySelectorAll("[data-px-point]")].find(node => Number(node.dataset.pxYear) === year);
      if (point) selectPoint(point);
    }
    for (const report of ctReports) report.open = openYears.has(Number(report.dataset.pxCtYear));
    let filterKey = "all";
    function applyFilter(filter) {
      filterKey = filter.dataset.pxChartFilter;
      const section = filter.closest(".px-trends");
      for (const button of section.querySelectorAll("[data-px-chart-filter]")) {
        button.setAttribute("aria-pressed", String(button === filter));
      }
      let visible = 0;
      for (const figure of figures) {
        figure.hidden = filterKey === "flagged" && figure.dataset.pxChart !== "flagged";
        if (!figure.hidden) visible++;
      }
      section.querySelector("[data-px-chart-empty]").hidden = visible !== 0;
    }
    if (state.chartFilter === "flagged") {
      const previous = host.querySelector('[data-px-chart-filter="flagged"]');
      if (previous) applyFilter(previous);
    }
    function pointEvent(e) {
      const point = e.target.closest?.("[data-px-point]");
      if (point && point.getAttribute("aria-pressed") !== "true") selectPoint(point);
    }
    host.addEventListener("pointerover", pointEvent, options);
    host.addEventListener("focusin", pointEvent, options);
    host.addEventListener("click", (e) => {
      const filter = e.target.closest?.("[data-px-chart-filter]");
      if (!filter) { pointEvent(e); return; }
      applyFilter(filter);
    }, options);
    host.addEventListener("keydown", (e) => {
      const point = e.target.closest?.("[data-px-point]");
      if (!point) return;
      const points = Array.from(point.closest("[data-px-chart]").querySelectorAll("[data-px-point]"));
      const i = points.indexOf(point);
      const keys = { Home: 0, End: points.length - 1, ArrowRight: Math.min(i + 1, points.length - 1),
        ArrowLeft: Math.max(0, i - 1), Enter: i, " ": i };
      if (!Object.hasOwn(keys, e.key)) return;
      e.preventDefault();
      const next = points[keys[e.key]];
      selectPoint(next);
      next.focus();
    }, options);
    return () => {
      controller.abort();
      state.chartFilter = filterKey;
      state.chartYears = [];
      for (const figure of figures) {
        const point = figure.querySelector('[data-px-point][aria-pressed="true"]');
        const year = Number(point?.dataset.pxYear);
        if (figure.dataset.pxChartId && Number.isInteger(year)) state.chartYears.push([figure.dataset.pxChartId, year]);
      }
      state.openCtYears = ctReports.filter(report => report.open).map(report => Number(report.dataset.pxCtYear)).filter(Number.isInteger);
    };
  }

  const api = { render, bind, chartFigure };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.PhysicalExamCharts = api;
})();
