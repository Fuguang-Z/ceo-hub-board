/* 观澜工作台。视图和筛选保存在当前挂载实例，轮询只更新数据区域。 */
(() => {
  "use strict";
  const ORIGINAL = "https://fuguang-z.github.io/ashare-market-state/";
  const LEVEL = ["", "常规", "局部", "行业", "重大", "极重"];
  const DIRECTION = {positive: "利好", negative: "利空", neutral: "中性"};
  const VIEWS = [["overview", "全景"], ["radar", "扶摇雷达"], ["state", "市场状态"], ["news", "消息面"], ["market", "开盘啦盘面"]];
  const PLATES = [["kpl", "开盘啦精选"], ["em_industry", "东财行业"], ["em_concept", "东财概念"]];
  const ALERT_VIEWS = [["severe_abnormal", "严重异动"], ["hot_deviation", "热门股偏离值"], ["key_monitor", "重点监控"]];
  const SEVERE_GROUPS = [["tomorrow_limit_up", "明日触发"], ["today_limit_up", "今日触发"], ["recent_triggered", "近期严重异动"]];
  const RECENT_FILTERS = [["all", "全部"], ["triggered", "触发严重异动"], ["suspended", "被停牌"]];
  const ICONS = {
    refresh: '<path d="M19 10a7.2 7.2 0 1 0 .1 4M19 4v6h-6"/>',
    external: '<path d="M7 17 17 7M7 7h10v10"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    tide: '<path d="M2 9q4-4 8 0t8 0l4-2M2 15q4-4 8 0t8 0l4-2"/>'
  };
  const icon = name => `<svg class="gl-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  const scalar = v => typeof v === "string" || typeof v === "number" ? String(v) : "";
  const esc = value => scalar(value).replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  const list = value => Array.isArray(value) ? value : [];
  const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const records = value => list(value).filter(isRecord);
  const number = v => scalar(v).trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
  const fmt = (v, digits = 0) => number(v) === null ? "—" : Number(v).toLocaleString("zh-CN", {maximumFractionDigits: digits});
  const twoDecimals = new Intl.NumberFormat("zh-CN", {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const fixed = (v, signed = false) => number(v) === null ? "—" : (signed && Number(v) > 0 ? "+" : "") + twoDecimals.format(Number(v));
  const pct = (v, signed = true) => number(v) === null ? "—" : fixed(v, signed) + "%";
  const netFlow = v => number(v) === null ? "—" : fixed(Number(v) / 1e8, true) + "亿";
  const money = v => {
    const amount = number(v);
    if (amount === null) return "—";
    const abs = Math.abs(amount);
    return abs >= 1e8 ? fmt(amount / 1e8, 2) + "亿" : abs >= 1e4 ? fmt(amount / 1e4, 1) + "万" : fmt(amount);
  };
  const tone = v => number(v) > 0 ? "gl-up" : number(v) < 0 ? "gl-down" : "";
  function shanghaiTime(value = new Date()) {
    const local = new Date(new Date(value).getTime() + 8 * 3600000);
    if (!Number.isFinite(local.getTime())) return {date:"", day:NaN, minutes:NaN};
    return {date: local.toISOString().slice(0, 10), day: local.getUTCDay(), minutes: local.getUTCHours() * 60 + local.getUTCMinutes()};
  }
  function tradingWindow(now) {
    const {day, minutes} = shanghaiTime(now);
    return day >= 1 && day <= 5 && ((minutes >= 555 && minutes < 565) || (minutes >= 570 && minutes < 690) || (minutes >= 780 && minutes < 900));
  }
  function shortTime(value, withDay = false) {
    const s = scalar(value);
    const m = s.match(/^(?:\d{4}-(\d{2}-\d{2})[ T])?(\d{2}:\d{2})(?::\d{2})?/);
    return m ? (withDay && m[1] ? m[1] + " " : "") + m[2] : "";
  }
  function stamp(data, now = new Date(), feed = "market") {
    if (!isRecord(data)) return {label: "", kind: ""};
    const isNews = feed === "news", name = isNews ? "快讯" : "盘面";
    const sourceTime = !isNews && data.source_updated_at;
    const stampText = scalar(sourceTime || data.as_of);
    // 旧快照的无时区时间也是上海本地时间；不依赖浏览器所在时区。
    const timestamp = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(stampText);
    const instant = timestamp && validDate(timestamp[1]) ? Date.parse(stampText.replace(" ", "T") + (timestamp[3] ? "" : "+08:00")) : NaN;
    const age = new Date(now).getTime() - instant;
    const time = Number.isFinite(instant) ? new Date(instant + 8 * 3600000).toISOString().slice(5, 16).replace("T", " ") : "";
    const clockLabel = sourceTime ? "行情时间" : "采集";
    const observed = time && age >= 0 ? clockLabel + " " + time : "时间待核";
    if (data.snapshot) return {label: name + "缓存快照 · " + observed, kind: "is-snapshot"};
    if (isNews) return {label: "快讯 · " + observed, kind: ""};

    const date = scalar(data.trade_date), today = shanghaiTime(now);
    const day = validDate(date) ? new Date(date + "T00:00:00Z").getUTCDay() : NaN;
    if (!(day >= 1 && day <= 5) || date > today.date) {
      return {label: "盘面交易日待核 · " + observed, kind: ""};
    }
    if (date < today.date) return {label: date.slice(5) + " 交易日盘面 · " + observed, kind: ""};
    const m = today.minutes;
    const phase = m < 555 ? "盘前" : m < 565 ? "开盘集合竞价" : m < 570 ? "开盘前间隔" :
      m < 690 ? "连续竞价" : m < 780 ? "午休" : m < 897 ? "连续竞价" : m < 900 ? "收盘集合竞价" : "收市时段";
    const active = ["开盘集合竞价", "连续竞价", "收盘集合竞价"].includes(phase);
    const delayed = active && age > 90000;
    return {label: phase + " · " + observed + (delayed ? " · 延迟" : ""), kind: delayed ? "is-snapshot" : ""};
  }
  function validDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const value = new Date(date + "T00:00:00Z");
    return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date;
  }
  function statusHtml(data, feed = "market") {
    const {label, kind} = stamp(data, new Date(), feed);
    return label ? `<span class="gl-status ${kind}">${esc(label)}</span>` : "";
  }
  function safeLink(url) {
    if (typeof url !== "string") return "";
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.href : "";
    } catch { return ""; }
  }
  function link(url, label) {
    const href = safeLink(url);
    return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon("external")}</a>` : "";
  }
  const empty = message => `<p class="gl-empty">${esc(message)}</p>`;
  const namedRow = row => isRecord(row) && typeof row.name === "string" && row.name.trim();
  const newsItem = e => isRecord(e) && /^[1-5]$/.test(scalar(e.level)) && typeof e.title === "string" && e.title.trim();
  // [] 是确认空；非空数组一条都解析不出时，保留上一次成功结果。
  function parsedRows(value, valid) {
    if (!Array.isArray(value)) return null;
    const rows = value.filter(valid);
    return rows.length || !value.length ? rows : null;
  }
  function acceptPart(value, previous, key, notes) {
    if (value !== null && value !== undefined) return value;
    notes[key] = previous == null ? "暂未取得" : "缓存快照";
    return previous ?? null;
  }
  const partNote = (notes, key) => notes?.[key] ? `<small class="gl-alert-note">${esc(notes[key])}</small>` : "";
  function groupRows(incoming, prior, groups, notes) {
    return Object.fromEntries(groups.map(([key]) =>
      [key, acceptPart(parsedRows(incoming?.[key], namedRow), prior?.[key], key, notes)]));
  }
  function controls(action, values, current, label, cls = "") {
    return `<div class="gl-seg ${cls}" role="group" aria-label="${esc(label)}">${values.map(([v, text]) =>
      `<button type="button" data-action="${action}" data-value="${esc(v)}" aria-pressed="${String(v) === String(current)}">${esc(text)}</button>`).join("")}</div>`;
  }
  function selectNews(events, state) {
    const stream = list(events).filter(e => newsItem(e) && (state.direction === "all" || e.direction === state.direction));
    const counts = [0, 0, 0, 0, 0, 0];
    stream.forEach(e => counts[e.level]++);
    const rows = stream.filter(e => !Number(state.level) || Number(e.level) === Number(state.level));
    const latest = (a, b) => scalar(b.latest_time).localeCompare(scalar(a.latest_time));
    rows.sort(state.order === "time" ? latest : (a, b) => b.level - a.level || number(b.impact_score) - number(a.impact_score) || latest(a, b));
    const focus = rows.filter(e => Number(e.level) === 5);
    const regular = [], low = [], extra = [];
    let selected = 0;
    for (const e of rows) {
      if (Number(e.level) === 5) continue;
      if (!Number(state.level) && Number(e.level) === 1) low.push(e);
      else if (!Number(state.level) && Number(e.level) === 2 && ++selected > 8) extra.push(e);
      else regular.push(e);
    }
    return {counts, focus, regular, extra, low};
  }
  const eventId = e => scalar(e.id) || [scalar(e.first_time), e.title].join("/");
  function meta(e) {
    const dir = typeof e.direction === "string" && Object.hasOwn(DIRECTION, e.direction) ? e.direction : "neutral";
    return `<span class="gl-badge" data-level="${Number(e.level)}">L${Number(e.level)} ${LEVEL[e.level]}</span><span class="gl-direction" data-direction="${dir}">${DIRECTION[dir]}</span>`;
  }
  const nonTags = new Set(["A股公告速递", "环球市场情报", "焦点", "宏观", "市场", "公司", "行业", "题材直播"]);
  function labelName(item) {
    const name = scalar(isRecord(item) ? item.name : item).trim();
    return nonTags.has(name) || /^(?:BK\d+|\d{5,6}|[A-Z]{2}\d+)$/i.test(name) ? "" : name;
  }
  const labels = items => [...new Set(list(items).map(labelName).filter(Boolean))];
  function tags(e) {
    return labels([...list(e.sectors), ...list(e.stocks)]).map(esc).join("　");
  }
  function evidence(e) {
    const refs = records(e.source_links).filter(s => scalar(s.source) || safeLink(s.url))
      .sort((a, b) => scalar(a.time).localeCompare(scalar(b.time)));
    return refs.length ? `<ul class="gl-sources-list">${refs.map((s, i) => `<li><time>${esc(shortTime(s.time, true))}</time> <span>${i === 0 ? "首发" : "跟进"}</span> ${link(s.url, s.source || "原文") || esc(s.source || "")}</li>`).join("")}</ul>` : "";
  }
  function titleButton(action, value, opened, body, cls = "") {
    return `<button type="button" class="${cls}" data-action="${action}" data-value="${esc(value)}" aria-expanded="${opened}">${body}</button>`;
  }
  function newsRow(e, state) {
    const id = eventId(e), open = state.openNews.has(id);
    const sources = labels(e.sources);
    const sectors = labels(e.sectors).slice(0, 2);
    const content = `${meta(e)}<time datetime="${esc(e.latest_time)}">${esc(shortTime(e.latest_time, true))}</time><span class="gl-headline"><strong>${esc(e.title)}</strong>${sectors.length ? `<small class="gl-tags">${sectors.map(esc).join("　")}</small>` : ""}</span><span class="gl-sources">${sources.length > 1 ? sources.length + " 源" : esc(sources[0] || "")} ${icon("down")}</span>`;
    return `<article class="gl-news-row" data-level="${Number(e.level)}">${titleButton("news-detail", id, open, content, "gl-scan")}${open ? `<div class="gl-detail">${e.summary ? `<p>${esc(e.summary)}</p>` : ""}<p class="gl-reason">${esc(e.reason)}</p><span class="gl-tags">${tags(e)}</span>${evidence(e)}</div>` : ""}</article>`;
  }
  function focusEvent(e, state) {
    const src = labels(e.sources).map(esc).join("·");
    const id = eventId(e), open = state.openNews.has(id);
    const first = records(e.source_links).find(s => safeLink(s.url));
    return `<article class="gl-focus" data-direction="${e.direction === "negative" ? "negative" : e.direction === "positive" ? "positive" : "neutral"}">
      <div class="gl-meta">${meta(e)}<time datetime="${esc(e.first_time)}">${esc(shortTime(e.first_time, true))} 首发</time><span>${src}</span></div>
      <h3>${titleButton("news-detail", id, open, esc(e.title) + " " + icon("down"))}</h3>
      ${e.summary ? `<p class="${open ? "gl-full-summary" : "gl-summary"}">${esc(e.summary)}</p>` : ""}
      <div class="gl-focus-foot"><span class="gl-reason">${esc(e.reason)}</span><span class="gl-tags">${tags(e)}</span>${first ? link(first.url, "原文") : ""}</div>
      ${open ? `<div class="gl-detail">${evidence(e)}</div>` : ""}</article>`;
  }
  const newsSelections = new WeakMap();
  function renderNews(state) {
    const data = state.news, key = [state.direction, state.level, state.order].join("|");
    let selected = newsSelections.get(state);
    if (!selected || selected.events !== data?.events || selected.key !== key) {
      selected = {events: data?.events, key, groups: selectNews(data?.events, state)};
      newsSelections.set(state, selected);
    }
    const {counts, focus, regular, extra, low} = selected.groups;
    const levels = [["0", "全部"], ...[5, 4, 3, 2, 1].map(v => [String(v), `L${v} ${LEVEL[v]} (${counts[v]})`])];
    function batch(entries, name, row) {
      const pages = Math.ceil(entries.length / 40);
      const page = Math.min(state.newsPages?.[name] || 0, Math.max(0, pages - 1));
      const controls = pages > 1 ? `<div class="gl-seg" role="group" aria-label="消息分页">
        <button type="button" data-action="news-prev" data-value="${name}" data-page="${page - 1}" ${page === 0 ? "disabled" : ""}>上一页</button>
        <span aria-live="polite">${page + 1} / ${pages}</span>
        <button type="button" data-action="news-next" data-value="${name}" data-page="${page + 1}" ${page + 1 >= pages ? "disabled" : ""}>下一页</button></div>` : "";
      return entries.slice(page * 40, (page + 1) * 40).map(e => row(e, state)).join("") + controls;
    }
    function fold(entries, name, label) {
      if (!entries.length) return "";
      const open = state.folds.has(name);
      return `<div class="gl-fold">${titleButton("fold", name, open, `${open ? "收起" : "展开"} ${label}（${entries.length} 条） ${icon("down")}`)}${open ? batch(entries, name, newsRow) : ""}</div>`;
    }
    const rows = batch(focus, "focus", focusEvent) + batch(regular, "regular", newsRow) + fold(extra, "extra", "更多 L2 局部消息") + fold(low, "low", "L1 常规消息");
    return `<header class="gl-head"><h2>消息面汇总</h2><div class="gl-tools">${data?.snapshot ? statusHtml(data, "news") : ""}${controls("window", [["recent", "最新实时"], ["trade_day", "最近交易日"]], state.window, "消息窗口")}</div></header>
      <div class="gl-filters">${controls("level", levels, state.level, "消息等级", "gl-levels")}
        ${controls("direction", [["all", "全部"], ["positive", "利好"], ["negative", "利空"]], state.direction, "消息方向")}
        ${controls("order", [["impact", "按影响力"], ["time", "按时间"]], state.order, "消息排序")}</div>
      <div class="gl-panel">${rows || empty(state.publicView ? "工作台内可查看实时消息。" : !data && !state.newsError ? "正在获取市场快讯…" : !data ? "快讯暂未取得，请刷新重试。" : "当前筛选下暂无消息。")}</div>`;
  }

  function stockChip(s) {
    const name = labelName(s);
    if (!name) return "";
    const sector = labelName(s?.sector);
    return `<span class="gl-stock"><strong>${esc(name)}</strong>${s?.pattern ? `<small class="gl-pattern">${esc(s.pattern)}</small>` : ""}${sector ? `<small class="gl-branch">${esc(sector)}</small>` : ""}</span>`;
  }
  function moodHtml(m, state) {
    if (!isRecord(m)) return "";
    const score = number(m.strength), previous = number(m.previous_strength);
    const delta = score !== null && previous !== null ? score - previous : null;
    const [band, phase] = score === null ? ["", ""] : score >= 75 ? ["up", "高潮"] : score >= 55 ? ["warn", "活跃"] : score >= 30 ? ["info", "分歧"] : ["down", "冰点"];
    const metrics = [
      ["涨 / 跌", `<span class="gl-up">${fmt(m.up)}</span> / <span class="gl-down">${fmt(m.down)}</span>`],
      ["涨停 / 跌停", `<span class="gl-up">${fmt(m.limit_up)}</span> / <span class="gl-down">${fmt(m.limit_down)}</span>`],
      ["炸板 · 炸板率", `${fmt(m.broken)} <small>· ${pct(m.broken_rate, false)}</small>`],
      ["最高连板", number(m.height) === null ? "—" : fmt(m.height) + " 板"],
      ["昨涨停今表现", `<span class="${tone(m.yesterday_return)}">${pct(m.yesterday_return)}</span>`]
    ];
    const up = number(m.up), down = number(m.down);
    const breadth = up !== null && down !== null && up >= 0 && down >= 0 && up + down > 0 ? `<span class="gl-breadth" aria-hidden="true"><i style="width:${up / (up + down) * 100}%"></i><i style="width:${down / (up + down) * 100}%"></i></span>` : "";
    const ladder = records(m.ladder).filter(r => Number.isInteger(number(r.height)) && number(r.height) > 0).sort((a, b) => b.height - a.height);
    return `<div class="gl-panel gl-mood">
      <div class="gl-temperature" data-band="${band}"><h3>${score === null ? "市场情绪" : "情绪强度"}</h3>${score === null ? `<strong class="gl-score">${fmt(m.limit_up)}</strong><span> 家涨停</span>` : `<div class="gl-reading"><strong class="gl-score">${fmt(score, 1)}</strong><span class="gl-phase">${phase}</span></div>
        <div class="gl-scale" aria-hidden="true"><i style="left:${Math.max(0,Math.min(100,score))}%"></i></div>${delta === null ? "" : `<small>较前日 <b class="${tone(delta)}">${delta === 0 ? "持平" : (delta > 0 ? "↑ +" : "↓ ") + fmt(delta, 1)}</b></small>`}`}</div>
      <dl class="gl-metrics">${metrics.map(([label, v], i) => `<div class="gl-metric"><dt>${label}</dt><dd>${v}${i === 0 ? breadth : ""}</dd></div>`).join("")}</dl>
      <div class="gl-ladder" data-scroll="ladder"><h3>连板天梯</h3>${partNote(state.market?.partNotes, "ladder")}${ladder.map(r => {
        const stocks = list(r.stocks).filter(labelName), height = Number(r.height), isLow = height <= 2;
        const opened = state.rungs.has(String(height));
        const title = height === 1 ? "首板" : fmt(height) + "板";
        const rungBand = height >= 4 ? "up" : height === 3 ? "warn" : height === 2 ? "info" : "muted";
        return `<div class="gl-rung" data-band="${rungBand}">${isLow ? titleButton("rung", height, opened, `<b>${title}</b><span>${fmt(stocks.length)} 家 ${icon("down")}</span>`) : `<b>${title}</b>`}${!isLow || opened ? `<span class="gl-rung-stocks">${stocks.map(stockChip).join("")}</span>` : ""}</div>`;
      }).join("") || (state.market?.partNotes?.ladder === "暂未取得" ? "" : '<span class="gl-muted">暂无连板清单</span>')}</div></div>`;
  }
  function sortRows(rows, key, descending) {
    return records(rows).sort((a, b) => {
      const av = number(a[key]), bv = number(b[key]);
      if (av === null || bv === null) return av === bv ? 0 : av === null ? 1 : -1;
      return descending ? bv - av : av - bv;
    });
  }
  function sortHeading(label, action, value, sorted, descending) {
    const direction = sorted ? (descending ? "descending" : "ascending") : "none";
    const arrow = sorted ? (descending ? "↓" : "↑") : "↕";
    return `<th scope="col" class="gl-num" aria-sort="${direction}"><button type="button" data-action="${action}" data-value="${value}">${label} <span aria-hidden="true">${arrow}</span></button></th>`;
  }
  function plateTable(state) {
    const kpl = state.plateSource === "kpl";
    const rows = sortRows(state.market?.plates?.[state.plateSource], state.plateSort, state.plateDesc);
    if (!rows.length) return empty("暂无板块排行");
    const columns = [["name","板块"], ...(kpl ? [["strength","强度"]] : []), ["change","涨幅"], ["net","主力净额"], ...(kpl ? [] : [["breadth","涨 / 跌"],["leader","领涨股"]])];
    const top = rows.reduce((max, r) => Math.max(max, number(r.strength) || 0), 1);
    return `<div class="gl-scroll" data-scroll="plates" tabindex="0" role="region" aria-label="板块排行"><table class="gl-table" data-source="${esc(state.plateSource)}"><thead><tr>${columns.map(([key, label]) => {
      return ["strength","change","net"].includes(key)
        ? sortHeading(label, "sort-plate", key, state.plateSort === key, state.plateDesc) : `<th scope="col">${label}</th>`;
    }).join("")}</tr></thead><tbody>${rows.map(r => {
      const id = scalar(r.id), open = !!id && state.plateId === id && kpl, strength = number(r.strength);
      const name = kpl && id ? titleButton("plate", id, open, esc(r.name) + " " + icon("down")) : esc(r.name);
      const strengthCell = kpl ? `<td class="gl-num"><span class="gl-strength"><i aria-hidden="true" style="width:${Math.max(0, (strength || 0) / top * 100)}%"></i>${fmt(strength, 1)}</span></td>` : "";
      const extra = kpl ? "" : `<td class="gl-num">${fmt(r.up)} / ${fmt(r.down)}</td><td>${esc(r.leader || "—")} <small class="${tone(r.leader_change)}">${pct(r.leader_change)}</small></td>`;
      return `<tr ${kpl ? `data-plate-row="${esc(id)}"` : ""}><th scope="row">${name}</th>${strengthCell}<td class="gl-num ${tone(r.change)}">${pct(r.change)}</td><td class="gl-num ${tone(r.net)}">${netFlow(r.net)}</td>${extra}</tr>
        ${open ? `<tr><td class="gl-plate-detail" colspan="${columns.length}">${plateDetail(state)}</td></tr>` : ""}`;
    }).join("")}</tbody></table></div>`;
  }
  function plateDetail(state) {
    const detail = state.plateDetail;
    if (!detail) return state.plateError ? "暂未取得板块明细。" : "正在读取板块明细…";
    const stocks = list(detail.stocks).filter(labelName);
    const shown = state.plateAll ? stocks : stocks.slice(0, 18);
    const amount = number(detail.amount) === null ? "" : `<span class="gl-num">成交额 ${money(detail.amount)}</span>`;
    const more = stocks.length > 18 ? titleButton("plate-all", state.plateId, state.plateAll,
      state.plateAll ? "收起至前 18 只" : `展开全部 ${stocks.length} 只`, "gl-more") : "";
    return `<div class="gl-plate-members"><div class="gl-member-summary"><strong>${esc(detail.scope || "板块成分")} · ${stocks.length} 家</strong>${amount}</div>
      <div class="gl-member-grid" data-scroll="members">${shown.map(stockChip).join("")}</div>${more}</div>`;
  }
  const alertEmpty = message => `<p class="gl-alert-empty" role="status">${esc(message)}</p>`;
  function alertStock(row, hot = false) {
    const tag = hot ? row.theme : row.rule_tag || row.rule_desc;
    return `<th scope="row"><strong class="gl-alert-name">${esc(row.name || "—")}</strong>
      <small class="gl-alert-code">${esc(row.code)}</small>${tag ? `<small class="${hot ? "gl-alert-theme" : "gl-alert-rule"}" title="${esc(hot ? tag : row.rule_desc || tag)}">${esc(tag)}</small>` : ""}</th>`;
  }
  function alertTable(kind, label, headers, rows, group, sort) {
    const headings = headers.map(([text, cls, key]) => key
      ? sortHeading(text, "sort-alert", `${group}:${key}`, sort.key === key, sort.descending)
      : `<th scope="col" class="${cls || ""}">${text}</th>`).join("");
    return `<table class="gl-alert-table" data-kind="${kind}" aria-label="${label}"><thead><tr>${headings}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }
  function recentStatus(row) {
    const suspended = row.subtype === "suspended";
    const reports = [row.trigger_text, row.status_text].filter(text => typeof text === "string" && text);
    const primary = (suspended ? reports.find(text => text.includes("停牌")) : reports[0]) || (suspended ? "被停牌" : "触发严重异动");
    const detail = [...new Set(reports.filter(text => text !== primary))];
    if (scalar(row.resume_date) && row.resume_date !== "0") detail.push(`复牌 ${scalar(row.resume_date)}`);
    return `<td><span class="gl-alert-status" data-subtype="${suspended ? "suspended" : "triggered"}">${esc(primary)}</span>
      ${detail.length ? `<small class="gl-alert-sub">${detail.map(esc).join("　")}</small>` : ""}</td>`;
  }
  function severeGroups(groups, filter, sorts, notes) {
    return SEVERE_GROUPS.map(([key, label]) => {
      const recent = key === "recent_triggered";
      const sort = sorts[key];
      const data = records(groups?.[key]);
      const rows = recent ? data.filter(row => filter === "all" || row.subtype === filter) : sortRows(data, sort.key, sort.descending);
      const headers = [["股票 / 规则"], ["今日涨幅", "gl-num", recent ? "" : "change_pct"],
        ...(recent ? [["状态"]] : [["触发涨幅", "gl-num", "trigger_change_pct"], ["触发价", "gl-num", "trigger_price"]])];
      const body = rows.map(row => {
        const values = recent ? recentStatus(row)
          : `<td class="gl-num gl-alert-threshold" title="${esc(row.trigger_text)}">${pct(row.trigger_change_pct)}</td><td class="gl-num gl-alert-threshold">${fixed(row.trigger_price)}</td>`;
        return `<tr>${alertStock(row)}<td class="gl-num ${tone(row.change_pct)}">${pct(row.change_pct)}</td>${values}</tr>`;
      });
      return `<section class="gl-alert-group" data-group="${key}"><div class="gl-alert-group-head"><h4>${label}</h4>${partNote(notes, key)}
        ${recent ? controls("recent-filter", RECENT_FILTERS, filter, "近期严重异动筛选", "gl-alert-filter") : ""}</div>
        ${rows.length ? alertTable(recent ? "recent" : "trigger", label, headers, body, key, sort) : notes?.[key] === "暂未取得" ? "" : alertEmpty(recent && filter !== "all" ? "当前筛选下暂无记录。" : "暂无记录。")}</section>`;
    }).join("");
  }
  function hotDeviations(rows, sort) {
    if (!rows.length) return alertEmpty("暂无热门股偏离值记录。");
    const headers = [["股票 / 题材"], ["规则 / 周期", "gl-alert-rule-cell"],
      ["今日涨幅", "gl-num", "change_pct"], ["偏离值", "gl-num", "deviation_pct"], ["现价", "gl-num", "price"]];
    const sortedRows = sort.key ? sortRows(rows, sort.key, sort.descending) : rows;
    const body = sortedRows.map(row => `<tr>${alertStock(row, true)}
      <td class="gl-alert-rule-cell">${esc(row.rule_tag || row.rule_tag2 || "—")}${row.days_label ? `<small class="gl-alert-sub">${esc(row.days_label)}</small>` : ""}</td>
      <td class="gl-num ${tone(row.change_pct)}" data-label="今日涨幅">${pct(row.change_pct)}</td>
      <td class="gl-num" data-label="偏离值">${pct(row.deviation_pct)}</td><td class="gl-num" data-label="现价">${fixed(row.price)}</td></tr>`);
    return alertTable("hot", "热门股偏离值", headers, body, "hot_deviation", sort);
  }
  function alertsHtml(state) {
    const data = state.alerts, view = state.alertView;
    const tabs = ALERT_VIEWS.map(([key, label]) => `<button type="button" role="tab" id="gl-alert-tab-${key}" aria-controls="gl-alert-panel"
      aria-selected="${key === view}" tabindex="${key === view ? 0 : -1}" data-action="alert-view" data-value="${key}">${label}</button>`).join("");
    let body;
    if (!data) body = alertEmpty(state.alertsError ? "异动数据暂未取得，请刷新重试。" : "正在读取异动数据…");
    else if (data.status === "unavailable") body = alertEmpty(data.note);
    else if (view === "severe_abnormal") body = severeGroups(data.groups, state.recentFilter, state.alertSorts, data.partNotes);
    else if (view === "hot_deviation") body = hotDeviations(records(data.rows), state.alertSorts.hot_deviation);
    else body = alertEmpty("重点监控上游接口待接入，暂不可用");
    return `<section class="gl-panel gl-alerts"><header class="gl-head"><h3>异动提醒</h3>
      <div class="gl-seg gl-alert-tabs" role="tablist" aria-label="异动提醒视图">${tabs}</div></header>
      ${data?.snapshot ? `<small class="gl-alert-note">缓存快照 ${esc(shortTime(data.as_of, true))}</small>` : ""}
      <div class="gl-scroll gl-alert-scroll" data-scroll="alerts" role="tabpanel" id="gl-alert-panel" aria-labelledby="gl-alert-tab-${view}" tabindex="0">${body}</div></section>`;
  }
  function marketHtml(state) {
    const data = state.market, activeSource = scalar(data?.source) || state.source;
    const head = `<header class="gl-head"><h2>开盘啦盘面</h2><div class="gl-tools">${statusHtml(data)}${controls("source", [["kpl","开盘啦"],["em","东财"]], activeSource, "市场情绪来源")}</div></header>`;
    if (state.publicView) return head + empty("工作台内可查看盘面。");
    const plates = data ? (data.partNotes?.[state.plateSource] === "暂未取得" ? "" : plateTable(state)) : empty(state.marketError ? "盘面暂未取得，请刷新重试。" : "正在获取交易日盘面…");
    return head + partNote(data?.partNotes, "mood") + moodHtml(data?.mood, state) + `<div class="gl-columns">
      <section class="gl-panel gl-plates"><header class="gl-head"><h3>板块统计</h3>${controls("plate-source", PLATES, state.plateSource, "板块来源")}</header>${partNote(data?.partNotes, state.plateSource)}${plates}</section>
      ${alertsHtml(state)}</div>`;
  }

  function radarTone(t) {
    return ["ok", "warn", "danger", "info", "muted", "pass", "fail", "unknown"].includes(t) ? t : "muted";
  }
  function radarHtml(state) {
    if (state.publicView) return `<header class="gl-head"><h2>扶摇盘中雷达</h2></header>${empty("私网工作台内可查看扶摇实时雷达与持仓诊断。")}`;
    const snap = state.radar;
    const barkOk = Boolean(snap?.notify_status?.watch_bark?.configured && snap?.notify_status?.watch_bark?.encrypted);
    const notifPerm = typeof Notification !== "undefined" ? Notification.permission : "unsupported";
    const notifLabel = notifPerm === "granted" ? "电脑弹窗:已开" : notifPerm === "denied" ? "电脑弹窗:被拒" : "开启电脑弹窗";
    const fq = snap?.refresh_config?.fast_quotes || 2;
    const ti = snap?.refresh_config?.ths_indices || 3;
    const sseText = state.radarSse ? `SSE ${fq}s/${ti}s` : "轮询兜底";
    const head = `<header class="gl-head">
      <div class="gl-radar-title"><h2>扶摇盘中雷达</h2>
        <span class="gl-pill ${state.radarSse ? "info" : "muted"}">${esc(sseText)}</span>
        <span class="gl-pill ${barkOk ? "info" : "warn"}">${barkOk ? "手表Bark:AES已就绪" : "手表Bark:未配置"}</span>
      </div>
      <div class="gl-tools gl-radar-tools">
        <button type="button" class="gl-rbtn" data-action="radar-req-notify">${esc(notifLabel)}</button>
        <button type="button" class="gl-rbtn" data-action="radar-toggle-sound">${state.radarSound ? "提示音:开" : "提示音:关"}</button>
        <button type="button" class="gl-rbtn is-accent" data-action="radar-notify-test">测试电脑+手表提醒</button>
      </div>
    </header>`;
    const notice = state.radarNotice ? `<div class="gl-radar-notice" role="status">${esc(state.radarNotice)}</div>` : "";
    if (!snap) {
      return head + notice + `<div class="gl-panel">${empty(state.radarError ? "扶摇雷达暂未连接，请点击刷新重试。" : "正在连接扶摇实时雷达与四速行情…")}</div>`;
    }
    const reg = snap.regime || {};
    const secExp = snap.sector_expectation || {};
    const hold = snap.holdings || {};
    const vol = snap.volume || {};
    const ovs = snap.overseas || {};
    const emo = snap.emotion || {};
    const phase = secExp.cycle_phase || {};
    const divSt = secExp.divergence_stage || {};
    const midAl = secExp.mid_tier_alert || {};
    const domSt = secExp.domestic_weights_state || {};
    const ovSt = hold.overall || {};
    const alerts = list(hold.sell_alerts);

    const staleBar = snap.data_mode === "stale" || !reg.data_ready
      ? `<div class="gl-radar-stale" role="alert">${esc(reg.summary || "实时行情已过期或未就绪，已暂停买卖参考")}</div>` : "";
    const sellBar = alerts.length && reg.data_ready
      ? `<div class="gl-radar-alerts" role="alert">${alerts.map(a => `<div class="gl-radar-alert-row">
          <span class="gl-pill danger">${esc(a.urgency)} 卖出提醒</span>
          <strong>${esc(a.name)}</strong><small>(${esc(a.code)}, 仓${fmt(a.weight_pct, 0)}%)</small>
          <strong>${esc(a.action_text)}</strong>
          <span class="gl-muted">${esc(a.reason)}</span>
        </div>`).join("")}</div>` : "";

    const modeTag = snap.data_mode === "live" ? "实盘" : snap.data_mode === "stale" ? "过期" : "复盘";
    const capTxt = reg.target_cap_pct != null ? `${reg.target_cap_pct}%` : "待定";
    const commander = `<section class="gl-panel gl-radar-cmd" data-tone="${radarTone(reg.signal_tone)}">
      <div class="gl-radar-cmd-main">
        <div class="gl-radar-cmd-top">
          <span class="gl-radar-badge" data-tone="${radarTone(reg.signal_tone)}">${esc(reg.action_code || "WAIT")}</span>
          <strong>${esc((snap.data_mode === "post_close_review" ? "[复盘] " : "") + (reg.action_label || "待行情同步"))}</strong>
          <span class="gl-pill ${radarTone(reg.signal_tone)}">${esc(reg.style_label || "风格待判")}</span>
          <span class="gl-pill ${radarTone(phase.tone)}">${esc(phase.label || "周期待定")}</span>
          <span class="gl-muted">${esc(modeTag)} ${esc(snap.data_as_of || "--")} · ${esc(shortTime(snap.server_time))}</span>
        </div>
        <p class="gl-radar-sum">${esc(reg.summary || "")}</p>
      </div>
      <div class="gl-radar-caps">
        <div class="gl-radar-capbox"><span>建议上限</span><strong class="gl-num ${reg.signal_tone === "ok" ? "gl-up" : reg.signal_tone === "danger" ? "gl-down" : ""}">${esc(capTxt)}</strong><small>${reg.cycle_day > 0 ? `共振 D${reg.cycle_day} (确D${reg.confirmed_cycle_day ?? reg.cycle_day})` : "非主升窗口"}</small></div>
        <div class="gl-radar-capbox"><span>当前实仓</span><strong class="gl-num">${fmt(hold.total_weight_pct ?? 0, 1)}%</strong><small class="${ovSt.status === "danger" ? "gl-down" : ovSt.status === "warn" ? "gl-warn-txt" : "gl-muted"}">${esc(ovSt.label || "空仓")}</small></div>
      </div>
    </section>`;

    const idxRows = list(snap.three_indices).map(x => {
      const b = x.balloon || {};
      const bCls = b.state === "weak_fade" || b.state === "falling" ? "danger" : b.state === "strong_hold" ? "ok" : "muted";
      return `<tr>
        <th scope="row"><strong>${esc(x.name)}</strong> <small class="gl-muted">${esc(x.code)}</small></th>
        <td class="gl-num">${fixed(x.close)}</td>
        <td class="gl-num ${tone(x.pct)}"><strong>${pct(x.pct)}</strong></td>
        <td class="gl-num"><span class="gl-ma ${x.above5 == null ? "unknown" : x.above5 ? "pass" : "fail"}">${x.above5 == null ? "?" : x.above5 ? "5√" : "5×"}</span> <span class="gl-ma ${x.above10 == null ? "unknown" : x.above10 ? "pass" : "fail"}">${x.above10 == null ? "?" : x.above10 ? "10√" : "10×"}</span></td>
        <td class="gl-num ${tone(x.dist10_pct)}">${pct(x.dist10_pct)}</td>
        <td><span class="gl-pill ${bCls}">${esc(b.label || "待确认")}</span></td>
      </tr>`;
    }).join("");

    const checksHtml = list(reg.checks).map(c => `<div class="gl-radar-chk" data-tone="${radarTone(c.status)}">
      <span>${esc(c.name)}</span><strong class="gl-num">${esc(c.reading)}</strong>
    </div>`).join("");

    const midHtml = list(snap.mid_tier_watch).map(m => `<div class="gl-radar-chip"><span>${esc(m.name)}</span><strong class="gl-num ${tone(m.pct)}">${pct(m.pct)}</strong></div>`).join("");
    const macdHtml = list(snap.macd_signals).map(m => `<div class="gl-radar-macd"><span>${esc(m.name)} <small class="gl-muted">${esc(m.period)}</small></span><span class="gl-pill ${radarTone(m.tone)}">${esc(m.label)}</span></div>`).join("");

    const segsHtml = list(vol.segments).map(s => `<div class="gl-radar-seg">
      <small class="gl-muted">${esc(s.label)}</small>
      <strong class="gl-num ${tone(s.delta_pct)}">${s.delta_pct != null ? pct(s.delta_pct) : "未到"}</strong>
      <small class="gl-muted gl-num">${s.today_yi != null ? `${fmt(s.today_yi, 0)}亿/昨${fmt(s.yest_yi || 0, 0)}亿` : esc(s.range || "")}</small>
    </div>`).join("");

    const ovsHtml = list(ovs.stocks).map(s => `<div class="gl-radar-chip"><span>${esc(s.name)}</span><strong class="gl-num ${tone(s.pct)}">${pct(s.pct)}</strong></div>`).join("");
    const domHtml = list(snap.domestic_weights).map(s => `<div class="gl-radar-chip"><span>${esc(s.name)}</span><strong class="gl-num ${tone(s.pct)}">${pct(s.pct)}</strong></div>`).join("");

    const hItems = list(hold.items);
    const syncInfo = hold.sync_info || {};
    const syncTag = syncInfo.synced && syncInfo.as_of
      ? `<span class="gl-pill info">扶摇同步 ${esc(syncInfo.as_of)}${syncInfo.fuyao_total_pos_pct != null ? ` · 原仓${fmt(syncInfo.fuyao_total_pos_pct, 1)}%` : ""}</span>` : "";
    const holdRows = hItems.length ? hItems.map(h => {
      const conf = state.radarPendingDel.get("hold:" + h.code) > Date.now();
      const srcTag = h.source === "fuyao" ? `<small class="gl-muted">扶摇${h.buy_date ? " " + esc(h.buy_date.slice(5)) : ""}</small>` : `<small class="gl-muted">手动</small>`;
      const trackBtn = h.in_watchlist === false
        ? `<button type="button" class="gl-rbtn is-sm" data-action="radar-track-hold" data-value="${esc(h.code)}" data-name="${esc(h.name)}" title="加入公开观察池以启用实时均线/卖点跟踪">+追踪</button> ` : "";
      return `<tr>
        <th scope="row"><strong>${esc(h.name)}</strong> <small class="gl-muted">${esc(h.code)}</small> ${srcTag}</th>
        <td class="gl-num">${fmt(h.weight_pct, 1)}%</td>
        <td class="gl-num">${h.price != null ? fixed(h.price) : "—"} <small class="${tone(h.pct)}">${pct(h.pct)}</small></td>
        <td class="gl-num ${tone(h.pnl_pct)}">${h.pnl_pct != null ? pct(h.pnl_pct) : "—"}${h.peak_pnl_pct != null ? `<small class="gl-muted"> 峰${pct(h.peak_pnl_pct)}</small>` : ""}</td>
        <td class="gl-num">${h.dist5_pct != null ? pct(h.dist5_pct) : "—"}${h.dev_space_left != null ? `<small class="gl-muted"> 余${fmt(h.dev_space_left, 0)}%</small>` : ""}</td>
        <td><span class="gl-pill ${radarTone(h.tone)}" title="${esc(h.reason)}">${esc(h.action_text)}</span></td>
        <td class="gl-num">${trackBtn}<button type="button" class="gl-del${conf ? " confirming" : ""}" data-action="radar-del-hold" data-value="${esc(h.code)}">${conf ? "确认?" : "删"}</button></td>
      </tr>`;
    }).join("") : `<tr><td colspan="7" class="gl-empty">当前空仓（可点右上角「同步扶摇持仓」按昨日扶摇记录导入，或在下方手动录入）</td></tr>`;

    const allRadar = list(snap.radar_stocks);
    const wlMeta = snap.watchlist_meta || {};
    const groupMap = new Map();
    for (const r of allRadar) {
      const t = scalar(r.theme) || "未分类";
      if (!groupMap.has(t)) groupMap.set(t, []);
      groupMap.get(t).push(r);
    }
    const groups = Array.from(groupMap.entries()).map(([theme, rows]) => {
      const validPcts = rows.map(x => number(x.pct)).filter(x => x !== null);
      const avgPct = validPcts.length ? validPcts.reduce((a, b) => a + b, 0) / validPcts.length : null;
      const buyCnt = rows.filter(x => scalar(x.signal).startsWith("BUY")).length;
      const sellCnt = rows.filter(x => x.signal === "SELL").length;
      const autoCnt = rows.filter(x => x.source === "auto").length;
      return {theme, rows, avgPct, buyCnt, sellCnt, autoCnt};
    }).sort((a, b) => {
      const aEtf = a.theme === "大中军/ETF" ? 1 : 0, bEtf = b.theme === "大中军/ETF" ? 1 : 0;
      if (aEtf !== bEtf) return aEtf - bEtf;
      if (b.buyCnt !== a.buyCnt) return b.buyCnt - a.buyCnt;
      const ap = a.avgPct ?? -99, bp = b.avgPct ?? -99;
      return bp !== ap ? bp - ap : b.rows.length - a.rows.length;
    });

    const themeNames = ["全部", ...groups.map(g => g.theme)];
    const activeTheme = themeNames.includes(state.radarTheme) ? state.radarTheme : "全部";
    const visibleGroups = activeTheme === "全部" ? groups : groups.filter(g => g.theme === activeTheme);
    const renderRadarRow = r => {
      const conf = state.radarPendingDel.get("radar:" + r.code) > Date.now();
      const srcBadge = r.source === "auto" ? `<small class="gl-pill info">自动</small>` : r.source === "manual" ? `<small class="gl-pill muted">自选</small>` : "";
      return `<tr>
        <th scope="row"><strong>${esc(r.name)}</strong> <small class="gl-muted">${esc(r.code)} ${esc(r.role || "")}</small> ${srcBadge}</th>
        <td class="gl-num">${r.price != null ? fixed(r.price) : "—"} <strong class="${tone(r.pct)}">${pct(r.pct)}</strong></td>
        <td class="gl-num"><span class="${tone(r.ret10_pct)}">${r.ret10_pct != null ? pct(r.ret10_pct) : "—"}</span> <small class="gl-muted">${r.dev_space_left != null ? `余${fmt(r.dev_space_left, 0)}%` : "—"}</small></td>
        <td class="gl-num"><span class="${tone(r.speed_3m)}">${r.speed_3m != null ? pct(r.speed_3m) : "—"}</span> <small class="gl-muted">${r.open_pct != null ? `开${pct(r.open_pct)}` : ""}</small></td>
        <td><span class="gl-pill ${radarTone(r.tone)}" title="${esc(r.reason)}">${esc(r.signal_label)}</span></td>
        <td class="gl-muted gl-radar-reason">${esc(r.reason)}</td>
        <td class="gl-num"><button type="button" class="gl-del${conf ? " confirming" : ""}" data-action="radar-del-radar" data-value="${esc(r.code)}">${conf ? "确认?" : "移"}</button></td>
      </tr>`;
    };
    const groupedHtml = visibleGroups.map(g => `<div class="gl-radar-secgroup">
      <div class="gl-radar-sechead">
        <div class="gl-radar-sechead-left">
          <strong>${esc(g.theme)}</strong>
          <span class="gl-muted">${g.rows.length} 只</span>
          <strong class="gl-num ${tone(g.avgPct)}">${g.avgPct != null ? `均 ${pct(g.avgPct)}` : "均 —"}</strong>
          ${g.buyCnt ? `<span class="gl-pill ok">买点 ${g.buyCnt}</span>` : ""}
          ${g.sellCnt ? `<span class="gl-pill danger">破线 ${g.sellCnt}</span>` : ""}
          ${g.autoCnt ? `<span class="gl-pill info">含自动选股 ${g.autoCnt}</span>` : ""}
        </div>
      </div>
      <div class="gl-radar-tscroll"><table class="gl-table"><thead><tr><th>标的/角色</th><th class="gl-num">现价/涨跌</th><th class="gl-num">10日/异动余</th><th class="gl-num">3m速/开盘</th><th>信号</th><th>核心依据</th><th></th></tr></thead><tbody>${g.rows.map(renderRadarRow).join("")}</tbody></table></div>
    </div>`).join("");
    const autoMetaTxt = wlMeta.updated_at ? `自动选股 ${shortTime(wlMeta.updated_at, true)}（当日+${wlMeta.auto_picked_today ?? 0}）` : "自动选股就绪";

    const estTxt = vol.est_total_yi != null ? `预估 ${fixed(Number(vol.est_total_yi) / 10000)}万亿` : "全天预估待更新";
    const vrTxt = vol.vr5 != null ? `VR5=${vol.vr5}` : "VR5待更新";
    const holdOverallTone = ovSt.status === "danger" ? "danger" : ovSt.status === "warn" ? "warn" : ovSt.status === "unknown" ? "muted" : "info";

    return `${head}${notice}${staleBar}${sellBar}${commander}
      <div class="gl-radar-grid">
        <section class="gl-panel gl-radar-card">
          <header class="gl-head"><h3>三大择时指数 & 六项门禁</h3><span class="gl-muted">MA10 ${reg.votes10 ?? "-"}/3 · 双先锋MA5 ${reg.pioneer5 ?? "-"}/2</span></header>
          <div class="gl-radar-tscroll"><table class="gl-table"><thead><tr><th>指数</th><th class="gl-num">点位</th><th class="gl-num">涨跌</th><th class="gl-num">MA5/10</th><th class="gl-num">10日乖离</th><th>分时承接</th></tr></thead><tbody>${idxRows}</tbody></table></div>
          <div class="gl-radar-chks">${checksHtml}</div>
        </section>
        <section class="gl-panel gl-radar-card">
          <header class="gl-head"><h3>板块预期 · 盲狙中位警戒 · 分钟MACD</h3><span class="gl-pill ${radarTone(divSt.tone)}">${esc(divSt.label || "检测中")}</span></header>
          <p class="gl-radar-sub">${esc(secExp.summary || "")}</p>
          <div class="gl-radar-subhead"><span class="gl-pill ${radarTone(midAl.tone)}">${esc(midAl.label || "中位待采集")}</span><span class="gl-pill ${radarTone(domSt.tone)}">${esc(domSt.label || "大中军待采集")}</span></div>
          <div class="gl-radar-chips">${midHtml}</div>
          <div class="gl-radar-macds">${macdHtml}</div>
        </section>
      </div>
      <div class="gl-radar-grid">
        <section class="gl-panel gl-radar-card">
          <header class="gl-head"><h3>分时段量能 & 2万亿分水岭</h3><span class="gl-muted">${esc(estTxt)} (${pct(vol.delta_pct)}) · ${esc(vrTxt)}</span></header>
          <div class="gl-radar-segs">${segsHtml || empty("分时段量能待更新")}</div>
          <div class="gl-radar-subhead"><span class="gl-pill ${radarTone(ovs.risk)}">${esc(ovs.label || "海外链待采集")} ${ovs.avg_pct != null ? pct(ovs.avg_pct) : ""}</span><small class="gl-muted">${esc(ovs.detail || "")}</small></div>
          <div class="gl-radar-chips">${ovsHtml}${domHtml}</div>
        </section>
        <section class="gl-panel gl-radar-card">
          <header class="gl-head"><h3>持仓仓控诊断与 S1–S5 实时卖出警报</h3><div class="gl-tools">${syncTag}<span class="gl-pill ${holdOverallTone}">${esc(ovSt.label || "空仓")}</span><button type="button" class="gl-rbtn is-sm" data-action="radar-sync-fuyao">同步扶摇持仓</button></div></header>
          <p class="gl-radar-sub">${esc(ovSt.advice || "")}</p>
          <div class="gl-radar-tscroll"><table class="gl-table"><thead><tr><th>持仓</th><th class="gl-num">仓位</th><th class="gl-num">现价/涨跌</th><th class="gl-num">浮盈/峰</th><th class="gl-num">MA5/异动</th><th>操作指令</th><th></th></tr></thead><tbody>${holdRows}</tbody></table></div>
          <form class="gl-radar-form" data-radar-form="holding">
            <input name="code" placeholder="6位代码 如 600410" autocomplete="off" required>
            <input name="weight_pct" type="number" min="1" max="100" step="0.5" placeholder="仓位%" required>
            <input name="cost_price" type="number" min="0" step="0.01" placeholder="成本价(选填)">
            <button type="submit" class="gl-rbtn is-accent">录入/改成本</button>
          </form>
        </section>
      </div>
      <section class="gl-panel gl-radar-card">
        <header class="gl-head">
          <div class="gl-radar-title"><h3>按板块分类观察池（自动滚动选股 · 开盘门控 · 3m涨速）</h3><span class="gl-muted">${esc(autoMetaTxt)}</span></div>
          <div class="gl-tools"><button type="button" class="gl-rbtn is-sm" data-action="radar-auto-wl">刷新自动观察池</button></div>
        </header>
        <div class="gl-filters" style="padding:0 var(--gl-inset) 12px;"><div class="gl-seg">${themeNames.map(t => {
          const g = groups.find(x => x.theme === t);
          const lbl = t === "全部" ? `全部 (${allRadar.length})` : `${t} (${g.rows.length}${g.avgPct != null ? " " + pct(g.avgPct) : ""})`;
          return `<button type="button" data-action="radar-theme" data-value="${esc(t)}" aria-pressed="${t === activeTheme}">${esc(lbl)}</button>`;
        }).join("")}</div></div>
        ${groupedHtml || empty("观察池暂无标的")}
        <form class="gl-radar-form" data-radar-form="watchlist">
          <input name="code" placeholder="新增观察池 6位代码" autocomplete="off" required>
          <input name="name" placeholder="名称(选填)" autocomplete="off">
          <input name="theme" placeholder="所属板块/题材" autocomplete="off">
          <button type="submit" class="gl-rbtn">加入自选板块</button>
        </form>
      </section>`;
  }

  function initialState() {
    return {
      view: "overview", window: "recent", order: "impact", direction: "all", level: "0",
      source: "kpl", plateSource: "kpl", plateSort: "strength", plateDesc: true,
      alertView: "severe_abnormal", recentFilter: "all", alerts: null, alertsError: false,
      alertSorts: {
        tomorrow_limit_up: {key: "trigger_change_pct", descending: false},
        today_limit_up: {key: "trigger_change_pct", descending: false},
        hot_deviation: {key: "", descending: false}
      },
      openNews: new Set(), folds: new Set(), rungs: new Set(), newsPages: {},
      news: null, market: null, plateId: "", plateDetail: null, plateAll: false,
      newsError: false, marketError: false, plateError: false, publicView: false,
      radar: null, radarError: false, radarSse: false, radarTheme: "全部",
      radarSound: typeof localStorage !== "undefined" ? localStorage.getItem("tianshu_radar_sound") !== "0" : true,
      radarNotice: "", radarPendingDel: new Map()
    };
  }
  let mounted;
  function unmount() {
    if (!mounted) return;
    mounted.dispose();
    mounted = null;
  }
  function mount(host, options = {}) {
    if (!host) return;
    if (mounted?.host === host && host.contains(mounted.root)) return;
    unmount();
    const state = initialState();
    state.publicView = !!options.publicView;
    if (state.publicView) state.view = "state";
    const nav = state.publicView ? "" : controls("view", VIEWS, state.view, "观澜视图", "gl-nav");
    host.innerHTML = `<div class="guanlan" data-view="${state.view}"><header class="gl-top">
      <div class="gl-brand">${options.logoHTML || icon("tide")}<h2>观澜</h2><small>A股全景</small></div>${nav}
      <div class="gl-actions"><span data-slot="status"></span><button type="button" class="gl-refresh" data-action="refresh" aria-label="刷新观澜" title="刷新">${icon("refresh")}</button>
      <a href="${ORIGINAL}" target="_blank" rel="noopener noreferrer" class="gl-original">原站 ${icon("external")}</a></div></header>
      <div data-section="state" class="gl-frame ashare-full"><iframe id="ashareFrame" title="A股市场状态" referrerpolicy="no-referrer" src="${ORIGINAL}?embed=tianshu"></iframe></div>
      <section class="gl-section gl-radar" aria-label="扶摇盘中雷达" data-section="radar"></section>
      <section class="gl-section gl-news" aria-label="消息面汇总" data-section="news"></section>
      <section class="gl-section gl-market" aria-label="开盘啦盘面" data-section="market"></section></div>`;
    const root = host.firstElementChild, doc = host.ownerDocument, win = doc.defaultView;
    const slots = Object.fromEntries(Array.from(root.querySelectorAll("[data-section]"), el => [el.dataset.section, el]));
    const frame = root.querySelector("iframe"), status = root.querySelector("[data-slot=status]");
    const newsCache = new Map(), marketCache = new Map(), plateCache = new Map(), alertCache = new Map();
    const requests = new Map();
    let active = true, timer = 0, layoutFrame = 0;
    let radarSseCtrl = null, radarSseReconnect = 0, radarPollTimer = 0, radarLastVer = 0, radarBootId = "";

    function playRadarBeep() {
      if (!state.radarSound) return;
      try {
        const AudioCtx = win.AudioContext || win.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        gain.gain.setValueAtTime(0.09, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.36);
        win.setTimeout(() => ctx.close?.().catch(() => {}), 450);
      } catch {}
    }
    function handleRadarAlert(al) {
      if (!isRecord(al)) return;
      state.radarNotice = `[${scalar(al.urgency) || "提醒"}] ${scalar(al.title)} — ${scalar(al.body)}`;
      if (al.sound !== false) playRadarBeep();
      try {
        if ("Notification" in win && win.Notification?.permission === "granted") {
          new win.Notification(scalar(al.title) || "扶摇盘中雷达提醒", {body: scalar(al.body) || "请切回天枢观澜查看"});
        }
      } catch {}
      update("radar");
    }
    function applyRadarSnap(snap) {
      if (!isRecord(snap) || !isRecord(snap.regime) || !isRecord(snap.holdings)) return false;
      if (snap.boot_id && radarBootId && snap.boot_id !== radarBootId) radarLastVer = 0;
      if (snap.boot_id) radarBootId = snap.boot_id;
      const ver = Number(snap.snapshot_version || 0);
      if (ver > 0 && ver < radarLastVer) return false;
      if (ver > 0 && ver === radarLastVer && state.radar) return true;
      radarLastVer = ver;
      state.radar = snap;
      state.radarError = false;
      update("radar");
      return true;
    }
    function stopRadarLive() {
      if (radarSseCtrl) { try { radarSseCtrl.abort(); } catch {} radarSseCtrl = null; }
      win.clearTimeout(radarSseReconnect); radarSseReconnect = 0;
      win.clearTimeout(radarPollTimer); radarPollTimer = 0;
      state.radarSse = false;
    }
    async function loadRadarOnce() {
      if (!active || state.publicView || slots.radar.hidden) return;
      try {
        const res = await win.fetch("/api/guanlan/radar", {headers: {"X-CEO-Hub": "1"}, credentials: "same-origin", cache: "no-store"});
        if (!res.ok) throw new Error(String(res.status));
        const snap = await res.json();
        if (active && !slots.radar.hidden) applyRadarSnap(snap);
      } catch {
        if (active && !slots.radar.hidden) { state.radarError = true; update("radar"); }
      }
    }
    async function connectRadarSSE() {
      if (!active || state.publicView || slots.radar.hidden || doc.visibilityState !== "visible") return;
      if (radarSseCtrl) { try { radarSseCtrl.abort(); } catch {} }
      win.clearTimeout(radarSseReconnect);
      const ctrl = new AbortController();
      radarSseCtrl = ctrl;
      const firstFrameTid = win.setTimeout(() => {
        if (radarSseCtrl === ctrl && !state.radarSse) { try { ctrl.abort(); } catch {} }
      }, 10000);
      try {
        const res = await win.fetch("/api/guanlan/radar/stream", {
          headers: {"X-CEO-Hub": "1", Accept: "text/event-stream"},
          credentials: "same-origin", cache: "no-store", signal: ctrl.signal
        });
        const ctype = (res.headers?.get?.("Content-Type") || "").toLowerCase();
        if (!res.ok || !res.body || !ctype.includes("text/event-stream")) throw new Error("SSE");
        const reader = res.body.getReader(), decoder = new TextDecoder("utf-8");
        let buf = "", pendingCR = false;
        while (active && !slots.radar.hidden) {
          const {done, value} = await reader.read();
          if (done) break;
          let chunk = decoder.decode(value, {stream: true});
          if (pendingCR) { if (chunk.startsWith("\n")) chunk = chunk.slice(1); pendingCR = false; }
          if (chunk.endsWith("\r")) { pendingCR = true; chunk = chunk.slice(0, -1) + "\n"; }
          buf += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
          if (buf.length > 2 * 1024 * 1024) throw new Error("SSE overflow");
          let idx;
          while ((idx = buf.indexOf("\n\n")) !== -1) {
            const frame = buf.slice(0, idx); buf = buf.slice(idx + 2);
            let ev = "message", lines = [];
            for (const raw of frame.split("\n")) {
              if (!raw || raw.startsWith(":")) continue;
              const ci = raw.indexOf(":");
              const k = ci === -1 ? raw : raw.slice(0, ci);
              let val = ci === -1 ? "" : raw.slice(ci + 1);
              if (val.startsWith(" ")) val = val.slice(1);
              if (k === "event") ev = val || "message";
              else if (k === "data") lines.push(val);
            }
            if (!lines.length) continue;
            try {
              const obj = JSON.parse(lines.join("\n"));
              if (ev === "alert") { handleRadarAlert(obj); }
              else if (applyRadarSnap(obj)) {
                win.clearTimeout(firstFrameTid);
                if (!state.radarSse) { state.radarSse = true; update("radar"); }
              }
            } catch {}
          }
        }
      } catch {
        // 断线自动切换轮询并尝试重连
      } finally {
        win.clearTimeout(firstFrameTid);
        if (radarSseCtrl === ctrl) {
          radarSseCtrl = null;
          if (state.radarSse) { state.radarSse = false; update("radar"); }
          if (active && !slots.radar.hidden && doc.visibilityState === "visible") {
            radarSseReconnect = win.setTimeout(() => connectRadarSSE(), 3000);
          }
        }
      }
    }
    function scheduleRadarFallback() {
      win.clearTimeout(radarPollTimer);
      if (!active || state.publicView || slots.radar.hidden || doc.visibilityState !== "visible") return;
      radarPollTimer = win.setTimeout(() => {
        if (active && !slots.radar.hidden && doc.visibilityState === "visible" && !state.radarSse) loadRadarOnce();
        scheduleRadarFallback();
      }, 3000);
    }
    function startRadarLive() {
      if (state.publicView || slots.radar.hidden || doc.visibilityState !== "visible") return;
      loadRadarOnce();
      if (typeof TextDecoder !== "undefined") connectRadarSSE();
      scheduleRadarFallback();
    }
    async function radarPost(subpath, payload) {
      const res = await win.fetch(`/api/guanlan/radar/${subpath}`, {
        method: "POST",
        headers: {"X-CEO-Hub": "1", "Content-Type": "application/json"},
        credentials: "same-origin",
        body: JSON.stringify(payload || {})
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
      return data;
    }

    // 刷新后仍停留在同一条目、列表位置及键盘焦点。
    function paint(slot, html, resetScroll = "") {
      const panel = slots[slot], focused = doc.activeElement;
      const focusKey = panel.contains(focused) ? focused : null;
      const positions = Array.from(panel.querySelectorAll("[data-scroll]"), e => [e.dataset.scroll, e.scrollTop, e.scrollLeft]);
      panel.innerHTML = html;
      for (const [key, y, x] of positions) {
        const el = panel.querySelector(`[data-scroll="${key}"]`);
        if (el && key !== resetScroll) { el.scrollTop = y; el.scrollLeft = x; }
      }
      if (focusKey) {
        const replacement = focusKey.dataset.scroll ? panel.querySelector(`[data-scroll="${focusKey.dataset.scroll}"]`) :
          Array.from(panel.querySelectorAll("button,a[href]")).find(el =>
            focusKey.tagName === "A" ? el.href === focusKey.href : el.dataset.action === focusKey.dataset.action && el.dataset.value === focusKey.dataset.value);
        const next = replacement?.disabled ? replacement.parentElement.querySelector("button:enabled") : replacement;
        next?.focus({preventScroll: true});
      }
    }
    function updateStatus() {
      status.innerHTML = [!slots.news.hidden && statusHtml(state.news, "news"),
        !slots.market.hidden && statusHtml(state.market)].filter(Boolean).join(" ");
    }
    function update(slot, resetScroll) {
      if (slots[slot].hidden || doc.visibilityState !== "visible") return;
      if (slot === "news") paint("news", renderNews(state));
      if (slot === "market") paint("market", marketHtml(state), resetScroll);
      if (slot === "radar") paint("radar", radarHtml(state), resetScroll);
      updateStatus();
    }
    function chooseView(view) {
      state.view = view;
      root.dataset.view = view;
      for (const [section, el] of Object.entries(slots)) {
        el.hidden = section === "radar" ? view !== "radar" : (view !== "overview" && view !== section);
      }
      cancelHidden();
      if (slots.radar.hidden) stopRadarLive();
      updateStatus();
      root.querySelectorAll('[data-action="view"]').forEach(b => b.setAttribute("aria-pressed", String(b.dataset.value === view)));
      doc.body.classList.toggle("full-embed", view === "state");
      if (layoutFrame) win.cancelAnimationFrame(layoutFrame);
      frame.style.removeProperty("height");
      if (view === "state" && options.fitAshare) layoutFrame = win.requestAnimationFrame(() => { if (active) options.fitAshare(); });
    }
    function cancel(topic) {
      const current = requests.get(topic);
      if (!current) return;
      requests.delete(topic);
      win.clearTimeout(current.deadline);
      current.controller.abort();
    }
    function cancelHidden() {
      for (const topic of requests.keys()) {
        if (doc.visibilityState !== "visible" || (topic === "news" ? slots.news.hidden : slots.market.hidden)) cancel(topic);
      }
    }
    async function request(topic, path, query, apply, failed) {
      cancel(topic);
      const controller = new AbortController();
      const pending = {controller, deadline: 0};
      requests.set(topic, pending);
      pending.deadline = win.setTimeout(() => {
        if (!active || requests.get(topic) !== pending) return;
        cancel(topic);
        failed();
      }, 60000);
      try {
        const response = await win.fetch(`/api/guanlan/${path}?${new URLSearchParams(query)}`, {
          headers: {"X-CEO-Hub": "1"}, credentials: "same-origin", cache: "no-store", signal: controller.signal
        });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        if (!isRecord(data) || data.error) throw new Error("Invalid feed response");
        if (active && requests.get(topic) === pending) apply(data);
      } catch {
        if (active && requests.get(topic) === pending) failed();
      } finally {
        if (requests.get(topic) === pending) {
          win.clearTimeout(pending.deadline);
          requests.delete(topic);
        }
      }
    }
    function loadNews(force) {
      const key = state.window;
      return request("news", "news", {window: key, refresh: Number(force)}, data => {
        const events = parsedRows(data.events, newsItem);
        if (!events) throw new Error("Invalid news window");
        data = {...data, events};
        newsCache.set(key, data);
        if (state.openNews.size) {
          const available = new Set();
          for (const snapshot of newsCache.values()) {
            for (const event of list(snapshot.events)) if (event) available.add(eventId(event));
          }
          for (const id of state.openNews) if (!available.has(id)) state.openNews.delete(id);
        }
        state.news = data; state.newsError = false; update("news");
      }, () => {
        if (state.news) {
          state.news = {...state.news, snapshot: true};
          newsCache.set(key, state.news);
        }
        state.newsError = true; update("news");
      });
    }
    function clearPlate() {
      cancel("plate");
      state.plateId = ""; state.plateDetail = null; state.plateError = false; state.plateAll = false;
    }
    function loadMarket(force) {
      const key = state.source;
      return request("market", "kpl", {source: key, refresh: Number(force)}, data => {
        if (!validDate(scalar(data.trade_date))) throw new Error("Invalid market date");
        const prior = data.trade_date === state.market?.trade_date ? state.market : null;
        const partNotes = {};
        const plates = groupRows(data.plates, prior?.plates, PLATES, partNotes);
        const priorMood = prior?.source === data.source ? prior?.mood : null;
        const ladder = parsedRows(data.mood?.ladder, r => isRecord(r) && Number.isInteger(number(r.height)) && r.height > 0 && parsedRows(r.stocks, labelName));
        const validMood = isRecord(data.mood) && (ladder !== null || ["up", "down", "strength", "limit_up", "limit_down", "broken", "height", "broken_rate", "yesterday_return"]
          .some(k => number(data.mood[k]) !== null));
        const mood = validMood ? {...data.mood, ladder:acceptPart(ladder, priorMood?.ladder, "ladder", partNotes)}
          : acceptPart(null, priorMood, "mood", partNotes);
        if (!validMood && PLATES.every(([k]) => partNotes[k])) throw new Error("Invalid market sections");
        data = {...data, plates, mood, partNotes};
        if (data.trade_date !== state.market?.trade_date) {
          clearPlate();
          plateCache.clear();
        }
        marketCache.set(key, data);
        state.market = data; state.marketError = false; update("market");
      }, () => {
        if (state.market) {
          state.market = {...state.market, snapshot: true};
          marketCache.set(key, state.market);
        }
        state.marketError = true; update("market");
      });
    }
    function togglePlate(id) {
      if (id === state.plateId) { clearPlate(); update("market"); return; }
      readPlate(id);
    }
    function readPlate(id) {
      const date = state.market?.trade_date;
      if (!id || !date) return;
      const key = `${date}/${id}`;
      cancel("plate");
      state.plateId = id; state.plateAll = false; state.plateError = false; state.plateDetail = plateCache.get(key) || null;
      update("market", "members");
      if (state.plateDetail) return;
      request("plate", "plate", {plate_id: id, date}, data => {
        const stocks = parsedRows(data.stocks, labelName);
        if (!stocks || (data.trade_date && data.trade_date !== date) || (data.id && scalar(data.id) !== id)) throw new Error("Invalid plate");
        data = {...data, stocks};
        plateCache.set(key, data);
        state.plateDetail = data; update("market");
      }, () => { state.plateError = true; update("market"); });
    }
    function loadAlerts(force = false) {
      if (state.publicView || slots.market.hidden || doc.visibilityState !== "visible") return;
      const view = state.alertView, topic = "alerts/" + view;
      const cached = alertCache.get(view);
      if (!force && (requests.has(topic) || cached?.expiresAt > Date.now())) return;
      function show(data, error) {
        if (state.alertView !== view) return;
        state.alerts = data;
        state.alertsError = error;
        update("market");
      }
      return request(topic, "alerts", {view, refresh: Number(force)}, data => {
        if (data.view !== view || !["ok", "unavailable"].includes(data.status)) throw new Error("Invalid alerts view");
        if (data.status === "ok" && view === "severe_abnormal") {
          const partNotes = {};
          const old = cached?.data;
          const sameDay = !data.as_of || !old?.as_of || shanghaiTime(data.as_of).date === shanghaiTime(old.as_of).date;
          const groups = groupRows(data.groups, sameDay ? old?.groups : null, SEVERE_GROUPS, partNotes);
          if (Object.keys(partNotes).length === SEVERE_GROUPS.length) throw new Error("Invalid alerts groups");
          data = {...data, groups, partNotes};
        } else if (data.status === "ok") {
          const rows = parsedRows(data.rows, namedRow);
          if (!rows) throw new Error("Invalid alerts rows");
          data = {...data, rows};
        }
        alertCache.set(view, {data, expiresAt: Date.now() + (tradingWindow() ? 30000 : 180000)});
        show(data, false);
      }, () => {
        const saved = cached ? {...cached.data, snapshot: true} : null;
        if (saved) alertCache.set(view, {data: saved, expiresAt: 0});
        show(saved, true);
      });
    }
    function selectAlertView(view) {
      if (!ALERT_VIEWS.some(([key]) => key === view)) return;
      if (view !== state.alertView) {
        state.alertView = view;
        state.alerts = alertCache.get(view)?.data || null;
        state.alertsError = false;
        update("market", "alerts");
      }
      loadAlerts();
    }
    function onKeyDown(event) {
      const tab = event.target.closest('[role="tab"][data-action="alert-view"]');
      if (!tab || !root.contains(tab)) return;
      const index = ALERT_VIEWS.findIndex(([key]) => key === tab.dataset.value), count = ALERT_VIEWS.length;
      const target = {ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1}[event.key];
      if (!Number.isInteger(target)) return;
      event.preventDefault();
      const [view] = ALERT_VIEWS[target];
      selectAlertView(view);
      root.querySelector(`#gl-alert-tab-${view}`)?.focus({preventScroll: true});
    }
    function reload(force = false) {
      if (!active || state.publicView || doc.visibilityState !== "visible") return;
      if (!slots.news.hidden && (force || !requests.has("news"))) loadNews(force);
      if (!slots.market.hidden && (force || !requests.has("market"))) loadMarket(force);
      if (!slots.market.hidden && state.plateId && !state.plateDetail && !requests.has("plate")) {
        readPlate(state.plateId);
      }
      loadAlerts(force);
    }
    function schedule() {
      win.clearTimeout(timer);
      if (!active || state.publicView || doc.visibilityState !== "visible" || (slots.news.hidden && slots.market.hidden)) return;
      timer = win.setTimeout(() => { reload(); schedule(); }, tradingWindow() ? 45000 : 300000);
    }
    function visibility() {
      cancelHidden();
      if (doc.visibilityState === "hidden") stopRadarLive();
      if (doc.visibilityState === "visible") {
        update("news"); update("market"); reload();
        if (!slots.radar.hidden) startRadarLive();
      }
      schedule();
    }
    function toggle(set, key) {
      if (set.has(key)) set.delete(key); else set.add(key);
    }
    function onClick(event) {
      const b = event.target.closest("button[data-action]");
      if (!b) {
        const row = event.target.closest("[data-plate-row]");
        if (row && root.contains(row)) togglePlate(row.dataset.plateRow);
        return;
      }
      if (!root.contains(b)) return;
      const v = b.dataset.value;
      switch (b.dataset.action) {
        case "view":
          if (v !== state.view) {
            chooseView(v); update("news"); update("market"); update("radar"); reload(); schedule();
            if (v === "radar") startRadarLive();
          }
          break;
        case "refresh":
          if (state.view === "overview" || state.view === "state") frame.src = ORIGINAL + "?embed=tianshu";
          if (state.view === "radar") {
            radarPost("refresh", {}).then(d => { if (d.snapshot) applyRadarSnap(d.snapshot); }).catch(e => { state.radarNotice = e.message; update("radar"); });
            break;
          }
          reload(true); schedule(); break;
        case "radar-theme":
          state.radarTheme = v || "全部"; update("radar"); break;
        case "radar-toggle-sound":
          state.radarSound = !state.radarSound;
          try { localStorage.setItem("tianshu_radar_sound", state.radarSound ? "1" : "0"); } catch {}
          if (state.radarSound) playRadarBeep();
          update("radar"); break;
        case "radar-req-notify":
          if ("Notification" in win && typeof win.Notification.requestPermission === "function") {
            win.Notification.requestPermission().then(perm => {
              state.radarNotice = perm === "granted" ? "电脑桌面弹窗通知已授权开启！" : "浏览器未授予桌面弹窗权限，请在地址栏左侧允许通知。";
              update("radar");
            }).catch(() => {});
          } else {
            state.radarNotice = "当前浏览器环境不支持桌面弹窗 Notification API。";
            update("radar");
          }
          break;
        case "radar-notify-test":
          state.radarNotice = "正在发送电脑 + 手表实时提醒测试…"; update("radar");
          radarPost("notify-test", {windows_toast: true}).then(res => {
            const bk = res.watch_bark || {};
            const watchTxt = bk.sent ? "手表Bark(AES-256-GCM)已送达" : `手表Bark未发送(${bk.reason || bk.error || "待查"})`;
            state.radarNotice = `测试完成：${watchTxt}；电脑弹窗与提示音已触发（已安装后台桥时关闭浏览器也可弹窗）。`;
            if (!state.radarSse && res.alert) handleRadarAlert(res.alert);
            else update("radar");
          }).catch(e => { state.radarNotice = `测试失败：${e.message}`; update("radar"); });
          break;
        case "radar-sync-fuyao":
          state.radarNotice = "正在从扶摇昨日记录同步最新持仓…"; update("radar");
          radarPost("holdings/sync-fuyao", {}).then(res => {
            if (res.snapshot) applyRadarSnap(res.snapshot);
            const info = res.info || {};
            state.radarNotice = res.synced
              ? `已按扶摇 ${info.as_of || ""} 数据更新持仓（共 ${info.synced_count ?? 0} 只）。`
              : `扶摇同步未变更：${res.reason || res.error || "已是最新"}`;
            update("radar");
          }).catch(e => { state.radarNotice = `同步失败：${e.message}`; update("radar"); });
          break;
        case "radar-auto-wl":
          state.radarNotice = "正在按最新涨停梯队与主线强度滚动更新观察池…"; update("radar");
          radarPost("watchlist/auto-refresh", {}).then(res => {
            if (res.snapshot) applyRadarSnap(res.snapshot);
            const m = res.meta || {};
            state.radarNotice = res.updated
              ? `观察池已自动更新（新纳入 ${m.auto_picked_today ?? 0} 只主线高标，当前共 ${m.total_radar ?? 0} 只）。`
              : `观察池暂未更新：${res.reason || "等待涨停结构数据"}`;
            update("radar");
          }).catch(e => { state.radarNotice = `自动更新失败：${e.message}`; update("radar"); });
          break;
        case "radar-track-hold":
          radarPost("watchlist/add", {code: v, name: b.dataset.name || "", theme: "自选跟踪"})
            .then(d => { state.radarNotice = `已将 ${b.dataset.name || v} 加入公开观察池开始实时均线跟踪。`; if (d.snapshot) applyRadarSnap(d.snapshot); else update("radar"); })
            .catch(e => { state.radarNotice = e.message; update("radar"); });
          break;
        case "radar-del-hold": case "radar-del-radar": {
          const isHold = b.dataset.action === "radar-del-hold";
          const key = (isHold ? "hold:" : "radar:") + v;
          if (!(state.radarPendingDel.get(key) > Date.now())) {
            state.radarPendingDel.set(key, Date.now() + 3500);
            update("radar");
            break;
          }
          state.radarPendingDel.delete(key);
          radarPost(isHold ? "holdings/delete" : "watchlist/remove", {code: v})
            .then(d => { if (d.snapshot) applyRadarSnap(d.snapshot); })
            .catch(e => { state.radarNotice = e.message; update("radar"); });
          break;
        }
        case "window":
          if (state.window === v) break;
          state.window = v; state.newsPages = {}; state.news = newsCache.get(v) || null; state.newsError = false;
          update("news"); loadNews(false); break;
        case "source":
          if (state.source === v && state.market?.source === v) break;
          state.source = v; state.market = marketCache.get(v) || null; state.marketError = false;
          clearPlate(); update("market"); loadMarket(false); break;
        case "level": case "order": case "direction":
          state[b.dataset.action] = v; state.newsPages = {}; update("news"); break;
        case "news-prev": case "news-next":
          state.newsPages[v] = Math.max(0, Number(b.dataset.page) || 0);
          update("news"); break;
        case "news-detail": toggle(state.openNews, v); update("news"); break;
        case "fold": toggle(state.folds, v); update("news"); break;
        case "rung": toggle(state.rungs, v); update("market"); break;
        case "plate-source":
          state.plateSource = v; state.plateSort = v === "kpl" ? "strength" : "change"; state.plateDesc = true;
          clearPlate(); update("market", "plates"); break;
        case "sort-plate":
          state.plateDesc = state.plateSort !== v || !state.plateDesc;
          state.plateSort = v; update("market", "plates"); break;
        case "plate": togglePlate(v); break;
        case "plate-all":
          if (v === state.plateId) {
            state.plateAll = !state.plateAll;
            update("market", state.plateAll ? "" : "members");
          }
          break;
        case "alert-view": selectAlertView(v); break;
        case "sort-alert": {
          const [group, key] = v.split(":");
          const sort = state.alertSorts[group];
          sort.descending = sort.key !== key || !sort.descending;
          sort.key = key;
          update("market"); break;
        }
        case "recent-filter": state.recentFilter = v; update("market"); break;
      }
    }
    function onSubmit(event) {
      const form = event.target?.closest?.("form[data-radar-form]");
      if (!form || !root.contains(form)) return;
      event.preventDefault();
      const kind = form.dataset.radarForm;
      const fd = new FormData(form);
      if (kind === "holding") {
        const code = String(fd.get("code") || "").trim();
        const weight_pct = parseFloat(String(fd.get("weight_pct") || ""));
        const cost_price = parseFloat(String(fd.get("cost_price") || "")) || 0;
        if (!code || Number.isNaN(weight_pct)) return;
        radarPost("holdings/upsert", {code, name: "", weight_pct, cost_price})
          .then(d => { form.reset(); if (d.snapshot) applyRadarSnap(d.snapshot); })
          .catch(e => { state.radarNotice = e.message; update("radar"); });
      } else if (kind === "watchlist") {
        const code = String(fd.get("code") || "").trim();
        const name = String(fd.get("name") || "").trim();
        const theme = String(fd.get("theme") || "").trim();
        if (!code) return;
        radarPost("watchlist/add", {code, name, theme})
          .then(d => { form.reset(); if (d.snapshot) applyRadarSnap(d.snapshot); })
          .catch(e => { state.radarNotice = e.message; update("radar"); });
      }
    }
    root.addEventListener("click", onClick);
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("submit", onSubmit);
    if (!state.publicView) doc.addEventListener("visibilitychange", visibility);
    mounted = {host, root, dispose() {
      active = false;
      stopRadarLive();
      win.clearTimeout(timer);
      if (layoutFrame) win.cancelAnimationFrame(layoutFrame);
      for (const key of requests.keys()) cancel(key);
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("submit", onSubmit);
      doc.removeEventListener("visibilitychange", visibility);
      doc.body.classList.remove("full-embed");
      root.remove();
    }};
    chooseView(state.view);
    if (!state.publicView) {
      update("news"); update("market");
      reload(); schedule();
    }
  }
  if (typeof window !== "undefined") window.Guanlan = {mount, unmount};
  if (typeof module !== "undefined" && module.exports) module.exports = {
    mount, unmount, initialState, selectNews, sortPlates: sortRows, stamp, tradingWindow, safeLink, renderNews, marketHtml, radarHtml
  };
})();
