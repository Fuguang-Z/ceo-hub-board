/* 扶摇 · 周期复盘，浏览器与 Node 共用数据口径和 SVG 渲染。 */
(function () {
  "use strict";

  const DATA_URL = "fuyao-review-data.json?v=20261216-idx-tag2";
  const INDEX_PRIORITY = {
    ths883910: { rank: 1, tag: "核心", tone: "primary", name: "同花顺热股", note: "最重要·先导指标：破线一般会带下另外两个，走强也会先于指数" },
    ths883957: { rank: 2, tag: "其次", tone: "secondary", name: "同花顺全A", note: "其次重要·大盘广度基准：确认全市场整体强弱" },
    ths883902: { rank: 3, tag: "辅助", tone: "bonus", name: "昨成交前十", note: "辅助·锦上添花：提高行情级别；仅它站上线一般不出手，缺热股配合多为普通大蓝筹" },
  };
  function indexPriority(asset) {
    if (!asset || asset.kind !== "index") return null;
    const fallback = INDEX_PRIORITY[asset.rawCode] || INDEX_PRIORITY["ths" + String(asset.code || "")];
    const tag = asset.priorityTag || fallback?.tag || "";
    if (!tag) return null;
    return {
      rank: asset.priorityRank ?? fallback?.rank ?? 9,
      tag,
      tone: asset.priorityTone || fallback?.tone || "muted",
      displayName: fallback?.name || asset.name,
      note: asset.priorityNote || fallback?.note || "",
    };
  }
  const NOTES_URL = "/api/fuyao/review-notes";
  const sessions = new WeakMap();
  let cachedData;
  const escapes = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => escapes[ch]);
  const shortDate = (date) => String(date || "").slice(5).replace("-", ".");
  const pct = (value) => Number.isFinite(value) ? `${value > 0 ? "+" : ""}${value.toFixed(2)}%` : "—";
  const tone = (value) => value > 0 ? "rv-rise" : value < 0 ? "rv-fall" : "";
  const WINDOWS = { cycle: "本周期", week: "本周起", full: "近 15 日" };

  function filterBars(bars, cycle, windowKey) {
    const history = bars.filter((bar) => bar.date <= cycle.end);
    if (windowKey === "full") return history.slice(-15);
    if (windowKey === "week") return history.filter((bar) => bar.date >= cycle.weekStart);
    const first = history.findIndex((bar) => bar.date >= cycle.start);
    return first < 0 ? [] : history.slice(Math.max(0, first - 2));
  }

  function initialState(cycle) {
    const day = cycle.days.find((entry) => entry.date === cycle.end);
    const codes = cycleIndices(cycle);
    return { cycleId: cycle.id, indexId: codes.includes(cycle.defaultIndex) ? cycle.defaultIndex : codes[0], stockId: cycle.stocks[0].id,
      display: "single", window: "cycle", date: cycle.end, dayId: day?.id ?? "pre" };
  }

  function cycleIndices(cycle) {
    const raw = cycle.indexCodes ?? cycle.indexIds ?? [];  // 已归档的第一版复盘使用 indexIds。
    return raw.slice().sort((a, b) => {
      const ra = INDEX_PRIORITY[a]?.rank ?? 9;
      const rb = INDEX_PRIORITY[b]?.rank ?? 9;
      return ra - rb;
    });
  }

  function selectDate(state, date, cycle, bars) {
    if (!bars.some((bar) => bar.date === date) || date > cycle.end) return state;
    const day = cycle.days.find((entry) => entry.date === date);
    if (!day && date >= cycle.start) return state;
    let windowKey = state.window;
    if (!filterBars(bars, cycle, windowKey).some((bar) => bar.date === date)) {
      windowKey = filterBars(bars, cycle, "cycle").some((bar) => bar.date === date) ? "cycle" : "full";
      if (windowKey === "full" && !filterBars(bars, cycle, "full").some((bar) => bar.date === date)) return state;
    }
    return { ...state, date, dayId: day?.id ?? "pre", window: windowKey };
  }

  function selectStage(state, id, cycle, bars) {
    // 撤退线是纪律条件，只以周期末行情作参照。
    if (id === "exit") return { ...selectDate(state, cycle.end, cycle, bars), dayId: "exit" };
    const day = cycle.days.find((entry) => entry.id === id);
    return day ? selectDate(state, day.date || cycle.baseDate, cycle, bars) : state;
  }

  function indexSummary(asset, cycle) {
    const end = asset.bars.find((bar) => bar.date === cycle.end);
    const base = asset.bars.find((bar) => bar.date === cycle.baseDate);
    const relative = (a, b) => Number.isFinite(a) && b > 0 ? 100 * (a / b - 1) : null;
    return { close: end?.close, daily: end?.pctChg, total: relative(end?.close, base?.close),
      distance: relative(end?.close, end?.ma10) };
  }

  function choice(key, value, label, active) {
    return `<button type="button" data-rv-${key}="${esc(value)}" aria-pressed="${value === active}">${esc(label)}</button>`;
  }

  function indexStrip(cycle, instruments, state) {
    return cycleIndices(cycle).map((id) => {
      const asset = instruments[id];
      const v = indexSummary(asset, cycle);
      const prio = indexPriority(asset);
      const tagHtml = prio ? `<span class="rv-idx-tag is-${esc(prio.tone)}">${esc(prio.tag)}</span>` : "";
      const tip = prio ? `${asset.code} · ${prio.note}` : asset.code;
      return `<button class="rv-quote-choice" type="button" data-rv-index="${esc(id)}" aria-pressed="${id === state.indexId}" title="${esc(tip)}">
        <span class="rv-quote-head">${tagHtml}<strong>${esc(prio?.displayName || asset.name)}</strong></span><span class="rv-last">${chartPrice(v.close, asset)}</span>
        <span class="rv-quote-stat"><span>当日</span><b class="${tone(v.daily)}">${pct(v.daily)}</b></span>
        <span class="rv-quote-stat" title="${esc(cycle.start)} 至 ${esc(cycle.end)}，以 ${esc(cycle.baseDate)} 收盘为基准"><span>周期</span><b class="${tone(v.total)}">${pct(v.total)}</b></span>
        <span class="rv-quote-stat"><span>距 MA10</span><b class="${tone(v.distance)}">${pct(v.distance)}</b></span>
      </button>`;
    }).join("");
  }

  function chartColumn(cycle, instruments, state) {
    const windowButtons = Object.entries(WINDOWS).map(([key, label]) => choice("window", key, label, state.window)).join("");
    const draw = (id, compact) => {
      const asset = instruments[id];
      return renderReviewChart(asset, filterBars(asset.bars, cycle, state.window), cycle, state.date, { compact });
    };
    const visible = filterBars(instruments[state.indexId].bars, cycle, state.window);
    const dates = visible.length ? `${shortDate(visible[0].date)} – ${shortDate(visible.at(-1).date)}` : "";
    return `<aside class="rv-charts" aria-label="联动行情图">
      <section class="rv-figure-section">
        <div class="rv-section-head"><h3>三指数日线 <small>按重要性</small></h3><div class="rv-switch" role="group" aria-label="指数图布局">
          ${choice("display", "single", "单指详图", state.display)}${choice("display", "multi", "三指同屏", state.display)}</div></div>
        <div class="rv-asof">${esc(shortDate(cycle.end))} 收盘<span>周期基准 · ${esc(shortDate(cycle.baseDate))} 收盘</span></div>
        <p class="rv-idx-rule"><b>轻重缓急：</b>热股最重要（破线常带下另两个，走强先于指数）＞ 全A ＞ 昨成交前十（锦上添花提级，单上一般不出手，缺热股配合多为大蓝筹）</p>
        <div class="rv-quotes" role="group" aria-label="选择指数">${indexStrip(cycle, instruments, state)}</div>
        <div class="rv-window"><div class="rv-switch" role="group" aria-label="两组行情图的时间窗口">${windowButtons}</div>
        <span>${esc(dates)}</span></div>
        <div class="rv-index-plots">${state.display === "multi" ? cycleIndices(cycle).map((id) => draw(id, true)).join("") : draw(state.indexId, false)}</div>
      </section>
      <section class="rv-figure-section rv-stock-section"><div class="rv-section-head"><h3>目标股日线</h3></div>
        <div class="rv-stocks" role="group" aria-label="选择目标股">${cycle.stocks.map(({ id, role }) => {
          const a = instruments[id];
          return `<button type="button" data-rv-stock="${esc(id)}" aria-pressed="${id === state.stockId}" title="${esc(role)}">
            <strong>${esc(a.name)}</strong><span>${esc(a.code.split(".")[0])}</span><small>${esc(role.split(" · ")[0])}</small></button>`;
        }).join("")}</div>
        <p class="rv-role">${esc(cycle.stocks.find((s) => s.id === state.stockId)?.role || "")}</p>
        ${draw(state.stockId, false)}
        <div class="rv-trade-note" data-rv-stock-note>${stockNote(cycle, state)}</div>
        <button type="button" class="rv-link" data-rv-jump="day">查看当日复盘</button>
      </section>
    </aside>`;
  }

  function stockNote(cycle, state) {
    const day = cycle.days.find((d) => d.id === state.dayId);
    if (!day?.date) return esc(state.dayId === "exit" ? cycle.exit.signal : "转折点前 · 观察情绪");
    return `<span class="rv-note-date">${esc(day.id)} · ${esc(shortDate(day.date))}</span>
      <div><b>最佳仓位</b><span>${esc(day.best)}</span></div><div><b>实际动作</b><span>${esc(day.actual)}</span></div>`;
  }

  function rhythm(cycle, state) {
    const nodes = [...cycle.days, { id: "exit", stage: cycle.exit.label }];
    return `<ol class="rv-rhythm" aria-label="周期阶段">${nodes.map((d) => {
      const mark = d.date ? d.id : d.id === "pre" ? "观察" : "条件";
      return `<li><button type="button" data-rv-stage="${esc(d.id)}" aria-pressed="${d.id === state.dayId}">
        <span class="rv-track-code">${esc(mark)}</span><i aria-hidden="true"></i>
        <strong>${esc(d.stage)}${d.id === "D1" ? '<sup aria-label="节点日">★</sup>' : ""}</strong>
        <small>${esc(d.date ? shortDate(d.date) : d.id === "pre" ? d.tag : "撤退信号")}</small></button></li>`;
    }).join("")}</ol>`;
  }

  const dimensions = [["forecast", "预测行情"], ["market", "实际行情"], ["best", "最佳操作"], ["actual", "实际操作"]];

  function extractDayOperations(trades, date) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !trades ||
        (!Array.isArray(trades.rows) && !Array.isArray(trades.days))) return null;
    const rows = Array.isArray(trades.rows) ? trades.rows : [];
    const days = Array.isArray(trades.days) ? trades.days : [];
    const dayInfo = days.find((item) => item?.d === date);
    const parseIsoDay = (s) => {
      if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
      return Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    };
    const targetMs = parseIsoDay(date);
    const maxHoldMs = 45 * 86400000;
    const mmdd = date.slice(5, 7) + date.slice(8, 10);
    const dayToken = new RegExp(`(?:^|[^0-9])${mmdd}(?![0-9])`);
    const sellsOnDate = (sell) => typeof sell === "string"
      ? sell.split(/[；;]/).map((part) => part.trim()).filter((part) => dayToken.test(part)).join("；")
      : "";
    const newOps = [];
    const followOps = [];
    for (const row of rows) {
      if (!row?.d || row.d > date) continue;
      const { d, name, code, pos, buy, sell, ret, summary } = row;
      const detail = sellsOnDate(sell);
      if (d === date) newOps.push({ name, code, pos, buy, sell: detail, ret, summary });
      else if (detail) {
        const openMs = parseIsoDay(d);
        if (Number.isFinite(openMs) && targetMs - openMs > 0 && targetMs - openMs <= maxHoldMs) {
          followOps.push({ name, code, pos, openDate: d, detail, ret });
        }
      }
    }
    const byPosDesc = (a, b) => (Number.isFinite(b.pos) ? b.pos : -1) - (Number.isFinite(a.pos) ? a.pos : -1);
    newOps.sort(byPosDesc);
    followOps.sort(byPosDesc);
    return { date, totalPosition: dayInfo?.totalPosition ?? null, noNewPosition: Boolean(dayInfo?.noNewPosition), newOps, followOps };
  }

  const dimensionText = (value) => value ? esc(value) : '<span class="rv-blank" aria-label="未记录">—</span>';

  function operationReturn(ret) {
    if (!Number.isFinite(ret)) return "";
    const direction = tone(ret);
    return `<span class="rv-operation-return${direction ? " " + direction : ""}">${esc(pct(ret * 100))}</span>`;
  }

  function actualCell(day, trades) {
    const label = '<b class="rv-mobile-label">实际操作</b>';
    const operations = extractDayOperations(trades, day.date);
    if (!operations) return label + dimensionText(day.actual);
    const { totalPosition, noNewPosition, newOps, followOps } = operations;
    const recap = [
      Number.isFinite(totalPosition) ? `总仓位 ${(totalPosition * 100).toFixed(1)}%` : "",
      newOps.length ? `新建 ${newOps.length} 笔` : noNewPosition ? "无新建仓" : "",
      followOps.length ? `卖出/做T ${followOps.length} 笔` : "",
    ].filter(Boolean);
    if (!recap.length) return label + dimensionText(day.actual);
    const entries = newOps.map(({ name, code, pos, buy, sell, ret }) => {
      const position = Number.isFinite(pos) ? `<span class="rv-operation-pill">${esc((pos * 100).toFixed(1) + "%")}</span>` : "";
      const actions = [buy && `买：${buy}`, sell && `卖：${sell}`].filter(Boolean).join(" · ");
      return `<li><div class="rv-operation-head"><strong>${esc(name || code)}</strong>${position}${operationReturn(ret)}</div>
        ${actions ? `<div class="rv-operation-detail">${esc(actions)}</div>` : ""}</li>`;
    });
    for (const { name, code, pos, detail, ret } of followOps) {
      const position = Number.isFinite(pos) ? `<span class="rv-operation-pill">${esc((pos * 100).toFixed(1) + "%")}</span>` : "";
      entries.push(`<li><div class="rv-operation-head"><span class="rv-operation-pill">卖/T</span><strong>${esc(name || code)}</strong>${position}${operationReturn(ret)}</div>
        <div class="rv-operation-detail">${esc(detail)}</div></li>`);
    }
    return `${label}<div class="rv-operations">
      <div class="rv-operation-summary">${recap.map((text) => `<span>${esc(text)}</span>`).join("")}</div>
      ${entries.length ? `<ul class="rv-operation-list">${entries.join("")}</ul>` : noNewPosition ? '<p class="rv-operation-detail">当日无新建仓（未见成交记录）</p>' : ""}
      ${day.actual ? `<p class="rv-operation-recap">复盘简记：${esc(day.actual)}</p>` : ""}</div>`;
  }

  function scoreBadge(saved, draft) {
    let score = saved?.score;
    if (draft) score = draft.score === "" || draft.invalidScore ? null : Number(draft.score);
    const level = !Number.isFinite(score) ? "empty" : score >= 80 ? "high" : score >= 60 ? "mid" : "low";
    return `<span class="rv-score rv-score-${level}">${level === "empty" ? "待自评" : score + " 分"}</span>`;
  }

  function scoreMetric(cycle, notes) {
    const scores = cycle.days.map(day => notes.cycles?.[cycle.id]?.[day.id]?.score).filter(Number.isFinite);
    let value = { loading: "读取中", error: "暂未读取" }[notes.mode] || "待自评";
    let tone = "";
    if (scores.length) {
      const tenths = scores.reduce((sum, n) => sum + Math.round(n * 10), 0);
      const avg = Math.round(tenths / scores.length) / 10;
      value = avg.toFixed(1) + " 分";
      tone = avg >= 80 ? " rv-score-text-high" : avg >= 60 ? " rv-score-text-mid" : " rv-score-text-low";
    }
    return `<dt>自评均分</dt><dd${tone ? ` class="${tone.trim()}"` : ""}>${value}</dd><dd class="rv-metric-note">${notes.cycles ? `已评 ${scores.length}/${cycle.days.length} 阶段` : "私网评分"}</dd>`;
  }

  function noteStatus(saved, draft, busy) {
    if (busy) return "保存中…";
    if (draft) return draft.error || "未保存";
    return saved?.updatedAt ? `已保存 · ${saved.updatedAt.slice(11, 16)}` : "尚未填写";
  }

  function noteEditor(cycleId, stageId, notes) {
    const key = cycleId + "/" + stageId;
    const saved = notes.cycles?.[cycleId]?.[stageId];
    const draft = notes.drafts?.get(key);
    const busy = notes.pending?.has(key);
    const badge = scoreBadge(saved, draft);
    if (notes.mode !== "edit") {
      return `<div class="rv-note-readonly"><b>每日自评与反思</b>${badge}
        ${saved?.reflection ? `<p>${esc(saved.reflection)}</p>` : ""}</div>`;
    }
    return `<details class="rv-note" data-rv-note="${esc(stageId)}"${notes.open?.has(key) ? " open" : ""}>
      <summary><b>每日自评与反思</b><span data-rv-badge>${badge}</span></summary>
      <form><div class="rv-note-fields"><label>每日评分<input name="score" type="number" min="0" max="100" step="0.1"
        inputmode="decimal" value="${esc(draft?.score ?? saved?.score ?? "")}"></label>
        <div class="rv-presets" role="group" aria-label="快捷评分">${[90, 80, 70, 60, 40, ""].map(value =>
          `<button type="button" data-rv-preset="${value}">${value === "" ? "清空" : value}</button>`).join("")}</div></div>
        <label>个人反思<textarea name="reflection" rows="2" placeholder="补充当日复盘反思、心态变化或执行偏差…">
${esc(draft?.reflection ?? saved?.reflection ?? "")}</textarea></label>
        <div class="rv-note-actions"><span role="status" data-rv-status>${esc(noteStatus(saved, draft, busy))}</span>
          <button type="submit" title="Ctrl+Enter 保存"${busy || !draft ? " disabled" : ""}>保存</button></div>
      </form></details>`;
  }

  function comparison(cycle, state, notes, trades) {
    const notices = { readonly: "每日评分与反思在天枢私网版（NAS）支持编辑与持久保存",
      loading: "正在读取私网自评…", error: "暂时无法读取私网自评。" };
    return `<section class="rv-section rv-compare"><div class="rv-section-head"><h3>逐日四维对照</h3>
        <button type="button" data-rv-jump="charts" class="rv-link">查看联动 K 线</button></div>
      ${notices[notes.mode] ? `<p class="rv-note-notice" role="status">${notices[notes.mode]}${notes.mode === "error" ? '<button type="button" class="rv-link" data-rv-reload-notes>重新读取</button>' : ""}</p>` : ""}
      <table class="rv-table" aria-label="逐日四维核心对比"><thead><tr>${dimensions.map(([, label]) => `<th scope="col">${label}</th>`).join("")}</tr></thead>
        ${cycle.days.map((d) => `<tbody data-rv-row="${esc(d.id)}" class="${state.dayId === d.id ? "is-current" : ""}">
          <tr><th scope="rowgroup" colspan="4"><div class="rv-row-head"><button type="button" data-rv-stage="${esc(d.id)}" aria-pressed="${state.dayId === d.id}">
              ${d.date ? `<b>${esc(d.id)}</b><time datetime="${esc(d.date)}">${esc(shortDate(d.date))}</time>` : ""}
              <strong>${esc(d.stage)}${d.id === "D1" ? " ★" : ""}</strong></button><span class="rv-tag">${esc(d.tag)}</span></div></th></tr>
          <tr class="rv-values">${dimensions.map(([key, label]) => key === "actual"
            ? `<td data-rv-actual-cell="${esc(d.id)}">${actualCell(d, trades)}</td>`
            : `<td><b class="rv-mobile-label">${label}</b>${dimensionText(d[key])}</td>`).join("")}</tr>
          <tr><td colspan="4" class="rv-takeaway"><b>动作复盘</b>${esc(d.takeaway)}
            ${d.date ? '<button type="button" class="rv-link" data-rv-jump="allocation">对照当日仓位</button>' : ""}</td></tr>
          <tr><td colspan="4">${noteEditor(cycle.id, d.id, notes)}</td></tr></tbody>`).join("")}
      </table></section>`;
  }

  function allocationBar(day, cycle) {
    let used = 0;
    const segments = day.allocation.map((a) => {
      const amount = Math.min(100 - used, Math.max(0, Number.isFinite(a.pct) ? a.pct : 0));
      const x = used;
      used += amount;
      const slot = cycle.stocks.findIndex((s) => s.id === a.key);
      return `<rect x="${x}" width="${amount}" height="6" class="rv-alloc-${slot < 0 ? "flex" : slot % 3}"><title>${esc(a.label)} ${amount}%</title></rect>`;
    });
    const labels = day.allocation.map((a) => `${a.label} ${a.pct}%`);
    if (used < 100) labels.push(`未指定 ${100 - used}%`);
    return `<svg class="rv-alloc" viewBox="0 0 100 6" preserveAspectRatio="none" role="img" aria-label="${esc(labels.join("、"))}">
      <rect width="100" height="6" class="rv-unassigned"/>${segments.join("")}</svg><span class="rv-alloc-label">${esc(labels.join(" · "))}</span>`;
  }

  function dayDetail(cycle, state) {
    const day = cycle.days.find((d) => d.id === state.dayId);
    if (!day?.date) {
      const exit = state.dayId === "exit";
      return `<strong>${esc(exit ? cycle.exit.label : day?.stage)}</strong><p>${esc(exit ? cycle.exit.signal : day?.forecast)}</p>
        <small>${esc(shortDate(state.date))} K 线作参照 · ${exit ? "条件触发时执行" : "周期启动前"}</small>`;
    }
    return `<div class="rv-detail-head"><strong>${esc(day.id)} · ${esc(shortDate(day.date))}　${esc(day.stage)}</strong><span class="rv-tag">${esc(day.tag)}</span></div>
      <div class="rv-pair"><div><b>最佳仓位结构</b>${allocationBar(day, cycle)}</div>
      <div><b>实际动作</b><p>${esc(day.actual)}</p></div></div><p class="rv-detail-note">${esc(day.takeaway)}</p>`;
  }

  function positions(cycle, state) {
    return `<section class="rv-section"><div class="rv-section-head"><h3>仓位与动作重心</h3><small>按日对照</small></div>
      <div class="rv-detail" data-rv-detail tabindex="-1">${dayDetail(cycle, state)}</div>
      <div class="rv-positions" role="group" aria-label="逐日仓位结构对比"><div class="rv-pos-head"><span>日期</span><span>最佳仓位</span><span>实际动作重心</span></div>
      ${cycle.days.filter((d) => d.date).map((d) => `<button type="button" data-rv-stage="${esc(d.id)}" aria-pressed="${state.dayId === d.id}" class="rv-pos-row">
        <span><strong>${esc(d.id)}</strong><small>${esc(shortDate(d.date))}</small></span>
        <span>${allocationBar(d, cycle)}</span><span>${esc(d.actionFocus)}</span></button>`).join("")}</div>
      <p class="rv-footnote">仓位条按复盘给出的比例绘制。实际动作按当日记录列示，未记录成交占比。</p>
    </section>`;
  }

  function discipline(cycle, state) {
    return `<section class="rv-section rv-rules"><div><div class="rv-section-head"><h3>节点与撤退信号</h3></div>
      <dl class="rv-rule-list">${cycle.rules.map((r, i) => `<div${i === cycle.rules.length - 1 ? ` class="rv-exit${state.dayId === "exit" ? " is-current" : ""}" data-rv-exit tabindex="-1"` : ""}>
        <dt>${esc(r.title)}</dt><dd>${esc(r.text)}</dd></div>`).join("")}</dl></div>
      <div><div class="rv-section-head"><h3>三大执行纪律</h3></div><dl class="rv-rule-list rv-disciplines" tabindex="-1">${cycle.disciplines.map((r) => `<div>
        <dt>${esc(r.title)}</dt><dd><b class="rv-permit">可做</b>${esc(r.allowed)}</dd><dd><b class="rv-limit">边界</b>${esc(r.boundary)}</dd></div>`).join("")}</dl></div></section>`;
  }

  function renderView(data, state, notes = { mode: "readonly" }, trades = null) {
    const cycle = data.cycles.find((c) => c.id === state.cycleId);
    return `<article class="rv-desk"><header class="rv-mast"><div><h2>周期复盘</h2><span>小周期动作反思</span></div>
      <label>复盘周期<select data-rv-cycle>${data.cycles.map((c) => `<option value="${esc(c.id)}"${c.id === cycle.id ? " selected" : ""}>${esc(c.title)}</option>`).join("")}</select></label></header>
      <nav class="rv-shortcuts" aria-label="复盘章节"><button type="button" data-rv-jump="charts">行情图</button><button type="button" data-rv-jump="stage">周期节奏</button><button type="button" data-rv-jump="day">逐日对照</button><button type="button" data-rv-jump="allocation">仓位与动作</button><button type="button" data-rv-jump="rules">执行纪律</button></nav>
      <div class="rv-workspace">${chartColumn(cycle, data.instruments, state)}
      <div class="rv-journal"><section class="rv-section rv-overview"><div class="rv-section-head"><h3>周期节奏</h3>
        <button type="button" class="rv-link" data-rv-jump="day">定位选中日</button></div>
        ${rhythm(cycle, state)}<dl class="rv-metrics">${cycle.metrics.map((m) => `<div><dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd><dd class="rv-metric-note">${esc(m.detail)}</dd></div>`).join("")}
        <div data-rv-score-metric>${scoreMetric(cycle, notes)}</div></dl></section>
        ${comparison(cycle, state, notes, trades)}${positions(cycle, state)}${discipline(cycle, state)}</div></div></article>`;
  }

  const chartPrice = (value, asset) => Number.isFinite(value) ? value.toFixed(asset?.kind === "index" ? 3 : 2) : "—";
  function chartVolume(value, asset) {
    if (!Number.isFinite(value)) return "—";
    const unit = asset.rawCode.startsWith("ths") ? "股" : "手";
    if (value >= 1e8) return (value / 1e8).toFixed(2) + "亿" + unit;
    if (value >= 1e4) return (value / 1e4).toFixed(2) + "万" + unit;
    return value + unit;
  }

  function chartQuote(asset, bar) {
    const date = (bar?.date || "").replace(/-/g, ".");
    const change = bar?.pctChg;
    const tone = change > 0 ? "rvc-gain" : change < 0 ? "rvc-loss" : "";
    const prio = indexPriority(asset);
    const tagHtml = prio ? `<span class="rv-idx-tag is-${esc(prio.tone)}" title="${esc(prio.note)}">${esc(prio.tag)}</span>` : "";
    const metric = (label, value, kind = "") => `<span class="rvc-stat ${kind}"><span>${label}</span><b>${value}</b></span>`;
    return `<div class="rvc-caption">
        ${tagHtml}<strong>${esc(prio?.displayName || asset.name)}</strong><time datetime="${esc(bar?.date)}">${esc(date)}</time>
        <span class="rvc-last"><span>收</span> ${chartPrice(bar?.close, asset)}</span>
        <b class="rvc-change ${tone}">${pct(change)}</b>
      </div><div class="rvc-quotes">
        ${metric("开", chartPrice(bar?.open, asset))}${metric("高", chartPrice(bar?.high, asset))}${metric("低", chartPrice(bar?.low, asset))}
        ${metric("MA5", chartPrice(bar?.ma5), "rvc-key5")}${metric("MA10", chartPrice(bar?.ma10), "rvc-key10")}
        ${metric("量", chartVolume(bar?.volume, asset))}
      </div>`;
  }

  function chartScale(bars, compact) {
    const prices = bars.flatMap(bar => [bar.low, bar.high, bar.ma5, bar.ma10]).filter(Number.isFinite);
    const bottom = Math.min(...prices), top = Math.max(...prices);
    const padding = (top - bottom || Math.max(Math.abs(top) * 0.01, 0.01)) * 0.1;
    const min = bottom - padding, max = top + padding;
    const target = (max - min) / (compact ? 2 : 3);
    const magnitude = 10 ** Math.floor(Math.log10(target));
    const step = [1, 2, 2.5, 5, 10].map(n => n * magnitude)
      .reduce((best, n) => Math.abs(n - target) < Math.abs(best - target) ? n : best);
    const ticks = [];
    for (let i = Math.ceil(min / step); i <= Math.floor(max / step); i++) ticks.push(i * step);
    return { min, max, ticks };
  }

  function renderReviewChart(asset, windowBars, cycle, selectedDate, { compact = false } = {}) {
    const bars = windowBars.filter(bar => [bar.open, bar.high, bar.low, bar.close, bar.volume].every(Number.isFinite));
    if (!bars.length) return '<p class="rvc-empty">该窗口暂无日线数据。</p>';
    const symbol = asset.rawCode;
    const stock = asset.kind === "stock";
    const days = new Map(cycle.days.filter(day => day.date).map(day => [day.date, day]));
    const width = 466, left = 6, right = 392, plotTop = compact ? 20 : 23;
    const priceBottom = compact ? 70 : 137, volTop = priceBottom + 7;
    const volBottom = volTop + (compact ? 16 : 29), height = volBottom + (compact ? 17 : 33);
    const span = (right - left) / bars.length;
    const x = i => left + (i + 0.5) * span;
    const coord = n => Number(n.toFixed(3));
    const scale = chartScale(bars, compact);
    const y = price => plotTop + (scale.max - price) / (scale.max - scale.min) * (priceBottom - plotTop);
    const peakVolume = Math.max(1, ...bars.map(bar => bar.volume));
    const grid = scale.ticks.map(tick => `<path class="rvc-grid" d="M${left},${coord(y(tick))}H${right}"/>
      <text class="rvc-axis" x="${right + 5}" y="${coord(y(tick) + 4)}">${stock ? chartPrice(tick) : coord(tick)}</text>`).join("");
    const guides = [
      { date: cycle.start, label: "爆发日", side: "end" },
      { date: cycle.weekStart, label: "本周起", side: "start" }
    ].map(({ date, label, side }) => {
      const i = bars.findIndex(bar => bar.date === date);
      if (i < 0) return "";
      const pos = coord(x(i));
      const anchor = side === "end" && pos < 80 ? "start" : side;
      const labelX = pos + (anchor === "start" ? 3 : -3);
      return `<g class="rvc-guide"><path d="M${pos},16V${volBottom}"/>
        <text x="${labelX}" y="12" text-anchor="${anchor}">${esc(shortDate(date))} ${label}</text></g>`;
    }).join("");
    const bands = bars.map((bar, i) => {
      if (bar.date < cycle.start || bar.date > cycle.end) return "";
      return `<rect class="rvc-period ${bar.date === cycle.start ? "rvc-start" : ""}"
        x="${coord(left + i * span)}" y="${plotTop}" width="${coord(span)}" height="${volBottom - plotTop}"/>`;
    }).join("");
    const selectedInWindow = bars.some(bar => bar.date === selectedDate);
    const candleHalf = Math.min(span * 0.25, 12);
    const candles = bars.map((bar, i) => {
      const pos = coord(x(i)), selected = bar.date === selectedDate;
      const change = bar.close === bar.open ? bar.pctChg : bar.close - bar.open;
      const direction = change > 0 ? "rvc-rise" : change < 0 ? "rvc-fall" : "rvc-flat";
      const hi = Math.max(bar.close, bar.open), lo = Math.min(bar.close, bar.open);
      const bodyTop = coord(y(hi)), bodyHeight = coord(y(lo) - y(hi));
      // 一字板和十字星用昨收涨跌判断颜色。
      const body = bodyHeight < 1.3
        ? `<path class="rvc-doji" d="M${coord(pos - candleHalf)},${bodyTop}h${coord(candleHalf * 2)}"/>`
        : `<rect class="rvc-body" x="${coord(pos - candleHalf)}" y="${bodyTop}" width="${coord(candleHalf * 2)}" height="${bodyHeight}"/>`;
      const day = days.get(bar.date);
      const event = stock && day?.events?.[symbol];
      const ey = coord(y(bar.high) - 5);
      const dot = event ? `<path class="rvc-diamond" d="M${pos},${ey - 2.8}l2.8,2.8 -2.8,2.8 -2.8,-2.8z"/>` : "";
      const volumeHeight = bar.volume / peakVolume * (volBottom - volTop);
      const tickDay = day ? esc(day.id) : "";
      const fullDate = !compact && (bars.length <= 8 || i === 0 || i === bars.length - 1 || i % 3 === 0);
      const dateText = fullDate ? `<text class="rvc-date" x="${pos}" y="${volBottom + 28}">${esc(shortDate(bar.date))}</text>` : "";
      const desc = `${asset.name}，${bar.date}，开 ${chartPrice(bar.open, asset)}，高 ${chartPrice(bar.high, asset)}，低 ${chartPrice(bar.low, asset)}，收 ${chartPrice(bar.close, asset)}，涨跌 ${pct(bar.pctChg)}，成交量 ${chartVolume(bar.volume, asset)}，MA5 ${chartPrice(bar.ma5)}，MA10 ${chartPrice(bar.ma10)}${event ? "，" + day.id + " " + event : ""}`;
      return `<g class="rvc-day ${direction}" data-chart-date="${esc(bar.date)}" role="button"
        tabindex="${selected || (!selectedInWindow && i === 0) ? 0 : -1}" aria-pressed="${selected}" aria-label="${esc(desc)}">
        <rect class="rvc-hit" x="${coord(left + i * span)}" y="${plotTop}" width="${coord(span)}" height="${height - plotTop}"/>
        <path class="rvc-cursor" d="M${pos},${plotTop}V${volBottom}"/>
        <path class="rvc-wick" d="M${pos},${coord(y(bar.high))}V${coord(y(bar.low))}"/>${body}${dot}
        <rect class="rvc-volume" x="${coord(pos - candleHalf)}" width="${coord(candleHalf * 2)}" y="${coord(volBottom - volumeHeight)}" height="${coord(volumeHeight)}"/>
        <text class="rvc-day-label" x="${pos}" y="${volBottom + 12}">${tickDay}</text>${dateText}</g>`;
    }).join("");
    const averages = ["ma5", "ma10"].map(key => {
      let start = true, path = "";
      bars.forEach((bar, i) => {
        if (!Number.isFinite(bar[key])) { start = true; return; }
        path += `${start ? "M" : "L"}${coord(x(i))},${coord(y(bar[key]))}`;
        start = false;
      });
      return `<path class="rvc-average rvc-${key}" pathLength="1" d="${path}"/>`;
    }).join("");
    const events = stock ? bars.map(bar => {
      const day = days.get(bar.date);
      const label = day?.events?.[symbol];
      if (!label) return "";
      return `<button type="button" data-chart-date="${esc(bar.date)}" aria-pressed="${bar.date === selectedDate}">
        <b>${esc(day.id)}</b> ${esc(label)}</button>`;
    }).join("") : "";
    const bar = asset.bars.find(item => item.date === selectedDate);
    return `<figure class="rvc-chart${compact ? " rvc-compact" : ""}" data-chart-symbol="${esc(symbol)}">
      <figcaption data-chart-quote>${chartQuote(asset, bar)}</figcaption>
      <svg viewBox="0 0 ${width} ${height}" role="group" aria-label="${esc(asset.name)}日线、均线和成交量">
        ${bands}${grid}${guides}
        <path class="rvc-divider" d="M${left},${volTop - 3.5}H${right}M${left},${volBottom}H${right}"/>
        <text class="rvc-axis" x="${right + 5}" y="${volTop + 8}"><title>窗口最高成交量</title>${chartVolume(peakVolume, asset)}</text>
        ${candles}${averages}
      </svg>
      ${events ? `<div class="rvc-events" aria-label="个股事件">${events}</div>` : ""}

    </figure>`;
  }

  // 原位更新，保留当前指针与键盘焦点。
  function updateReviewCharts(root, instruments, date) {
    root.querySelectorAll("[data-chart-symbol]").forEach(figure => {
      const asset = instruments[figure.dataset.chartSymbol];
      if (!asset) return;
      const bar = asset.bars.find(item => item.date === date);
      const quoteEl = figure.querySelector("[data-chart-quote]");
      if (quoteEl) quoteEl.innerHTML = chartQuote(asset, bar);
      let first = null, active = null;
      figure.querySelectorAll("[data-chart-date]").forEach(control => {
        const selected = control.dataset.chartDate === date;
        control.setAttribute("aria-pressed", String(selected));
        if (control.classList.contains("rvc-day")) {
          if (!first) first = control;
          if (selected) active = control;
          control.setAttribute("tabindex", selected ? "0" : "-1");
        }
      });
      if (!active && first) first.setAttribute("tabindex", "0");
    });
  }

  function mount(host, { nas = false, trades = null } = {}) {
    if (!host) return;
    unmount(host);
    const controller = new AbortController();
    const { signal } = controller;
    let currentTrades = nas ? trades : null;
    let data, state, cycle;
    sessions.set(host, { controller, refreshTrades });
    const bars = () => data.instruments[state.indexId].bars;
    const notes = { mode: nas ? "loading" : "readonly", cycles: null, drafts: new Map(), pending: new Set(), open: new Set() };
    const privateRequest = { credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store" };
    const REQUEST_TIMEOUT_MS = 15000;
    async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
      if (typeof AbortController !== "function" || typeof setTimeout !== "function") {
        return await fetch(url, { ...options, signal });
      }
      const reqCtrl = new AbortController();
      const onParentAbort = () => reqCtrl.abort();
      if (signal.aborted) reqCtrl.abort();
      else signal.addEventListener?.("abort", onParentAbort, { once: true });
      const timer = setTimeout(() => reqCtrl.abort(), timeoutMs);
      try {
        return await fetch(url, { ...options, signal: reqCtrl.signal });
      } finally {
        clearTimeout(timer);
        signal.removeEventListener?.("abort", onParentAbort);
      }
    }
    async function readJsonSafe(resp) {
      try { return await resp.json(); } catch (_) { return null; }
    }

    function refreshTrades(nextTrades) {
      if (!nas || nextTrades === currentTrades) return;
      currentTrades = nextTrades;
      if (!cycle) return;
      const days = new Map(cycle.days.map((day) => [day.id, day]));
      for (const cell of host.querySelectorAll("[data-rv-actual-cell]")) {
        const day = days.get(cell.dataset.rvActualCell);
        if (!day) continue;
        const html = actualCell(day, currentTrades);
        if (cell.innerHTML !== html) cell.innerHTML = html;
      }
    }

    function render() {
      // 布局变更才替换整页；保留键盘操作位置和左栏内部滚动位置。
      const focused = host.ownerDocument.activeElement;
      const attribute = focused && host.contains(focused) && focused.getAttributeNames().find((key) => key.startsWith("data-rv-"));
      const value = attribute && focused.getAttribute(attribute);
      const focusRegion = attribute && [".rv-table", ".rv-positions", ".rv-rhythm"].find((selector) => focused.closest(selector));
      const column = host.querySelector(".rv-charts");
      const scroll = column?.scrollTop || 0;
      host.innerHTML = renderView(data, state, notes, currentTrades);
      const nextColumn = host.querySelector(".rv-charts");
      if (nextColumn) nextColumn.scrollTop = scroll;
      if (attribute) {
        const region = focusRegion ? host.querySelector(focusRegion) : host;
        Array.from(region.querySelectorAll(`[${attribute}]`)).find((e) => e.getAttribute(attribute) === value)?.focus({ preventScroll: true });
      }
    }

    async function readNotes() {
      if (!nas || signal.aborted) return;
      try {
        const response = await fetchWithTimeout(NOTES_URL, { ...privateRequest, headers: { "X-CEO-Hub": "1" } });
        if (response.status === 403) {
          notes.mode = "readonly";
        } else {
          if (!response.ok) throw new Error();
          const doc = await readJsonSafe(response);
          if (!doc?.ok || doc.notes?.schemaVersion !== 1 || !doc.notes.cycles || typeof doc.notes.cycles !== "object" || Array.isArray(doc.notes.cycles)) throw new Error();
          notes.cycles = doc.notes.cycles;
          notes.mode = doc.writable === true ? "edit" : "readonly";
        }
      } catch {
        notes.mode = "error";
      }
      if (!signal.aborted) render();
    }

    function refreshNote(stageId) {
      const editor = host.querySelector(`[data-rv-note="${CSS.escape(stageId)}"]`);
      if (!editor) return;
      const key = cycle.id + "/" + stageId;
      const saved = notes.cycles?.[cycle.id]?.[stageId], draft = notes.drafts.get(key);
      editor.querySelector("[data-rv-badge]").innerHTML = scoreBadge(saved, draft);
      editor.querySelector("[data-rv-status]").textContent = noteStatus(saved, draft, notes.pending.has(key));
      editor.querySelector("[type=submit]").disabled = notes.pending.has(key) || !draft;
    }

    function editNote(editor) {
      if (notes.mode !== "edit") return;
      const stageId = editor.dataset.rvNote;
      const { score, reflection } = editor.querySelector("form").elements;
      notes.drafts.set(cycle.id + "/" + stageId, { score: score.value, reflection: reflection.value, invalidScore: !score.validity.valid });
      refreshNote(stageId);
    }

    async function saveNote(stageId) {
      const cycleId = cycle.id, key = cycleId + "/" + stageId;
      const draft = notes.drafts.get(key);
      if (notes.mode !== "edit" || !draft || notes.pending.has(key)) return;
      const score = draft.score === "" ? null : Number(draft.score);
      if (draft.invalidScore || (score !== null && !(score >= 0 && score <= 100 && Number.isInteger(score * 10)))) {
        draft.error = "评分须为 0–100，最多一位小数";
      } else if ([...draft.reflection].length > 4000) {
        draft.error = "个人反思最多 4000 字";
      } else {
        notes.pending.add(key);
        refreshNote(stageId);
        try {
          const response = await fetchWithTimeout(NOTES_URL, { ...privateRequest, method: "POST",
            headers: { "Content-Type": "application/json", "X-CEO-Hub": "1" },
            body: JSON.stringify({ cycleId, stageId, score, reflection: draft.reflection }) });
          if (!response.ok) throw new Error();
          const parsed = await readJsonSafe(response);
          const ok = parsed?.ok, saved = parsed?.saved;
          if (signal.aborted) return;
          if (!ok || saved?.cycleId !== cycleId || saved.stageId !== stageId || saved.score !== score ||
              saved.reflection !== draft.reflection || typeof saved.updatedAt !== "string") throw new Error();
          // 并行保存不同日期时，只合入本次回执，保留其它日期已确认的编辑。
          (notes.cycles[cycleId] ??= {})[stageId] = saved;
          if (notes.drafts.get(key) === draft) notes.drafts.delete(key);
          const metricEl = cycle.id === cycleId ? host.querySelector("[data-rv-score-metric]") : null;
          if (metricEl) metricEl.innerHTML = scoreMetric(cycle, notes);
        } catch (err) {
          draft.error = err?.name === "AbortError" ? "保存超时，可重试" : "保存失败，可重试";
        } finally {
          notes.pending.delete(key);
        }
      }
      if (!signal.aborted && cycle.id === cycleId) refreshNote(stageId);
    }

    host.addEventListener("toggle", event => {
      const editor = event.target;
      if (editor.dataset.rvNote && host.contains(editor)) {
        const key = cycle.id + "/" + editor.dataset.rvNote;
        if (editor.open) notes.open.add(key);
        else notes.open.delete(key);
      }
    }, { signal, capture: true });
    host.addEventListener("input", event => {
      const editor = event.target.closest("[data-rv-note]");
      if (editor) editNote(editor);
    }, { signal });
    host.addEventListener("submit", event => {
      const editor = event.target.closest("[data-rv-note]");
      if (editor) { event.preventDefault(); return saveNote(editor.dataset.rvNote); }
    }, { signal });

    function select(next) {
      if (next.date === state.date && next.dayId === state.dayId && next.window === state.window) return;
      const needsLayout = next.window !== state.window;
      state = next;
      if (needsLayout) { render(); return; }
      updateReviewCharts(host, data.instruments, state.date);
      host.querySelectorAll("[data-rv-stage]").forEach((e) => e.setAttribute("aria-pressed", String(e.dataset.rvStage === state.dayId)));
      host.querySelectorAll("[data-rv-row]").forEach((e) => e.classList.toggle("is-current", e.dataset.rvRow === state.dayId));
      host.querySelector("[data-rv-exit]")?.classList.toggle("is-current", state.dayId === "exit");
      host.querySelector("[data-rv-detail]").innerHTML = dayDetail(cycle, state);
      host.querySelector("[data-rv-stock-note]").innerHTML = stockNote(cycle, state);
    }

    function chartDay(event) {
      const hit = event.target.closest?.("[data-chart-date]");
      if (hit && state) select(selectDate(state, hit.dataset.chartDate, cycle, bars()));
    }
    for (const event of ["pointerover", "focusin"]) host.addEventListener(event, chartDay, { signal });

    host.addEventListener("keydown", (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        const editor = event.target.closest("[data-rv-note]");
        if (editor) { event.preventDefault(); return saveNote(editor.dataset.rvNote); }
      }
      const hit = event.target.closest?.("[data-chart-date]");
      if (!hit || !state) return;
      if (event.key === " " || event.key === "Enter") { event.preventDefault(); chartDay(event); return; }
      if (!hit.classList.contains("rvc-day")) return;
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const figure = hit.closest("[data-chart-symbol]");
      if (!figure) return;
      const hits = Array.from(figure.querySelectorAll(".rvc-day"));
      const index = hits.findIndex((candle) => candle.dataset.chartDate === hit.dataset.chartDate);
      if (index < 0) return;
      const target = event.key === "Home" ? hits[0] : event.key === "End" ? hits.at(-1) : hits[index + (event.key === "ArrowLeft" ? -1 : 1)];
      target?.focus({ preventScroll: true });
    }, { signal });

    host.addEventListener("click", (event) => {
      if (event.target.closest("[data-rv-retry]")) { mount(host, { nas, trades: currentTrades }); return; }
      if (!state) return;
      if (event.target.closest("[data-rv-reload-notes]")?.dataset.rvReloadNotes !== undefined && notes.mode === "error") {
        notes.mode = "loading"; render(); return readNotes();
      }
      const editor = event.target.closest("[data-rv-note]");
      if (editor?.dataset.rvNote) {
        const preset = event.target.closest("[data-rv-preset]");
        if (preset && notes.mode === "edit") {
          editor.querySelector("form").elements.score.value = preset.dataset.rvPreset;
          editNote(editor);
        }
        return;
      }
      const el = event.target.closest("[data-rv-stage],[data-rv-row],button,[data-chart-date]");
      if (!el) return;
      const d = el.dataset;
      if (d.chartDate) { chartDay(event); return; }
      if (d.rvStage || d.rvRow) { select(selectStage(state, d.rvStage || d.rvRow, cycle, bars())); return; }
      if (d.rvJump) {
        const destinations = { charts: ".rv-window button[aria-pressed=true]", stage: ".rv-rhythm [aria-pressed=true]",
          allocation: "[data-rv-detail]", rules: ".rv-disciplines", day: state.dayId === "exit" ? "[data-rv-exit]" : ".rv-table .is-current button" };
        const target = host.querySelector(destinations[d.rvJump]);
        if (target) { target.scrollIntoView({ block: "center" }); target.focus({ preventScroll: true }); }
        return;
      }
      if (d.rvIndex) { state.indexId = d.rvIndex; state.display = "single"; }
      else if (d.rvStock) state.stockId = d.rvStock;
      else if (d.rvDisplay) state.display = d.rvDisplay;
      else if (d.rvWindow) {
        state.window = d.rvWindow;
        const visible = filterBars(bars(), cycle, state.window);
        if (!visible.some((bar) => bar.date === state.date) && visible.length) state = selectDate(state, visible[0].date, cycle, bars());
      } else return;
      render();
    }, { signal });

    host.addEventListener("change", (event) => {
      if (!event.target.matches("[data-rv-cycle]")) return;
      const nextCycle = data.cycles.find((c) => c.id === event.target.value);
      if (!nextCycle) return;
      cycle = nextCycle;
      state = initialState(cycle);
      render();
    }, { signal });

    async function load() {
      try {
        if (!cachedData) {
          host.innerHTML = '<p class="rv-status" role="status">正在读取本地复盘行情…</p>';
          const response = await fetchWithTimeout(DATA_URL, { credentials: "same-origin" });
          if (!response.ok) throw new Error("行情资源不可用");
          const loaded = await readJsonSafe(response);
          if (signal.aborted) return;
          if (!loaded?.cycles?.length || !loaded.instruments) throw new Error("复盘数据不完整");
          cachedData = loaded;
        }
        data = cachedData;
        cycle = data.cycles[0];
        state = initialState(cycle);
        render();
        if (nas) await readNotes();
      } catch (error) {
        if (signal.aborted) return;
        cachedData = undefined;
        host.innerHTML = '<p class="rv-status" role="alert">周期复盘数据读取失败。<button type="button" data-rv-retry>重新读取</button></p>';
      }
    }
    return load();
  }

  function updateTrades(host, trades) {
    sessions.get(host)?.refreshTrades(trades);
  }

  function unmount(host) {
    const session = sessions.get(host);
    if (!session) return;
    session.controller.abort();
    sessions.delete(host);
    host.replaceChildren();
  }

  const api = { mount, unmount, updateTrades, extractDayOperations, esc, filterBars, initialState, selectDate, selectStage, indexSummary, renderView, renderReviewChart };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.CEO_FUYAO_REVIEW = api;
})();
