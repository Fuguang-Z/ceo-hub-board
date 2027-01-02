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
  const fmtW = v => number(v) === null ? "—" : Number(v).toLocaleString("zh-CN", {maximumFractionDigits: 4});
  function renderVolumeCurveSvg(vol) {
    const curve = records(vol.curve).filter(p => number(p.cum_today_yi) !== null);
    if (curve.length < 2) {
      return `<div class="gl-vol-svg-empty">分时量能曲线同步中…</div>`;
    }
    const W = 560, H = 76, padL = 4, padR = 4, padT = 6, padB = 15;
    const innerW = W - padL - padR, innerH = H - padT - padB;
    const vals = [];
    for (const p of curve) {
      const t = number(p.cum_today_yi), y = number(p.cum_yest_yi), a = number(p.cum_avg_yi);
      if (t !== null) vals.push(t);
      if (y !== null) vals.push(y);
      if (a !== null) vals.push(a);
    }
    const maxV = Math.max(100, ...vals) * 1.08;
    const xAt = i => +(padL + (curve.length > 1 ? (i / (curve.length - 1)) * innerW : 0)).toFixed(1);
    const yAt = v => +(padT + innerH - (Math.max(0, v) / maxV) * innerH).toFixed(1);
    const todayPts = curve.map((p, i) => `${xAt(i)},${yAt(number(p.cum_today_yi) || 0)}`).join(" ");
    const yestPts = curve.map((p, i) => number(p.cum_yest_yi) !== null ? `${xAt(i)},${yAt(number(p.cum_yest_yi))}` : "").filter(Boolean).join(" ");
    const avgPts = curve.map((p, i) => number(p.cum_avg_yi) !== null ? `${xAt(i)},${yAt(number(p.cum_avg_yi))}` : "").filter(Boolean).join(" ");
    const last = curve[curve.length - 1];
    const lastX = xAt(curve.length - 1);
    const lastY = yAt(number(last.cum_today_yi) || 0);
    const baseY = +(padT + innerH).toFixed(1);
    const areaPath = `M ${xAt(0)},${baseY} L ${todayPts.replace(/ /g, " L ")} L ${lastX},${baseY} Z`;
    const isUp = number(vol.delta_pct) !== null ? number(vol.delta_pct) >= 0 : (number(last.cum_today_yi) || 0) >= (number(last.cum_yest_yi) || 0);
    const strokeCls = isUp ? "is-up" : "is-down";
    const tFirst = scalar(curve[0].t), tMid = scalar(curve[Math.floor(curve.length / 2)]?.t), tLast = scalar(last.t);
    return `<svg class="gl-vol-svg ${strokeCls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="两市实时累计量能对比曲线">
      <line class="gl-vol-grid" x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}"/>
      <line class="gl-vol-grid" x1="${padL}" y1="${+(padT + innerH / 2).toFixed(1)}" x2="${W - padR}" y2="${+(padT + innerH / 2).toFixed(1)}"/>
      <line class="gl-vol-grid" x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}"/>
      <path class="gl-vol-area" d="${areaPath}"/>
      ${avgPts ? `<polyline class="gl-vol-line-avg" points="${avgPts}"/>` : ""}
      ${yestPts ? `<polyline class="gl-vol-line-yest" points="${yestPts}"/>` : ""}
      <polyline class="gl-vol-line-today" points="${todayPts}"/>
      <circle class="gl-vol-dot" cx="${lastX}" cy="${lastY}" r="3"/>
      <text class="gl-vol-ax" x="${padL}" y="${H - 3}">${esc(tFirst)}</text>
      <text class="gl-vol-ax" x="${+(W / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle">${esc(tMid)}</text>
      <text class="gl-vol-ax" x="${W - padR}" y="${H - 3}" text-anchor="end">${esc(tLast)}</text>
    </svg>`;
  }
  function renderVolumeFlowCard(vol, flow, state) {
    const volEst = number(vol.est_total_yi);
    const volToday = number(vol.today_yi);
    const volYestSame = number(vol.yest_same_yi);
    const volYestTot = number(vol.yest_total_yi);
    const volDeltaYi = number(vol.delta_yi);
    const volEstDeltaYi = number(vol.est_delta_yi);
    const volDeltaPct = number(vol.delta_pct);
    const volAvg5 = number(vol.hist_5d_avg_yi);
    const volAvgSameEst = number(vol.avg_5d_same_est_yi) ?? number(vol.avg5_same_yi);
    const slope5 = number(vol.slope_5m);
    const accel = number(vol.acceleration);
    const vol2t = number(vol.vol_2t_yi) || 20000;
    const meterMax = Math.max(26000, volEst || 0, vol2t);
    const volRatioPct = volEst !== null ? Math.max(0, Math.min(100, +(volEst / meterMax * 100).toFixed(1))) : 0;
    const markLeftPct = +(vol2t / meterMax * 100).toFixed(1);
    const volAbove2t = volEst !== null && volEst >= vol2t;
    const mom = isRecord(vol.recent_momentum) ? vol.recent_momentum : null;
    const mRef = mom?.m15 || mom?.m5 || null;
    const momTip = mRef
      ? `近${fmt(mRef.minutes, 0)}分(${scalar(mRef.from_t)}-${scalar(mRef.to_t)}) 今${fmt(mRef.today_yi, 0)}亿 vs 昨${fmt(mRef.yest_yi, 0)}亿`
      : (slope5 !== null ? `5分均速 ${fmt(slope5, 1)}亿/分` : "");
    const segs = records(vol.segments);
    const segHtml = segs.map(s => `<div class="gl-vol-seg is-${esc(s.status || "pending")}">
      <span>${esc(s.label)}</span>
      <strong class="gl-num ${tone(s.delta_pct)}">${s.delta_pct != null ? pct(s.delta_pct) : "未到"}</strong>
      <small class="gl-num gl-muted">${s.today_yi != null ? `${fmt(s.today_yi, 0)}亿` : esc(s.range || "")}</small>
    </div>`).join("");

    // 右侧：板块量能去向（开盘啦精选题材 ZSType=7 + 去重净行业 ZSType=4 双视角，四阵营严格基于去重净行业）
    const vf = isRecord(flow) ? flow : {};
    const comparable = Boolean(vf.comparable);
    const verdict = isRecord(vf.verdict) ? vf.verdict : {};
    const camps = records(vf.camps);
    const kplTh = isRecord(vf.kpl_themes) && vf.kpl_themes.available ? vf.kpl_themes : null;
    const useKpl = Boolean(kplTh && state.radarVolSrc !== "ind");
    const activeFlow = useKpl ? kplTh : vf;
    const activeComp = Boolean(activeFlow.comparable);
    const hasVr = records(activeFlow.top_vol_ratio).length > 0;
    const tabs = activeComp
      ? [
          ["inflow", "估放量"],
          [hasVr ? "vr" : "rate", hasVr ? "5日量比" : "估增速"],
          ["recent", activeFlow.recent_window_min ? `近${activeFlow.recent_window_min}分` : "盘中急冲"],
          ["shrink", "估缩量"],
        ]
      : [
          ["inflow", useKpl ? "强度榜" : "成交占比"],
          ...(hasVr ? [["vr", "5日量比"]] : []),
          ["rate", "主力净额"],
          ["recent", activeFlow.recent_window_min ? `近${activeFlow.recent_window_min}分` : "盘中急冲"],
        ];
    const validKeys = tabs.map(t => t[0]);
    const flowTab = validKeys.includes(state.radarVolTab) ? state.radarVolTab : validKeys[0];

    const campBarHtml = camps.length ? `<div class="gl-vf-camps">
      <div class="gl-vf-camps-head">
        <span>四大阵营 · 净行业成交占比与较昨估增减</span>
        <span class="gl-muted">色条＝全市场成交占比</span>
      </div>
      <div class="gl-vf-stack" aria-label="四大阵营量能占比（去重净行业）">${camps.map(c => {
        const sh = Math.max(0, number(c.share_pct) || 0);
        const cTip = `${scalar(c.name)} 占全市场成交 ${fmt(sh, 1)}%` + (comparable && c.delta_yi != null
          ? ` · 较昨估${c.delta_yi >= 0 ? "+" : ""}${fmt(c.delta_yi, 0)}亿`
          : ` · 今日成交 ${fmt(c.today_yi, 0)}亿`);
        return `<span class="gl-vf-seg is-${esc(c.key)}" style="width:${sh}%" title="${esc(cTip)}"></span>`;
      }).join("")}</div>
      <div class="gl-vf-legend">${camps.map(c => {
        const dTxt = comparable && c.delta_yi != null
          ? `估${c.delta_yi >= 0 ? "+" : ""}${fmt(c.delta_yi, 0)}亿`
          : (c.net_inflow_yi != null ? `净${c.net_inflow_yi >= 0 ? "+" : ""}${fmt(c.net_inflow_yi, 0)}亿` : `额${fmt(c.today_yi, 0)}亿`);
        const dTone = comparable ? tone(c.delta_yi) : tone(c.net_inflow_yi);
        const topHint = (c.top_names || []).length ? `代表：${c.top_names.join(" / ")}` : scalar(c.name);
        return `<div class="gl-vf-camp-card is-${esc(c.key)}" title="${esc(topHint)}">
          <div class="gl-vf-camp-top"><span><i class="gl-vf-dot is-${esc(c.key)}"></i>${esc(c.name)}</span><b class="gl-num">占${fmt(c.share_pct, 0)}%</b></div>
          <em class="gl-vf-camp-delta gl-num ${dTone}">${esc(dTxt)}</em>
        </div>`;
      }).join("")}</div>
    </div>` : "";

    let rows = [];
    if (flowTab === "inflow") rows = records(activeFlow.top_inflow_vol);
    else if (flowTab === "vr") rows = records(activeFlow.top_vol_ratio);
    else if (flowTab === "rate") rows = records(activeFlow.top_rate_vol);
    else if (flowTab === "recent") rows = records(activeFlow.top_recent_surge);
    else rows = records(activeFlow.top_shrink_vol);
    const shown = rows.slice(0, 6);
    const metricOf = r => {
      if (flowTab === "recent") return number(r.recent_delta_yi) || 0;
      if (flowTab === "vr") return Math.max(0, (number(r.vol_ratio) || 0) - 0.5);
      if (activeComp) {
        if (flowTab === "rate") return Math.abs(number(r.delta_pct) || 0);
        return Math.abs(number(r.delta_yi) || 0);
      }
      if (flowTab === "rate") return Math.abs(number(r.net_inflow_yi) || 0);
      return useKpl ? Math.max(1, number(r.strength) || 0) : (number(r.today_yi) || 0);
    };
    const colMainHead = flowTab === "recent"
      ? (activeFlow.recent_window_min ? `近${activeFlow.recent_window_min}分` : "急冲增量")
      : flowTab === "vr"
        ? "5日量比"
        : (activeComp
          ? (flowTab === "shrink" ? "估缩量" : "估增减")
          : (flowTab === "rate" ? "主力净额" : (useKpl ? "强度" : "今日成交")));
    const colSubHead = flowTab === "recent"
      ? "今日成交"
      : flowTab === "vr"
        ? (activeComp ? "较昨估增" : "今日成交")
        : (activeComp
          ? "量能增幅"
          : (flowTab === "rate" || useKpl ? "今日成交" : "成交占比"));
    const colBarHead = flowTab === "shrink" ? "缩量对比" : (flowTab === "vr" ? "量比强度" : "相对力度");
    const maxM = Math.max(1, ...shown.map(metricOf));
    const barsHtml = shown.length ? `<div class="gl-vf-table">
      <div class="gl-vf-colhead" aria-hidden="true">
        <span>${useKpl ? "题材 / 阵营" : "净行业 / 阵营"}</span>
        <span>${esc(colBarHead)}</span>
        <span class="gl-num">${esc(colMainHead)}</span>
        <span class="gl-num">${esc(colSubHead)}</span>
        <span class="gl-num">板块涨跌</span>
      </div>
      <div class="gl-vf-list">${shown.map(r => {
      const mVal = metricOf(r);
      const wPct = Math.max(4, Math.min(100, Math.round(mVal / maxM * 100)));
      const isNeg = flowTab === "shrink"
        || (activeComp && flowTab !== "recent" && flowTab !== "vr" && (number(r.delta_yi) || 0) < 0)
        || (flowTab === "vr" && (number(r.vol_ratio) || 1) < 1)
        || (!activeComp && flowTab === "rate" && (number(r.net_inflow_yi) || 0) < 0);
      let valMain, valSub;
      if (flowTab === "recent") {
        valMain = `+${fmt(r.recent_delta_yi, 1)}亿`;
        valSub = `${fmt(r.today_yi, 0)}亿`;
      } else if (flowTab === "vr") {
        valMain = r.vol_ratio != null ? `${fixed(r.vol_ratio)}x` : "—";
        valSub = r.delta_yi != null ? `${r.delta_yi >= 0 ? "+" : ""}${fmt(r.delta_yi, 0)}亿` : `${fmt(r.today_yi, 0)}亿`;
      } else if (activeComp && r.delta_yi != null) {
        valMain = `${r.delta_yi >= 0 ? "+" : ""}${fmt(r.delta_yi, 0)}亿`;
        valSub = r.delta_pct != null ? pct(r.delta_pct) : (r.vol_ratio != null ? `${fixed(r.vol_ratio)}x` : `${fmt(r.share_pct, 1)}%`);
      } else if (!activeComp && flowTab === "rate") {
        valMain = r.net_inflow_yi != null ? `${r.net_inflow_yi >= 0 ? "+" : ""}${fmt(r.net_inflow_yi, 1)}亿` : "—";
        valSub = `${fmt(r.today_yi, 0)}亿`;
      } else if (useKpl && !activeComp) {
        valMain = `${fmt(r.strength ?? 0, 0)}`;
        valSub = `${fmt(r.today_yi, 0)}亿`;
      } else {
        valMain = `${fmt(r.today_yi, 0)}亿`;
        valSub = `${fmt(r.share_pct, 1)}%`;
      }
      const campCls = esc(r.camp || "cycle");
      const campNameTxt = scalar(r.camp_name) || ({offense: "进攻科技", track: "制造赛道", defense: "护盘防御", cycle: "周期消费"}[r.camp] || "周期消费");
      const rawName = scalar(r.name);
      const rawSubtag = scalar(r.subtag);
      const showSubtag = rawSubtag && !rawName.includes(rawSubtag);
      const strBadge = (useKpl && number(r.strength) >= 1500)
        ? `<small class="gl-vf-str">强${fmt(r.strength, 0)}</small>`
        : "";
      const subBadge = showSubtag ? `<small class="gl-vf-subtag">${esc(rawSubtag)}</small>` : strBadge;
      const rowTip = `${rawName}（${campNameTxt}）：今日成交 ${fmt(r.today_yi, 1)}亿`
        + (r.yest_same_est_yi != null ? ` / 估昨同期 ${fmt(r.yest_same_est_yi, 1)}亿` : "")
        + (r.est_full_yi != null ? ` / 估全天 ${fmt(r.est_full_yi, 0)}亿` : "")
        + (r.vol_ratio != null ? ` | 5日量比 ${fixed(r.vol_ratio)}x` : "")
        + (useKpl && r.strength != null ? ` | 强度 ${fmt(r.strength, 0)}` : "")
        + (r.net_inflow_yi != null ? ` | 主力净额 ${r.net_inflow_yi >= 0 ? "+" : ""}${fmt(r.net_inflow_yi, 1)}亿` : "")
        + (r.pct != null ? ` | 板块涨跌 ${pct(r.pct)}` : "");
      return `<div class="gl-vf-row" title="${esc(rowTip)}">
        <span class="gl-vf-name"><i class="gl-vf-camp is-${campCls}" title="${esc(campNameTxt)}">${esc(r.camp_short || "周")}</i><strong>${esc(rawName)}</strong>${subBadge}</span>
        <span class="gl-vf-track"><i class="gl-vf-fill ${isNeg ? "is-neg" : "is-pos"} is-camp-${campCls}" style="width:${wPct}%"></i></span>
        <span class="gl-vf-main gl-num ${isNeg ? "gl-down" : "gl-up"}" data-col="${esc(colMainHead)}">${esc(valMain)}</span>
        <span class="gl-vf-sub gl-num gl-muted" data-col="${esc(colSubHead)}">${esc(valSub)}</span>
        <span class="gl-vf-pct gl-num ${tone(r.pct)}">${pct(r.pct)}</span>
      </div>`;
    }).join("")}</div></div>` : `<p class="gl-vf-empty">${flowTab === "recent" ? "盘中同半场分桶采样中（满 5 分钟即显示急冲）…" : "开盘啦题材与去重净行业量能同步中…"}</p>`;

    // 全量折叠明细（默认折叠不占屏；支持开盘啦题材 vs 去重净行业双口径）
    const allItems = records(activeFlow.items);
    const detailRows = [...allItems].sort((a, b) => {
      const av = activeComp ? number(a.delta_yi) : (useKpl ? number(a.strength) : number(a.today_yi));
      const bv = activeComp ? number(b.delta_yi) : (useKpl ? number(b.strength) : number(b.today_yi));
      if (av === null || bv === null) return av === bv ? 0 : av === null ? 1 : -1;
      return bv - av;
    });
    const foldLabel = useKpl
      ? `展开全量 ${detailRows.length} 个开盘啦精选题材（${activeComp ? "估增减+5日量比+强度" : "强度+5日量比+主力净额"} · 单位亿）`
      : `展开全量 ${detailRows.length} 行业明细（去重净口径 · ${activeComp ? "按昨日大盘同期估算" : "实时成交与主力净额"} · 单位亿）`;
    const detailFold = detailRows.length ? `<details class="gl-vf-fold" data-fold="industries">
      <summary>${esc(foldLabel)}</summary>
      <div class="gl-radar-tscroll gl-vf-detail-scroll" data-scroll="industries"><table class="gl-table is-compact">
        <thead><tr><th>${useKpl ? "开盘啦题材" : "净行业"}</th><th class="gl-num">涨幅</th><th class="gl-num">${useKpl ? "强度" : "占比"}</th><th class="gl-num">成交</th><th class="gl-num">量比</th><th class="gl-num">主力净额</th><th class="gl-num">估增减</th><th class="gl-num">估增幅</th><th class="gl-num">5分</th></tr></thead>
        <tbody>${detailRows.map(r => `<tr>
          <th scope="row">${esc(r.name)} <small class="gl-muted">${esc(r.camp_short || "")}</small></th>
          <td class="gl-num ${tone(r.pct)}">${pct(r.pct)}</td>
          <td class="gl-num">${useKpl ? fmt(r.strength ?? 0, 0) : (r.share_pct != null ? `${fmt(r.share_pct, 1)}%` : "—")}</td>
          <td class="gl-num">${fmt(r.today_yi, 1)}</td>
          <td class="gl-num">${r.vol_ratio != null ? `${fixed(r.vol_ratio)}x` : "—"}</td>
          <td class="gl-num ${tone(r.net_inflow_yi)}">${r.net_inflow_yi != null ? fixed(r.net_inflow_yi, true) : "—"}</td>
          <td class="gl-num ${tone(r.delta_yi)}">${r.delta_yi != null ? fixed(r.delta_yi, true) : "—"}</td>
          <td class="gl-num">${pct(r.delta_pct)}</td>
          <td class="gl-num">${r.inc_5m_yi != null ? fmt(r.inc_5m_yi, 1) : "—"}</td>
        </tr>`).join("")}</tbody>
      </table></div>
    </details>` : "";

    const srcSwitchHtml = kplTh ? `<div class="gl-seg gl-vf-src" role="group" aria-label="板块数据源">
      <button type="button" data-action="radar-vol-src" data-value="kpl" aria-pressed="${useKpl}">开盘啦题材</button>
      <button type="button" data-action="radar-vol-src" data-value="ind" aria-pressed="${!useKpl}">净行业</button>
    </div>` : "";

    const slopeNote = slope5 !== null
      ? `5m均速 ${fmt(slope5, 0)}亿/分${accel !== null ? ` (${accel > 0 ? "加速" : accel < 0 ? "放缓" : "持平"} ${fixed(accel, true)})` : ""}`
      : (volAvg5 !== null ? `近5日全天均量 ${fmt(volAvg5, 0)}亿` : "");

    return `<section class="gl-panel gl-vol-panel" aria-label="实时量能变化与板块量能去向">
      <div class="gl-vol-left">
        <header class="gl-vol-head">
          <div class="gl-radar-title">
            <h3>实时量能与预计今日</h3>
            ${vol.latest_time ? `<span class="gl-muted gl-num">${esc(vol.latest_time)}</span>` : ""}
          </div>
          ${mom ? `<span class="gl-pill is-xs ${radarTone(mom.tone)}" title="${esc(momTip)}">${esc(mom.label)}${mRef?.delta_pct != null ? ` ${pct(mRef.delta_pct)}` : ""}</span>` : ""}
        </header>
        <div class="gl-vol-kpis">
          <div class="gl-vol-kpi">
            <span>今日实时${volAvgSameEst !== null ? ` · 5日同期估${fmt(volAvgSameEst, 0)}亿` : ""}</span>
            <strong class="gl-num">${volToday !== null ? `${fmt(volToday, 0)}亿` : "—"}</strong>
            <small class="gl-num ${tone(volDeltaYi)}">${volDeltaYi !== null ? `较昨同期 ${volDeltaYi >= 0 ? "+" : ""}${fmt(volDeltaYi, 0)}亿 (${pct(volDeltaPct)})` : (volYestSame !== null ? `昨同期 ${fmt(volYestSame, 0)}亿` : "待同步")}</small>
          </div>
          <div class="gl-vol-kpi is-est">
            <span>预计今日量能${volAvg5 !== null ? ` · 5日均${fmt(volAvg5, 0)}亿` : ""}</span>
            <strong class="gl-num ${volEst === null ? "gl-muted" : volAbove2t ? "gl-up" : "gl-warn-txt"}">${volEst !== null ? `${fixed(volEst / 10000)}万亿` : "—"}</strong>
            <small class="gl-num ${tone(volEstDeltaYi)}">${volEstDeltaYi !== null ? `较昨全天 ${volEstDeltaYi >= 0 ? "+" : ""}${fmt(volEstDeltaYi, 0)}亿` : (volYestTot !== null ? `昨全天 ${fmt(volYestTot, 0)}亿` : "待测算")}</small>
          </div>
        </div>
        <div class="gl-radar-volbar is-compact">
          <div class="gl-radar-volmeta">
            <span>2万亿分水岭${slopeNote ? ` · ${esc(slopeNote)}` : ""}</span>
            <strong class="gl-num ${volEst === null ? "gl-muted" : volAbove2t ? "gl-up" : "gl-warn-txt"}">${volEst !== null ? `${volAbove2t ? "增量主升" : "存量降档"} (${volEst >= vol2t ? "+" : ""}${fmt(volEst - vol2t, 0)}亿)` : "待更新"}</strong>
          </div>
          <div class="gl-radar-meter" role="progressbar" aria-label="预计全天量能" ${volEst === null ? "" : `aria-valuenow="${volRatioPct}"`} aria-valuemin="0" aria-valuemax="100">
            <span class="gl-radar-meter-fill ${volAbove2t ? "is-bull" : "is-stock"}" style="width:${volRatioPct}%"></span>
            <span class="gl-radar-meter-mark" style="left:${markLeftPct}%" title="2.0万亿分水岭"></span>
          </div>
        </div>
        <div class="gl-vol-chart-wrap">
          <div class="gl-vol-chart-leg"><span><i class="is-today"></i>今日</span><span><i class="is-yest"></i>昨同期</span><span><i class="is-avg"></i>均量</span></div>
          ${renderVolumeCurveSvg(vol)}
        </div>
        <div class="gl-vol-segs">${segHtml || `<span class="gl-muted">分时段量能待更新</span>`}</div>
      </div>
      <div class="gl-vol-right">
        <header class="gl-vol-head">
          <div class="gl-radar-title">
            <h3>板块量能去向</h3>
            <span class="gl-pill is-xs ${radarTone(verdict.tone || "muted")}">${esc(verdict.label || "分析中")}</span>
            ${srcSwitchHtml}
          </div>
          <div class="gl-seg gl-vf-tabs" role="group" aria-label="板块量能维度">${tabs.map(([k, lbl]) =>
            `<button type="button" data-action="radar-vol-tab" data-value="${esc(k)}" aria-pressed="${k === flowTab}">${esc(lbl)}</button>`).join("")}</div>
        </header>
        <p class="gl-vf-verdict${verdict.is_defensive_bias ? " is-def" : ""}">${esc(verdict.headline || "正在追踪开盘啦题材与全市场净行业实时量能变化…")}</p>
        ${campBarHtml}
        ${barsHtml}
        ${detailFold}
      </div>
    </section>`;
  }
  function renderInlineBuyForm(draft, availPct, busy) {
    const safeDef = availPct != null && availPct > 0
      ? String(Math.max(0.1, Math.floor(Math.min(15, availPct) * 10) / 10))
      : "";
    const defW = draft.weight !== "" && draft.weight != null ? draft.weight : safeDef;
    return `<form class="gl-inline-buy" data-radar-form="quick-buy" data-source="${esc(draft.source)}" data-code="${esc(draft.code)}" data-theme="${esc(draft.theme || "")}" autocomplete="off">
      <label>仓位%<input name="weight_pct" type="number" min="0.1" max="100" step="0.1" value="${esc(defW)}" placeholder="必填" required></label>
      <label>成交价<input name="cost_price" type="number" min="0.001" max="1000000" step="0.001" value="${esc(draft.price ?? "")}" placeholder="必填" required></label>
      <button type="submit" class="gl-exec-btn is-buy is-xs" ${busy ? "disabled" : ""}>确认记账</button>
      <button type="button" class="gl-rbtn is-xs" data-action="radar-buy-cancel" ${busy ? "disabled" : ""}>取消</button>
    </form>`;
  }
  const IDX_PRIO_MAP = {
    "883910": {rank: 1, tag: "核心", tone: "primary", name: "同花顺热股", note: "最重要·先导指标：破线一般会带下另外两个，走强也会先于指数"},
    "883957": {rank: 2, tag: "其次", tone: "secondary", name: "同花顺全A", note: "其次重要·大盘广度基准：确认全市场整体强弱"},
    "883902": {rank: 3, tag: "辅助", tone: "bonus", name: "昨成交前十", note: "辅助·锦上添花：提高行情级别；仅它站上线一般不出手，缺热股配合多为普通大蓝筹"},
  };
  function idxMeta(x) {
    const code = String(x?.code || "").replace(/^ths/i, "");
    const fallback = IDX_PRIO_MAP[code] || (/热股|热门/.test(x?.name || "") ? IDX_PRIO_MAP["883910"] : /全\s*A/i.test(x?.name || "") ? IDX_PRIO_MAP["883957"] : /前十|前10|昨10/.test(x?.name || "") ? IDX_PRIO_MAP["883902"] : null);
    const rawRank = x?.priority_rank;
    const validRank = rawRank !== null && rawRank !== undefined && rawRank !== "" && Number.isFinite(Number(rawRank)) && Number(rawRank) > 0;
    return {
      code: code || (fallback ? (fallback.rank === 1 ? "883910" : fallback.rank === 2 ? "883957" : "883902") : ""),
      rank: validRank ? Number(rawRank) : (fallback?.rank ?? 9),
      tag: scalar(x?.priority_tag) || fallback?.tag || "",
      tone: scalar(x?.priority_tone) || fallback?.tone || "muted",
      displayName: fallback?.name || scalar(x?.name) || code,
      note: scalar(x?.priority_note) || fallback?.note || "",
    };
  }
  function sortThreeIndices(rawIndices) {
    return records(rawIndices).map(x => ({x, meta: idxMeta(x)})).sort((a, b) => a.meta.rank - b.meta.rank);
  }
  function renderThreeIndicesCard(sortedIndices, vol, macdWarnCnt) {
    const hasIdxGap = sortedIndices.some(({x}) => Boolean(x.history_gap));
    const idxRows = sortedIndices.map(({x, meta}) => {
      const b = x.balloon || {};
      const bCls = b.state === "weak_fade" || b.state === "falling" ? "danger" : b.state === "strong_hold" ? "ok" : "muted";
      const tagHtml = meta.tag ? `<span class="gl-idx-tag is-${esc(meta.tone)}" title="${esc(meta.note)}">${esc(meta.tag)}</span>` : "";
      const gapTitle = x.pct_source === "intraday_pre"
        ? "历史日线断档，涨跌幅已按同花顺分时昨收校准，均线补拉中"
        : (x.pct_source === "gap" || x.pct == null)
          ? "历史日线断档，涨跌幅与均线暂不可用，正在补拉完整日K"
          : "均线窗口内历史日线缺日，当日涨跌幅有效，均线补拉中";
      const gapBadge = x.history_gap ? ` <span class="gl-pill is-xs warn" title="${esc(gapTitle)}">日K待补</span>` : "";
      const closeVal = number(x.close);
      const prevCloseVal = number(x.prev_close);
      const d10 = number(x.dist10_pct);
      const prevDateTxt = scalar(x.prev_date);
      const prevLabel = prevCloseVal !== null
        ? (x.calibrated ? `官方昨收 ${fixed(prevCloseVal)} (已校准)` : `昨收 ${fixed(prevCloseVal)}${prevDateTxt ? ` (${prevDateTxt})` : ""}`)
        : "";
      const idxDetailTip = [
        closeVal !== null ? `现点 ${fixed(closeVal)}` : "",
        prevLabel,
        x.ma5 != null ? `MA5 ${fixed(x.ma5)} (${pct(x.dist5_pct)})` : "",
        x.ma10 != null ? `MA10 ${fixed(x.ma10)} (${pct(x.dist10_pct)})` : "",
        x.history_gap ? gapTitle : "",
      ].filter(Boolean).join(" · ");
      const subPointHtml = closeVal !== null
        ? `<small class="gl-idx-sub gl-muted gl-num">${fixed(closeVal)}${d10 !== null ? ` · 距10线 ${pct(d10)}` : ""}</small>`
        : "";
      const te = isRecord(x.trend_extreme) ? x.trend_extreme : {};
      const extState = te.state === "high" || te.state === "low" ? te.state : "";
      const extLabel = extState === "high" ? "创新高" : extState === "low" ? "创新低" : "";
      const extPivot = scalar(te.pivot_date).slice(5);
      const extRef = number(te.ref_price);
      const extCur = number(te.cur_price);
      const extTip = extState
        ? `${extPivot ? `${extPivot} ${te.pivot_kind === "H" ? "高点" : te.pivot_kind === "L" ? "低点" : "区间"}以来` : "最近趋势段"}盘中${extLabel}`
          + (extCur !== null && extRef !== null ? `（盘中 ${fixed(extCur)} ${extState === "high" ? ">" : "<"} 前${extState === "high" ? "高" : "低"} ${fixed(extRef)}）` : "")
        : "";
      const extHtml = extLabel
        ? ` <span class="gl-idx-ext is-${extState}" title="${esc(extTip)}">${extLabel}</span>`
        : "";
      return `<tr>
        <th scope="row" data-label="指数" title="${esc(meta.note)}"><span class="gl-idx-name">${tagHtml}<strong>${esc(meta.displayName)}</strong>${extHtml}${gapBadge}</span></th>
        <td class="gl-num ${tone(x.pct)}" data-label="涨跌" title="${esc(idxDetailTip)}"><strong>${pct(x.pct)}</strong>${subPointHtml}</td>
        <td class="gl-num" data-label="MA" title="${esc(idxDetailTip)}"><span class="gl-ma ${x.above5 == null ? "unknown" : x.above5 ? "pass" : "fail"}">${x.above5 == null ? "?" : x.above5 ? "5√" : "5×"}</span> <span class="gl-ma ${x.above10 == null ? "unknown" : x.above10 ? "pass" : "fail"}">${x.above10 == null ? "?" : x.above10 ? "10√" : "10×"}</span></td>
        <td data-label="承接"><span class="gl-pill is-xs ${bCls}">${esc(b.label || "待定")}</span></td>
      </tr>`;
    }).join("");
    return `<section class="gl-panel gl-radar-card gl-idx-card" aria-label="三大择时指数">
      <header class="gl-head"><h3>三大择时指数（MA10 · 按重要性）</h3><div class="gl-tools">${hasIdxGap ? `<span class="gl-pill is-xs warn">日K补拉中</span>` : ""}${macdWarnCnt ? `<span class="gl-pill is-xs warn">MACD顶背离(${macdWarnCnt})</span>` : ""}${vol && vol.vr5 != null ? `<span class="gl-muted gl-num">量比5日 ${fixed(vol.vr5)}x</span>` : `<span class="gl-muted">双轨守核</span>`}</div></header>
      <div class="gl-radar-tscroll"><table class="gl-table gl-idx-table is-compact"><thead><tr><th>指数</th><th class="gl-num">涨跌</th><th class="gl-num">MA5/10</th><th>分时承接</th></tr></thead><tbody>${idxRows || `<tr><td colspan="4" class="gl-empty">三大择时指数待同步</td></tr>`}</tbody></table></div>
      <p class="gl-idx-note"><b>轻重缓急：</b>热股最重要（破线常带下另两个，走强先于指数）＞ 全A ＞ 昨成交前十（锦上添花提级，单上一般不出手，缺热股配合多为普通大蓝筹）</p>
    </section>`;
  }

  function tradingMinuteOf(tStr) {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(scalar(tStr).trim());
    if (!m) return null;
    const raw = Number(m[1]) * 60 + Number(m[2]);
    // 严格连续竞价窗口：09:30-11:30（plotMin 0..120），13:00-14:56（plotMin 121..237，避免 11:30 与 13:00 碰撞丢点且排除 14:57-14:59 收盘竞价）
    if (raw >= 570 && raw <= 690) return {raw, plotMin: raw - 570};
    if (raw >= 780 && raw <= 896) return {raw, plotMin: 121 + (raw - 780)};
    return null;
  }

  function renderIntradayLimitChartCard(dlh, emo, shortObj, snap) {
    const trailObj = isRecord(dlh?.intraday_trail) ? dlh.intraday_trail : null;
    const rawPts = records(trailObj?.points?.length ? trailObj.points : snap?.breakout_radar?.limit_history);
    const byRaw = new Map();
    for (const p of rawPts) {
      const t = scalar(p.t).trim();
      const tmObj = tradingMinuteOf(t);
      const lu = number(p.limit_up);
      const ld = number(p.limit_down);
      if (!tmObj || lu === null || ld === null || lu < 0 || ld < 0) continue;
      byRaw.set(tmObj.raw, {t, raw: tmObj.raw, tm: tmObj.plotMin, limit_up: Math.round(lu), limit_down: Math.round(ld)});
    }
    const pts = [...byRaw.values()].sort((a, b) => a.raw - b.raw);

    const statusMap = new Map([
      ["live", ["info", "盘中实时"]],
      ["lunch", ["muted", "午休暂结"]],
      ["pending_close", ["warn", "待确认"]],
      ["stale", ["warn", "快照待更新"]],
      ["closed", ["muted", "收盘"]],
      ["fallback", ["warn", "底座回退"]],
    ]);
    const rawSt = scalar(trailObj?.status).trim();
    const stKey = statusMap.has(rawSt) ? rawSt : "";
    const statusBadge = stKey ? `<span class="gl-pill is-xs ${statusMap.get(stKey)[0]}">${statusMap.get(stKey)[1]}</span>` : "";
    // 严格仅按本组件实际数据自身 scope 决定口径标签，严禁跨组件借用父级/其他对象 scope
    const ownTrailScope = trailObj ? scalar(trailObj.scope) : "";
    const fallbackScope = scalar(emo?.scope);
    const activeScope = trailObj ? ownTrailScope : fallbackScope;
    const isTrailNonSt = activeScope === "non_st";
    const scopeLabel = activeScope === "all_market"
      ? "旧口径待更新"
      : isTrailNonSt
        ? (scalar(trailObj?.scope_label) || "全市场去ST")
        : "口径待同步";

    const fallbackLu = number(shortObj?.market_limit_up ?? emo?.limit_up);
    const fallbackLd = number(shortObj?.market_limit_down ?? emo?.limit_down);
    const curLu = pts.length ? pts[pts.length - 1].limit_up : (fallbackLu !== null && fallbackLu >= 0 ? Math.round(fallbackLu) : null);
    const curLd = pts.length ? pts[pts.length - 1].limit_down : (fallbackLd !== null && fallbackLd >= 0 ? Math.round(fallbackLd) : null);
    const firstPt = pts.length >= 2 ? pts[0] : null;
    const dLu = (firstPt && curLu !== null) ? curLu - firstPt.limit_up : null;
    const dLd = (firstPt && curLd !== null) ? curLd - firstPt.limit_down : null;
    const netNow = (curLu !== null && curLd !== null) ? curLu - curLd : null;
    const netCls = netNow === null ? "gl-muted" : netNow > 0 ? "gl-up" : netNow < 0 ? "gl-down" : "gl-muted";
    const fmtDelta = v => v === null ? "" : `<small class="gl-muted gl-num">${v > 0 ? `+${v}` : v === 0 ? "±0" : `${v}`}</small>`;

    const summaryBar = (curLu !== null || curLd !== null)
      ? `<div class="gl-il-strip gl-num">
          <span class="gl-il-stat"><span>涨停</span><strong class="gl-up">${curLu !== null ? curLu : "—"}</strong>${fmtDelta(dLu)}</span>
          <span class="gl-il-stat"><span>跌停</span><strong class="gl-down">${curLd !== null ? curLd : "—"}</strong>${fmtDelta(dLd)}</span>
          <span class="gl-il-stat"><span>净差</span><strong class="${netCls}">${netNow !== null ? (netNow > 0 ? `+${netNow}` : `${netNow}`) : "—"}</strong></span>
          <span class="gl-il-pts gl-muted">${pts.length ? `采样 ${pts.length} 点` : "等待盘中描点"}</span>
        </div>`
      : "";

    if (pts.length < 2) {
      const hint = pts.length === 1
        ? `已记录 ${pts[0].t} 实时样本（涨停 ${pts[0].limit_up} / 跌停 ${pts[0].limit_down}），连续竞价期间逐分钟延展曲线。`
        : `开盘连续竞价后自动逐分钟描点，实时追踪${isTrailNonSt ? "非ST" : ""}涨停与跌停数量变化趋势。`;
      return `<section class="gl-panel gl-radar-card gl-il-card" aria-label="盘中涨跌停数量变化图">
        <header class="gl-head">
          <div class="gl-radar-title"><h3>盘中涨跌停数量变化</h3>${statusBadge}</div>
          <div class="gl-tools">
            <span class="gl-dl-leg"><span><i class="is-up"></i>涨停</span><span><i class="is-down"></i>跌停</span></span>
            <span class="gl-muted">${esc(scopeLabel)}</span>
          </div>
        </header>
        ${summaryBar}
        <p class="gl-il-empty">${esc(hint)}</p>
      </section>`;
    }

    const W = 460, H = 122, padL = 30, padR = 14, padT = 12, padB = 22;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const peakUp = pts.reduce((m, p) => Math.max(m, p.limit_up), 0);
    const peakDn = pts.reduce((m, p) => Math.max(m, p.limit_down), 0);
    const rawMax = Math.max(peakUp, peakDn, 10);
    const yStep = rawMax <= 20 ? 5 : rawMax <= 60 ? 10 : rawMax <= 150 ? 20 : 50;
    const yMax = Math.ceil(rawMax / yStep) * yStep;
    const yMid = Math.round(yMax / 2);
    const yOf = v => padT + plotH * (1 - Math.max(0, Math.min(yMax, v)) / yMax);

    // 按真实交易分钟线性映射横轴（扣除午休，超 20 分钟断网缺口自动断线）
    const minTm = pts[0].tm;
    const maxTm = pts[pts.length - 1].tm;
    const tmSpan = maxTm - minTm;
    const xOfMin = tm => (tmSpan <= 0 ? padL + plotW * 0.5 : padL + (plotW * (tm - minTm)) / tmSpan);

    const GAP_MINUTES = 20;
    const segments = [];
    for (const p of pts) {
      const curSeg = segments[segments.length - 1];
      if (!curSeg || (p.tm - curSeg[curSeg.length - 1].tm) > GAP_MINUTES) {
        segments.push([p]);
      } else {
        curSeg.push(p);
      }
    }

    const baseY = (padT + plotH).toFixed(1);
    const segSvg = segments.map(seg => {
      const uPts = seg.map(p => ({x: xOfMin(p.tm), y: yOf(p.limit_up), v: p.limit_up, t: p.t}));
      const dPts = seg.map(p => ({x: xOfMin(p.tm), y: yOf(p.limit_down), v: p.limit_down, t: p.t}));
      if (seg.length === 1) {
        return `<circle class="gl-il-dot is-up" cx="${uPts[0].x.toFixed(1)}" cy="${uPts[0].y.toFixed(1)}" r="2.8"/>
          <circle class="gl-il-dot is-down" cx="${dPts[0].x.toFixed(1)}" cy="${dPts[0].y.toFixed(1)}" r="2.8"/>`;
      }
      const pUp = uPts.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
      const pDn = dPts.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
      const aUp = `M ${uPts[0].x.toFixed(1)},${baseY} L ${uPts.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ")} L ${uPts[uPts.length - 1].x.toFixed(1)},${baseY} Z`;
      const aDn = `M ${dPts[0].x.toFixed(1)},${baseY} L ${dPts.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ")} L ${dPts[dPts.length - 1].x.toFixed(1)},${baseY} Z`;
      return `<path class="gl-il-area is-up" d="${aUp}"/><path class="gl-il-area is-down" d="${aDn}"/><polyline class="gl-il-line is-up" points="${pUp}"/><polyline class="gl-il-line is-down" points="${pDn}"/>`;
    }).join("");

    const lastPt = pts[pts.length - 1];
    const lastUp = {x: xOfMin(lastPt.tm), y: yOf(lastPt.limit_up), v: lastPt.limit_up, t: lastPt.t};
    const lastDn = {x: xOfMin(lastPt.tm), y: yOf(lastPt.limit_down), v: lastPt.limit_down, t: lastPt.t};
    const fmtTm = tm => {
      const real = tm <= 120 ? 570 + tm : 780 + (tm - 121);
      return `${String(Math.floor(real / 60)).padStart(2, "0")}:${String(real % 60).padStart(2, "0")}`;
    };
    const xTicks = tmSpan <= 0
      ? [{x: xOfMin(minTm), label: pts[0].t, anchor: "middle"}]
      : tmSpan < 4
        ? [
            {x: xOfMin(minTm), label: pts[0].t, anchor: "start"},
            {x: xOfMin(maxTm), label: lastPt.t, anchor: "end"},
          ]
        : [
            {x: xOfMin(minTm), label: pts[0].t, anchor: "start"},
            {x: xOfMin(Math.round((minTm + maxTm) / 2)), label: fmtTm(Math.round((minTm + maxTm) / 2)), anchor: "middle"},
            {x: xOfMin(maxTm), label: lastPt.t, anchor: "end"},
          ];
    const maxUpRow = pts.reduce((b, p) => (!b || p.limit_up > b.limit_up) ? p : b, null);
    const maxDnRow = pts.reduce((b, p) => (!b || p.limit_down > b.limit_down) ? p : b, null);
    const gapNote = segments.length > 1 ? ` · 含 ${segments.length - 1} 处采样缺口` : "";
    const chartAria = `盘中${isTrailNonSt ? "非ST" : ""}涨跌停数量变化曲线（采样 ${pts.length} 点）：${pts[0].t} 至 ${lastPt.t}，最新涨停 ${curLu} 家、跌停 ${curLd} 家`;

    return `<section class="gl-panel gl-radar-card gl-il-card" aria-label="盘中涨跌停数量变化图">
      <header class="gl-head">
        <div class="gl-radar-title"><h3>盘中涨跌停数量变化</h3>${statusBadge}</div>
        <div class="gl-tools">
          <span class="gl-dl-leg"><span><i class="is-up"></i>涨停</span><span><i class="is-down"></i>跌停</span></span>
          <span class="gl-muted">${esc(scopeLabel)}</span>
        </div>
      </header>
      ${summaryBar}
      <div class="gl-il-chart-wrap">
        <svg class="gl-il-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(chartAria)}">
          <line class="gl-br-chart-grid" x1="${padL}" y1="${yOf(yMax).toFixed(1)}" x2="${W - padR}" y2="${yOf(yMax).toFixed(1)}"/>
          <line class="gl-br-chart-grid" x1="${padL}" y1="${yOf(yMid).toFixed(1)}" x2="${W - padR}" y2="${yOf(yMid).toFixed(1)}"/>
          <line class="gl-dl-zero" x1="${padL}" y1="${yOf(0).toFixed(1)}" x2="${W - padR}" y2="${yOf(0).toFixed(1)}"/>
          <text class="gl-br-chart-txt" x="${padL - 5}" y="${(yOf(yMax) + 3.5).toFixed(1)}" text-anchor="end">${yMax}</text>
          <text class="gl-br-chart-txt" x="${padL - 5}" y="${(yOf(yMid) + 3.5).toFixed(1)}" text-anchor="end">${yMid}</text>
          <text class="gl-br-chart-txt" x="${padL - 5}" y="${(yOf(0) + 3.5).toFixed(1)}" text-anchor="end">0</text>
          ${segSvg}
          <circle class="gl-il-dot is-up" cx="${lastUp.x.toFixed(1)}" cy="${lastUp.y.toFixed(1)}" r="3.6"><title>${esc(`${lastUp.t} ${isTrailNonSt ? "非ST" : ""}涨停 ${lastUp.v} 家`)}</title></circle>
          <circle class="gl-il-dot is-down" cx="${lastDn.x.toFixed(1)}" cy="${lastDn.y.toFixed(1)}" r="3.6"><title>${esc(`${lastDn.t} ${isTrailNonSt ? "非ST" : ""}跌停 ${lastDn.v} 家`)}</title></circle>
          ${xTicks.map(tk => `<text class="gl-br-chart-txt" x="${tk.x.toFixed(1)}" y="${H - 4}" text-anchor="${tk.anchor}">${esc(tk.label)}</text>`).join("")}
        </svg>
      </div>
      <div class="gl-dl-foot">
        <span class="gl-num">盘中峰值 <b class="gl-up">${maxUpRow.limit_up}</b>(${esc(maxUpRow.t)}) / <b class="gl-down">${maxDnRow.limit_down}</b>(${esc(maxDnRow.t)})${esc(gapNote)}</span>
        <span class="gl-dl-scope">${esc(scopeLabel)}</span>
      </div>
    </section>`;
  }

  function renderDailyLimitCard(dlh) {
    const rawItems = records(dlh?.items)
      .map(r => {
        const d = scalar(r.date).trim();
        const lu = number(r.limit_up);
        const ld = number(r.limit_down);
        if (!d || (lu === null && ld === null)) return null;
        return {
          date: d,
          limit_up: lu !== null && lu >= 0 ? Math.round(lu) : null,
          limit_down: ld !== null && ld >= 0 ? Math.round(ld) : null,
          natural_limit_up: number(r.natural_limit_up) !== null ? Math.round(number(r.natural_limit_up)) : null,
          blowup_rate: number(r.blowup_rate),
          blowup_count: number(r.blowup_count) !== null ? Math.round(number(r.blowup_count)) : null,
          is_live: Boolean(r.is_live),
          status: scalar(r.status).trim(),
        };
      })
      .filter(Boolean)
      .slice(-10);

    const srcKind = scalar(dlh?.source);
    const rawScope = scalar(dlh?.scope);
    const isNonStScope = rawScope === "non_st";
    const scopeLabel = rawScope === "all_market"
      ? "旧口径待更新"
      : srcKind === "history_base"
        ? (scalar(dlh?.scope_label) || "底座回退")
        : isNonStScope
          ? (scalar(dlh?.scope_label) || "全市场去ST")
          : srcKind === "kpl_rfa"
            ? "旧口径待更新"
            : "";

    if (!rawItems.length || srcKind === "unavailable") {
      return `<section class="gl-panel gl-radar-card gl-dl-card" aria-label="每日涨跌停家数">
        <header class="gl-head">
          <div class="gl-radar-title"><h3>每日涨跌停家数</h3><span class="gl-pill is-xs muted">同步中</span></div>
          <div class="gl-tools"><span class="gl-dl-leg"><span><i class="is-up"></i>涨停</span><span><i class="is-down"></i>跌停</span></span></div>
        </header>
        ${empty("正在同步近 10 个交易日涨跌停统计…")}
      </section>`;
    }

    const latest = rawItems[rawItems.length - 1];
    const prev = rawItems.length >= 2 ? rawItems[rawItems.length - 2] : null;
    const luNow = latest.limit_up;
    const ldNow = latest.limit_down;
    const hasBoth = luNow !== null && ldNow !== null;
    const dLu = (luNow !== null && prev && prev.limit_up !== null) ? luNow - prev.limit_up : null;
    const dLd = (ldNow !== null && prev && prev.limit_down !== null) ? ldNow - prev.limit_down : null;
    const netNow = hasBoth ? luNow - ldNow : null;
    const totNow = hasBoth ? luNow + ldNow : null;
    const upSharePct = hasBoth && totNow > 0 ? +(luNow / totNow * 100).toFixed(1) : null;
    const dnSharePct = hasBoth && totNow > 0 ? +(ldNow / totNow * 100).toFixed(1) : null;

    const shortDay = d => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
      return m ? `${Number(m[2])}/${Number(m[3])}` : d.slice(-5);
    };
    const prevPrefix = dlh?.prev_is_consecutive === true
      ? "较昨"
      : (prev ? `较${shortDay(prev.date)}` : "");
    const deltaChip = val => {
      if (val === null || !prevPrefix) return "";
      if (val === 0) return `<small class="gl-dl-delta gl-muted gl-num">${esc(prevPrefix)} 持平</small>`;
      return `<small class="gl-dl-delta gl-muted gl-num">${esc(prevPrefix)} ${val > 0 ? "+" : ""}${val}</small>`;
    };

    const rawSt = latest.status || scalar(dlh?.status).trim()
      || (srcKind === "history_base" ? "fallback" : "");
    const statusMap = new Map([
      ["live", ["info", "盘中实时"]],
      ["lunch", ["muted", "午休暂结"]],
      ["pending_close", ["warn", "待确认"]],
      ["stale", ["warn", "快照待更新"]],
      ["closed", ["muted", "收盘"]],
      ["fallback", ["warn", "底座回退"]],
    ]);
    const stKey = statusMap.has(rawSt) ? rawSt : "pending_close";
    const [stTone, stText] = statusMap.get(stKey);
    const statusBadge = `<span class="gl-pill is-xs ${stTone}">${stText}</span>`;

    // 双向镜像柱状图（严格 1:1 真实同比例尺：红柱向上=涨停，绿柱向下=跌停，零轴绝不截断且绝不强设最小柱高）
    const W = 460, H = 194, padL = 16, padR = 8, padT = 22, padB = 38;
    const plotH = H - padT - padB;
    const innerW = W - padL - padR;
    const peakUp = rawItems.reduce((mx, r) => Math.max(mx, r.limit_up || 0), 0);
    const peakDown = rawItems.reduce((mx, r) => Math.max(mx, r.limit_down || 0), 0);
    const effUp = Math.max(peakUp, 12);
    const effDown = Math.max(peakDown, 12);
    const upperH = Math.round(Math.max(36, Math.min(plotH - 34, plotH * (effUp / (effUp + effDown)))));
    const lowerH = plotH - upperH;
    const zeroY = padT + upperH;
    const scale = (peakUp > 0 || peakDown > 0)
      ? Math.min(upperH / Math.max(peakUp, 1), lowerH / Math.max(peakDown, 1))
      : 0;

    const n = rawItems.length;
    const step = innerW / Math.max(n, 1);
    const barW = n <= 5 ? 24 : n <= 7 ? 20 : n <= 8 ? 18 : 16;
    const halfW = barW / 2;
    const upBarSvg = (x, h) => {
      const x1 = +x.toFixed(1), y = +(zeroY - h).toFixed(2);
      if (h < 2) {
        return `<rect class="gl-dl-bar-up" x="${x1}" y="${y}" width="${barW}" height="${+h.toFixed(2)}"/>`;
      }
      const r = Math.min(2, h / 2, halfW);
      const x2 = +(x + barW).toFixed(1);
      return `<path class="gl-dl-bar-up" d="M ${x1},${zeroY} L ${x1},${+(y + r).toFixed(2)} Q ${x1},${y} ${+(x1 + r).toFixed(2)},${y} L ${+(x2 - r).toFixed(2)},${y} Q ${x2},${y} ${x2},${+(y + r).toFixed(2)} L ${x2},${zeroY} Z"/>`;
    };
    const downBarSvg = (x, h) => {
      const x1 = +x.toFixed(1), y = +(zeroY + h).toFixed(2);
      if (h < 2) {
        return `<rect class="gl-dl-bar-down" x="${x1}" y="${zeroY}" width="${barW}" height="${+h.toFixed(2)}"/>`;
      }
      const r = Math.min(2, h / 2, halfW);
      const x2 = +(x + barW).toFixed(1);
      return `<path class="gl-dl-bar-down" d="M ${x1},${zeroY} L ${x1},${+(y - r).toFixed(2)} Q ${x1},${y} ${+(x1 + r).toFixed(2)},${y} L ${+(x2 - r).toFixed(2)},${y} Q ${x2},${y} ${x2},${+(y - r).toFixed(2)} L ${x2},${zeroY} Z"/>`;
    };

    const colsSvg = rawItems.map((r, i) => {
      const isLatest = i === n - 1;
      const cx = +(padL + (i + 0.5) * step).toFixed(1);
      const colX = +(padL + i * step + 1).toFixed(1);
      const colW = +Math.max(12, step - 2).toFixed(1);
      const bx = cx - halfW;
      const lu = r.limit_up;
      const ld = r.limit_down;
      const hUp = lu !== null && lu > 0 ? +(lu * scale).toFixed(2) : 0;
      const hDn = ld !== null && ld > 0 ? +(ld * scale).toFixed(2) : 0;
      const upLblY = +(zeroY - hUp - 5).toFixed(1);
      const dnLblY = +(zeroY + hDn + 12).toFixed(1);
      const dTxt = isLatest && stKey === "live" ? "今日" : shortDay(r.date);
      const net = (lu !== null && ld !== null) ? lu - ld : null;
      const tipParts = [
        `${r.date}${r.is_live ? " (盘中实时)" : ""}`,
        `涨停 ${lu !== null ? `${lu}家` : "—"}`,
        `跌停 ${ld !== null ? `${ld}家` : "—"}`,
        net !== null ? `净差 ${net > 0 ? "+" : ""}${net}` : "",
        r.blowup_rate != null ? `炸板率 ${fixed(r.blowup_rate, false).replace(/\.00$/, "")}%${r.blowup_count != null ? ` (${r.blowup_count}家)` : ""}` : "",
      ].filter(Boolean).join(" · ");

      return `<g class="gl-dl-col${isLatest ? " is-latest" : ""}" tabindex="0" role="img" aria-label="${esc(tipParts)}">
        <title>${esc(tipParts)}</title>
        <rect class="gl-dl-col-bg" x="${colX}" y="4" width="${colW}" height="${H - 8}" rx="5"/>
        ${hUp > 0 ? upBarSvg(bx, hUp) : ""}
        ${hDn > 0 ? downBarSvg(bx, hDn) : ""}
        <text class="gl-dl-val is-up${lu === 0 || lu === null ? " is-zero" : ""}" x="${cx}" y="${upLblY}" text-anchor="middle">${lu !== null ? lu : "—"}</text>
        <text class="gl-dl-val is-down${ld === 0 || ld === null ? " is-zero" : ""}" x="${cx}" y="${dnLblY}" text-anchor="middle">${ld !== null ? ld : "—"}</text>
        <text class="gl-dl-day" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(dTxt)}</text>
      </g>`;
    }).join("");

    const validLu = rawItems.filter(r => r.limit_up !== null);
    const validLd = rawItems.filter(r => r.limit_down !== null);
    const avgLu = validLu.length ? Math.round(validLu.reduce((s, r) => s + r.limit_up, 0) / validLu.length) : null;
    const avgLd = validLd.length ? Math.round(validLd.reduce((s, r) => s + r.limit_down, 0) / validLd.length) : null;
    const maxLuRow = validLu.reduce((best, r) => (!best || r.limit_up > best.limit_up) ? r : best, null);
    const maxLdRow = validLd.reduce((best, r) => (!best || r.limit_down > best.limit_down) ? r : best, null);

    const netCls = netNow === null ? "gl-muted" : netNow > 0 ? "gl-up" : netNow < 0 ? "gl-down" : "gl-muted";
    const netText = !hasBoth ? "数据不完整" : netNow === 0 ? "多空均衡" : `净差 ${netNow > 0 ? "+" : ""}${netNow}`;
    const subMetric = !hasBoth
      ? ""
      : totNow === 0
        ? "暂无涨跌停"
        : latest.blowup_rate != null
          ? `炸板率 ${fmt(latest.blowup_rate, 1)}%${latest.blowup_count != null ? ` (${latest.blowup_count}家)` : ""}`
          : `涨停占比 ${Math.round(upSharePct)}%`;
    const ratioHtml = !hasBoth
      ? ""
      : `<div class="gl-dl-ratio" role="img" aria-label="${totNow > 0 ? `当日涨停与跌停占比 ${Math.round(upSharePct)}% 对 ${Math.round(dnSharePct)}%` : "当日暂无涨停与跌停股票"}">
          ${totNow > 0
            ? `<span class="is-up" style="width:${upSharePct}%"></span><span class="is-down" style="width:${dnSharePct}%"></span>`
            : `<span class="is-flat"></span>`}
        </div>`;
    const dayTagSuffix = stKey === "live" ? " 实时" : stKey === "lunch" ? " 午休" : stKey === "pending_close" ? " 待确认" : stKey === "stale" ? " 待更新" : "";
    const chartAria = `近 ${n} 个交易日每日涨跌停家数双向柱状图：最新 ${latest.date} 涨停 ${luNow ?? "缺失"} 家、跌停 ${ldNow ?? "缺失"} 家`;

    return `<section class="gl-panel gl-radar-card gl-dl-card" aria-label="每日涨跌停家数">
      <header class="gl-head">
        <div class="gl-radar-title">
          <h3>每日涨跌停家数</h3>
          ${statusBadge}
        </div>
        <div class="gl-tools">
          <span class="gl-dl-leg"><span><i class="is-up"></i>涨停</span><span><i class="is-down"></i>跌停</span></span>
          <span class="gl-muted gl-num"${scopeLabel ? ` title="数据口径：${esc(scopeLabel)}"` : ""}>近${n}日</span>
        </div>
      </header>
      <div class="gl-dl-summary">
        <div class="gl-dl-kpi is-up">
          <div class="gl-dl-kpi-top"><span>涨停</span>${deltaChip(dLu)}</div>
          <div class="gl-dl-kpi-val"><strong class="gl-up gl-num">${luNow !== null ? luNow : "—"}</strong><small class="gl-muted">家</small></div>
        </div>
        <div class="gl-dl-balance">
          <div class="gl-dl-bal-head">
            <span class="gl-muted gl-num">${esc(shortDay(latest.date))}${esc(dayTagSuffix)}</span>
            <strong class="gl-num ${netCls}">${esc(netText)}</strong>
          </div>
          ${ratioHtml}
          ${subMetric ? `<div class="gl-dl-bal-sub gl-muted gl-num">${esc(subMetric)}</div>` : ""}
        </div>
        <div class="gl-dl-kpi is-down">
          <div class="gl-dl-kpi-top">${deltaChip(dLd)}<span>跌停</span></div>
          <div class="gl-dl-kpi-val"><strong class="gl-down gl-num">${ldNow !== null ? ldNow : "—"}</strong><small class="gl-muted">家</small></div>
        </div>
      </div>
      <div class="gl-dl-chart-wrap">
        <svg class="gl-dl-svg" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(chartAria)}">
          <line class="gl-dl-grid" x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}"/>
          <line class="gl-dl-grid" x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}"/>
          <line class="gl-dl-zero" x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}"/>
          <text class="gl-dl-zero-lbl" x="${padL - 4}" y="${zeroY + 3}" text-anchor="end">0</text>
          ${colsSvg}
        </svg>
      </div>
      <div class="gl-dl-foot">
        <span class="gl-num">近${n}日均 <b class="gl-up">${avgLu !== null ? avgLu : "—"}</b>↑ / <b class="gl-down">${avgLd !== null ? avgLd : "—"}</b>↓</span>
        ${maxLuRow && maxLdRow ? `<span class="gl-num">峰值 <b class="gl-up">${maxLuRow.limit_up}</b>(${esc(shortDay(maxLuRow.date))}) / <b class="gl-down">${maxLdRow.limit_down}</b>(${esc(shortDay(maxLdRow.date))})</span>` : ""}
        ${scopeLabel ? `<span class="gl-dl-scope">${esc(scopeLabel)}</span>` : ""}
      </div>
    </section>`;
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
    const brSnap = isRecord(snap?.breakout_radar) ? snap.breakout_radar : null;
    const brProb = number(brSnap?.probability);
    const brTone = brSnap?.tone === "ok" ? "ok" : brSnap?.tone === "warn" ? "warn" : "info";
    const subView = state.radarSubView === "breakout" ? "breakout" : "main";
    const brSubLabel = brProb !== null ? `变盘共振 ${Math.round(brProb)}分` : "变盘共振";
    const brSubTip = brSnap?.headline || "切换至扶摇雷达第二界面：十年验证五维+微观结构变盘强度指数（三指数最高权重）、大空头止跌、双软件人气合力板块与个股";
    const head = `<header class="gl-head gl-radar-head-compact">
      <div class="gl-radar-title"><h2>扶摇雷达</h2>
        <div class="gl-seg gl-radar-subtabs" role="tablist" aria-label="扶摇雷达子界面">
          <button type="button" id="gl-radar-tab-main" role="tab" data-action="radar-subview" data-value="main" aria-selected="${subView === "main"}" aria-controls="gl-radar-tabpanel" tabindex="${subView === "main" ? "0" : "-1"}">主战场</button>
          <button type="button" id="gl-radar-tab-breakout" role="tab" data-action="radar-subview" data-value="breakout" aria-selected="${subView === "breakout"}" aria-controls="gl-radar-tabpanel" tabindex="${subView === "breakout" ? "0" : "-1"}" class="gl-br-subtab is-${brTone}" title="${esc(brSubTip)}">${esc(brSubLabel)}</button>
        </div>
        <span class="gl-pill is-xs ${state.radarSse ? "info" : "muted"}">${esc(sseText)}</span>
        <span class="gl-pill is-xs ${barkOk ? "info" : "warn"}">${barkOk ? "手表Bark:AES已就绪" : "手表Bark:未配置"}</span>
      </div>
      <div class="gl-tools gl-radar-tools">
        <button type="button" class="gl-rbtn is-sm" data-action="radar-req-notify">${esc(notifLabel)}</button>
        <button type="button" class="gl-rbtn is-sm" data-action="radar-toggle-sound">${state.radarSound ? "提示音:开" : "提示音:关"}</button>
        <button type="button" class="gl-rbtn is-sm is-accent" data-action="radar-notify-test">测试电脑+手表提醒</button>
      </div>
    </header>`;
    const notice = state.radarNotice
      ? `<div class="gl-radar-notice is-compact" role="status"><span>${esc(state.radarNotice)}</span><button type="button" class="gl-rbtn-x" data-action="radar-dismiss-notice" aria-label="关闭提示">×</button></div>` : "";
    const authBar = state.radarNeedAuth
      ? `<form class="gl-radar-auth" data-radar-form="edit-auth" autocomplete="off">
          <span class="gl-pill is-xs warn">需编辑口令</span>
          <input type="password" name="secret" placeholder="输入天枢编辑口令（仅当前页内存保存）" required>
          <button type="submit" class="gl-rbtn is-xs is-accent">解锁并继续</button>
          <button type="button" class="gl-rbtn is-xs" data-action="radar-auth-cancel">取消</button>
        </form>` : "";
    if (!snap) {
      return head + notice + authBar + `<div id="gl-radar-tabpanel" role="tabpanel" aria-labelledby="gl-radar-tab-${subView}" class="gl-panel">${empty(state.radarError ? "扶摇雷达暂未连接，请点击刷新重试。" : "正在连接扶摇实时雷达…")}</div>`;
    }
    const reg = snap.regime || {};
    const openTrk = reg.open_track || {};
    const holdTrk = reg.hold_track || {};
    const mtWrap = snap.mainstream_themes || {};
    const mtItems = records(mtWrap.items);
    const stageSteps = records(mtWrap.stage_steps).length ? records(mtWrap.stage_steps) : [
      {code: "SEED", label: "萌芽试错"}, {code: "D1_BURST", label: "D1 爆发"},
      {code: "D2_CLIMAX", label: "D2 高潮"}, {code: "SMALL_DIV", label: "小分歧"},
      {code: "BIG_DIV", label: "大分歧"}, {code: "HIGH_LOW_CUT", label: "高位/高低切"},
      {code: "EBB", label: "退潮出清"}
    ];
    const secExp = snap.sector_expectation || {};
    const hold = snap.holdings || {};
    const vol = snap.volume || {};
    const volFlow = snap.volume_flow || {};
    const ovs = snap.overseas || {};
    const domSt = secExp.domestic_weights_state || {};
    const ovSt = hold.overall || {};
    const alerts = records(hold.sell_alerts);
    const todayExecs = records(hold.today_executions);
    const activeExecs = todayExecs.filter(e => !e.undone);
    const holdMap = new Map(list(hold.items).map(h => [scalar(h.code), h]));
    const busy = Boolean(state.tradeBusy);
    const availPct = number(hold.available_pct);

    const staleBar = snap.data_mode === "stale" || !reg.data_ready
      ? `<div class="gl-radar-stale is-compact" role="alert">${esc(reg.summary || "实时行情已过期或未就绪，已暂停买卖参考")}</div>` : "";

    if (subView === "breakout") {
      return `<div class="gl-radar-deck gl-br-deck">${head}${notice}${authBar}${staleBar}<div id="gl-radar-tabpanel" role="tabpanel" aria-labelledby="gl-radar-tab-breakout" class="gl-br-tabpanel">${renderBreakoutSubView(snap, state)}</div></div>`;
    }

    const undoQuickBtn = hold.undo
      ? `<button type="button" class="gl-rbtn is-xs" data-action="radar-undo-trade" data-value="${esc(hold.undo.id)}" ${busy ? "disabled" : ""}>撤销上笔 · ${esc(hold.undo.name || hold.undo.code)} ${esc(({buy: "买入", sell: "卖出", half: "减半"})[hold.undo.action] || "")}</button>` : "";
    const execFoldBtn = todayExecs.length
      ? `<button type="button" class="gl-rbtn is-xs" data-action="radar-toggle-execs" aria-expanded="${Boolean(state.radarShowExecs)}">今日已执行 ${activeExecs.length}${state.radarShowExecs ? " ▴" : " ▾"}</button>` : "";
    const execListHtml = state.radarShowExecs && todayExecs.length
      ? `<div class="gl-exec-log" data-scroll="execs">${todayExecs.map(e => {
          const sideLbl = e.action === "buy" ? "已买入" : e.action === "half" ? "已减半" : "已卖出";
          const sideCls = e.action === "buy" ? "ok" : "danger";
          return `<div class="gl-exec-item${e.undone ? " is-undone" : ""}">
            <span class="gl-pill is-xs ${e.undone ? "muted" : sideCls}">${esc(sideLbl)}</span>
            <time class="gl-muted">${esc(e.ts)}</time>
            <strong>${esc(e.name)}</strong><small class="gl-muted">${esc(e.code)}</small>
            <span class="gl-num">${e.action === "buy" ? "+" : "-"}${fmtW(e.delta_weight_pct)}% → 仓${fmtW(e.after_weight_pct)}%</span>
            ${e.price != null ? `<small class="gl-muted gl-num">@${fixed(e.price)}</small>` : ""}
            ${e.undone ? `<small class="gl-muted">已撤销</small>` : (e.can_undo ? `<button type="button" class="gl-rbtn is-xs" data-action="radar-undo-trade" data-value="${esc(e.id)}" ${busy ? "disabled" : ""}>撤销</button>` : "")}
          </div>`;
        }).join("")}</div>` : "";

    const sellBar = ((alerts.length && reg.data_ready) || todayExecs.length)
      ? `<section class="gl-radar-alerts is-compact" role="region" aria-label="盘中执行建议">
          <div class="gl-alerts-barhead">
            <div class="gl-radar-title">
              ${alerts.length && reg.data_ready ? `<span class="gl-pill is-xs danger">待处理卖出 ${alerts.length} 项</span>` : `<span class="gl-pill is-xs ok">当前无待卖警报</span>`}
              <small class="gl-muted">仅记录盘中实操并更新私仓，不发送委托</small>
            </div>
            <div class="gl-tools">${undoQuickBtn}${execFoldBtn}</div>
          </div>
          ${alerts.length && reg.data_ready ? `<div class="gl-alerts-scroll" data-scroll="sell">${alerts.map(a => `<div class="gl-radar-alert-row is-compact">
            <span class="gl-pill is-xs danger">${esc(a.urgency)} 卖出</span>
            <strong class="gl-al-name">${esc(a.name)}</strong><small class="gl-muted">(${esc(a.code)} · 仓${fmtW(a.weight_pct)}%)</small>
            <strong class="gl-al-act">${esc(a.action_text)}</strong>
            <span class="gl-al-reason gl-muted" title="${esc(a.reason)}">${esc(a.reason)}</span>
            <span class="gl-al-btns">
              <button type="button" class="gl-exec-btn is-trim" data-action="radar-exec-half" data-value="${esc(a.code)}" data-name="${esc(a.name)}" data-alert="${esc(a.action_text)}" aria-label="${esc(a.name)} 已减半" ${busy ? "disabled" : ""}>已减半</button>
              <button type="button" class="gl-exec-btn is-sell" data-action="radar-exec-sell" data-value="${esc(a.code)}" data-name="${esc(a.name)}" data-alert="${esc(a.action_text)}" aria-label="${esc(a.name)} 我已卖出" ${busy ? "disabled" : ""}>我已卖出</button>
            </span>
          </div>`).join("")}</div>` : ""}
          ${execListHtml}
        </section>` : "";

    const sortedIndices = sortThreeIndices(snap.three_indices);
    const hotIdx = sortedIndices.find(it => it.meta.code === "883910")?.x;
    const otherAbove10 = sortedIndices.some(it => it.meta.code !== "883910" && it.x.above10 === true);
    const hasBackendWarnField = Object.prototype.hasOwnProperty.call(reg, "hot_drag_warning");
    const canFallbackWarn = !hasBackendWarnField && reg.data_ready !== false && snap.data_fresh !== false && snap.data_mode !== "stale";
    const hotDragWarn = hasBackendWarnField
      ? scalar(reg.hot_drag_warning)
      : (canFallbackWarn && hotIdx && hotIdx.above10 === false && otherAbove10
        ? "[核心]同花顺热股位于10日线下（最重要先导指标），破线一般会带下另外两个，且缺热股配合时昨成交前十多为普通大蓝筹，严防拖累补跌"
        : "");

    // 1. 紧凑双轨指挥条
    const modeTag = snap.data_mode === "live" ? "实盘" : snap.data_mode === "stale" ? "过期" : "复盘";
    const openCapTxt = openTrk.cap_pct != null ? `${openTrk.cap_pct}%` : (reg.target_cap_pct != null ? `${reg.target_cap_pct}%` : "待定");
    const holdCapTxt = holdTrk.cap_pct != null ? `${holdTrk.cap_pct}%` : openCapTxt;
    const commander = `<section class="gl-panel gl-radar-cmd is-compact" data-tone="${radarTone(reg.signal_tone)}">
      <div class="gl-radar-cmd-main">
        <div class="gl-radar-cmd-top">
          <span class="gl-radar-badge" data-tone="${radarTone(reg.signal_tone)}">${esc(reg.action_code || "WAIT")}</span>
          <strong>${esc((snap.data_mode === "post_close_review" ? "[复盘] " : "") + (reg.action_label || "待同步"))}</strong>
          <span class="gl-muted">${esc(modeTag)} ${esc(snap.data_as_of || "--")} · ${esc(shortTime(snap.server_time))}</span>
        </div>
        <div class="gl-radar-tracks is-compact">
          <div class="gl-radar-track">
            <span class="gl-pill is-xs ${openTrk.action === "BUY" ? "ok" : openTrk.action === "PROBE" ? "info" : openTrk.action === "FORBID" ? "danger" : "warn"}">开仓轨 ${esc(openTrk.action || "--")}</span>
            <span>${esc(openTrk.reason || reg.summary || "")}</span>
          </div>
          <div class="gl-radar-track">
            <span class="gl-pill is-xs ${holdTrk.action === "SELL_ALL" ? "danger" : holdTrk.action === "HOLD_STRONG" ? "ok" : "warn"}">持仓轨 ${esc(holdTrk.action || "--")}</span>
            <span>${esc(holdTrk.reason || "")}</span>
          </div>
        </div>
        ${hotDragWarn ? `<div class="gl-idx-warn" role="alert"><span class="gl-idx-tag is-primary">核心预警</span><span>${esc(hotDragWarn)}</span></div>` : ""}
      </div>
      <div class="gl-radar-caps is-compact">
        <div class="gl-radar-capbox"><span>开仓上限</span><strong class="gl-num ${reg.signal_tone === "ok" ? "gl-up" : reg.signal_tone === "danger" ? "gl-down" : ""}">${esc(openCapTxt)}</strong><small>MA10 ${esc(reg.votes10 ?? "-")}/3</small></div>
        <div class="gl-radar-capbox"><span>持仓上限</span><strong class="gl-num ${holdTrk.action === "SELL_ALL" ? "gl-down" : "gl-warn-txt"}">${esc(holdCapTxt)}</strong><small>双轨守核</small></div>
        <div class="gl-radar-capbox"><span>当前实仓</span><strong class="gl-num">${fmt(hold.total_weight_pct ?? 0, 1)}%</strong><small class="${ovSt.status === "danger" ? "gl-down" : ovSt.status === "warn" ? "gl-warn-txt" : "gl-muted"}">${esc(ovSt.label || "空仓")}</small></div>
      </div>
    </section>`;

    // 2. 实时量能与板块量能去向双栏主角
    const volumeFlowPanel = renderVolumeFlowCard(vol, volFlow, state);

    // 3. 主战场双栏合并：左 58% 主流题材多板块并列直展（不局限于一屏）+ 右 42% 持仓诊断 & 三大择时指数
    const buyDraft = state.radarBuyDraft;
    const focusedTheme = mtItems.some(x => x.theme === state.radarMainTheme) ? state.radarMainTheme : "";
    const mainCount = mtItems.filter(m => m.tier === "MAIN").length;
    const subCount = mtItems.filter(m => m.tier === "SUB").length;
    const otherCount = mtItems.length - mainCount - subCount;
    const countParts = [];
    if (mainCount) countParts.push(`${mainCount}主`);
    if (subCount) countParts.push(`${subCount}支`);
    if (otherCount) countParts.push(`${otherCount}其余`);
    const mtCountBadge = mtItems.length
      ? `<span class="gl-pill is-xs info">共 ${mtItems.length} 个板块${countParts.length ? ` · ${countParts.join(" / ")}` : ""}</span>`
      : "";

    const mtQuickTabsHtml = mtItems.length > 1
      ? `<div class="gl-mt-tabs is-compact gl-mt-jumpbar" data-scroll="themes" role="navigation" aria-label="主流题材快速定位">${mtItems.map((m, idx) => {
          const isFocused = m.theme === focusedTheme;
          const tierTag = m.tier === "MAIN" ? "主线" : m.tier === "SUB" ? "支线" : m.tier === "FADING" ? "退潮" : "试错";
          const tierCls = m.tier === "MAIN" ? "ok" : m.tier === "FADING" ? "danger" : m.tier === "SUB" ? "info" : "muted";
          return `<button type="button" class="gl-mt-tab is-compact${isFocused ? " is-active" : ""}" data-action="radar-main-theme" data-value="${esc(m.theme)}" aria-pressed="${isFocused}" title="定位高亮第 ${idx + 1} 个板块：${esc(m.theme)}">
            <span class="gl-pill is-xs ${tierCls}">${esc(tierTag)}</span>
            <strong>${esc(m.theme)}</strong>
            <span class="gl-pill is-xs ${radarTone(m.stage_tone)}">${esc(m.stage_label)}</span>
            <small class="gl-muted gl-num">停${fmt(m.limit_up_count ?? 0, 0)} · ${fmt(m.core_eff_amt_yi, 0)}亿</small>
          </button>`;
        }).join("")}</div>`
      : "";

    state.radarCoreRows = [];
    let mainstreamBody = empty("正在汇总当日涨停池与主流题材梯队…");
    if (mtItems.length) {
      const boardCardsHtml = mtItems.map((mt, mtIdx) => {
        const tiers = mt.tiers || {};
        const midAl = mt.mid_alert || {};
        const curStageIdx = Number.isInteger(mt.stage_index) ? mt.stage_index : 0;
        const tierTag = mt.tier === "MAIN" ? "主线" : mt.tier === "SUB" ? "支线" : mt.tier === "FADING" ? "退潮" : "试错";
        const tierCls = mt.tier === "MAIN" ? "ok" : mt.tier === "FADING" ? "danger" : mt.tier === "SUB" ? "info" : "muted";
        const isFocused = mt.theme === focusedTheme;
        const cycleTxt = number(mt.cycle_day) > 0 ? `D${fmt(mt.cycle_day, 0)}` : "";
        const avgPctVal = number(mt.core_avg_pct);

        const timelineHtml = `<ol class="gl-mt-steps is-compact" aria-label="${esc(mt.theme)} 7阶段生命周期">${stageSteps.map((st, idx) => {
          const isCur = st.code === mt.stage;
          const isPast = idx < curStageIdx && mt.stage !== "EBB";
          const cls = isCur ? `is-current is-${radarTone(mt.stage_tone)}` : isPast ? "is-past" : "";
          return `<li class="gl-mt-step ${cls}"><span class="gl-mt-step-idx">${idx + 1}</span><span class="gl-mt-step-lbl">${esc(st.label)}</span></li>`;
        }).join("")}</ol>`;

        const coreRows = [];
        const seenCodes = new Set();
        const pushTier = (rows, fallbackRole, roleTone) => {
          for (const s of records(rows)) {
            const c = scalar(s.code);
            if (!c || seenCodes.has(c)) continue;
            seenCodes.add(c);
            const roleLabel = scalar(s.tier_role) || fallbackRole;
            const toneCls = roleLabel === "连板高标" ? "warn" : roleTone;
            const globalIdx = state.radarCoreRows.length;
            state.radarCoreRows.push({...s, _theme: mt.theme});
            coreRows.push({s, roleLabel, roleTone: toneCls, globalIdx});
          }
        };
        pushTier(tiers.dragons, "总龙头", "ok");
        pushTier(tiers.cap_leaders, "容量中军", "info");
        pushTier(tiers.elastics, "20cm弹性", "warn");

        const coreTableRows = coreRows.length ? coreRows.map(({s, roleLabel, roleTone, globalIdx}) => {
          const bTxt = s.boards >= 2 ? `${s.boards}板` : (s.is_lu ? "首板" : "");
          const yzTag = s.is_yizi ? `<span class="gl-pill is-xs info">一字</span>` : "";
          const extraFlag = (s.dev_space_left != null && s.dev_space_left <= 20)
            ? `<small class="gl-warn-txt"> 异动余${fmt(s.dev_space_left, 0)}%</small>`
            : (s.open_gate === "forbid" ? `<small class="gl-down"> ${esc(s.open_gate_label)}</small>` : "");
          const scoreVal = number(s.status_score);
          const scoreTip = scalar(s.status_summary) || "六维地位评分（先发/高度/抗跌/回流/带动/容量）";
          const tip = [s.reason, s.status_summary, s.open_gate_label ? `开盘:${s.open_gate_label}` : ""].filter(Boolean).join(" | ");
          const held = holdMap.get(scalar(s.code));
          const sigTxt = scalar(s.signal_label) || "观察";
          const isForbidOrSell = s.tone === "danger"
            || s.open_gate === "forbid"
            || openTrk.action === "CASH"
            || /禁开|禁买|卖|清仓/.test(sigTxt);
          const isBuying = buyDraft && buyDraft.source === "core" && buyDraft.code === scalar(s.code)
            && buyDraft.theme === mt.theme;
          const heldTag = held ? ` <span class="gl-pill is-xs info" title="当前私仓已持有">已持 ${fmtW(held.weight_pct)}%</span>` : "";
          const buyControl = isBuying
            ? renderInlineBuyForm(buyDraft, availPct, busy)
            : (held
                ? `<button type="button" class="gl-exec-btn is-ledger is-inline" data-action="radar-buy-open" data-value="${esc(mt.theme)}::${esc(s.code)}" data-code="${esc(s.code)}" data-theme="${esc(mt.theme)}" title="手动补记一笔加仓（仅记账，不发委托）" aria-label="${esc(s.name)} 记加仓" ${busy ? "disabled" : ""}>+ 记加仓</button>`
                : (isForbidOrSell
                    ? ""
                    : `<button type="button" class="gl-exec-btn is-ledger is-inline" data-action="radar-buy-open" data-value="${esc(mt.theme)}::${esc(s.code)}" data-code="${esc(s.code)}" data-theme="${esc(mt.theme)}" title="仅手动记账：若已在券商买入此票可点此登记（不代表当前持有或买入信号）" aria-label="${esc(s.name)} 记买入" ${busy ? "disabled" : ""}>+ 记买入</button>`));
          return `<tr>
            <td data-label="梯队"><span class="gl-pill is-xs ${roleTone}" title="${esc(scoreTip)}">${esc(roleLabel)}</span></td>
            <th scope="row" data-label="核心标的"><strong>${esc(s.name)}</strong> <small class="gl-muted">${esc(s.code)}</small>${bTxt ? ` <span class="gl-pill is-xs ok">${esc(bTxt)}</span>` : ""}${yzTag}</th>
            <td class="gl-num" data-label="地位分" title="${esc(scoreTip)}"><strong>${scoreVal !== null ? `${fmt(scoreVal, 0)}分` : "—"}</strong></td>
            <td class="gl-num" data-label="现价/涨跌">${s.price != null ? fixed(s.price) : "—"} <strong class="${tone(s.pct)}">${pct(s.pct)}</strong> <small class="gl-muted">${s.amount_yi != null ? `${fmt(s.amount_yi, 0)}亿` : ""}</small></td>
            <td class="gl-mt-sigcell" data-label="信号">${`<span class="gl-pill is-xs ${radarTone(s.tone)}" title="${esc(tip)}">${esc(sigTxt)}</span>`}${extraFlag}${heldTag}${buyControl}</td>
          </tr>`;
        }).join("") : `<tr><td colspan="5" class="gl-empty gl-mt-empty-row">当前题材暂无达标核心票</td></tr>`;

        const midWatchRows = records(tiers.mid_watch);
        const midChipsHtml = midWatchRows.length
          ? midWatchRows.slice(0, 6).map(m => `<span class="gl-radar-chip is-xs"><span>${esc(m.name)}</span><strong class="gl-num ${tone(m.pct)}">${pct(m.pct)}</strong></span>`).join("")
          : `<span class="gl-muted">待同步</span>`;

        const hlcRows = mt.hlc_active ? records(tiers.low_cut_cands) : [];
        const hlcStripHtml = hlcRows.length ? `<div class="gl-mt-strip is-compact">
          <span class="gl-pill is-xs info">高低切候选</span>
          <div class="gl-mt-chips">${hlcRows.map(m => `<span class="gl-radar-chip is-xs"><span>${esc(m.name)}</span><strong class="gl-num ${tone(m.pct)}">${pct(m.pct)}</strong></span>`).join("")}</div>
        </div>` : "";

        return `<article class="gl-mt-card${mt.tier === "MAIN" ? " is-main" : ""}${isFocused ? " is-focused" : ""}" data-theme-card="${esc(mt.theme)}">
          <header class="gl-mt-card-head">
            <div class="gl-mt-card-title">
              <span class="gl-pill is-xs ${tierCls}">${esc(tierTag)}</span>
              <h4>${esc(mt.theme)}</h4>
              ${cycleTxt ? `<span class="gl-pill is-xs muted">${esc(cycleTxt)}</span>` : ""}
              <span class="gl-pill is-xs ${radarTone(mt.stage_tone)}">${esc(mt.stage_label)}</span>
            </div>
            <div class="gl-mt-card-stats gl-num">
              <span>停 <b>${fmt(mt.limit_up_count ?? 0, 0)}</b></span>
              <span>额 <b>${fmt(mt.core_eff_amt_yi, 0)}亿</b></span>
              ${avgPctVal !== null ? `<span>均 <b class="${tone(avgPctVal)}">${pct(avgPctVal)}</b></span>` : ""}
              <span>核心 <b>${coreRows.length}只</b></span>
            </div>
          </header>
          <div class="gl-mt-stagebar is-compact">
            ${timelineHtml}
            <p class="gl-mt-advice"><strong>${esc(mt.theme)} · ${esc(mt.stage_label)}${cycleTxt ? ` (${cycleTxt})` : ""}：</strong>${esc(mt.action_hint || "")}</p>
          </div>
          <div class="gl-radar-tscroll gl-mt-scroll-open" data-scroll="core:${esc(mt.theme)}"><table class="gl-table gl-mt-table">
            <thead><tr><th>梯队</th><th>核心标的</th><th class="gl-num" title="先发15+高度20+抗跌18+回流15+带动20+容量12">地位分</th><th class="gl-num">现价 / 涨跌 · 额</th><th>${openTrk.action === "CASH" ? "执行信号" : "执行信号 · 手动记账"}</th></tr></thead>
            <tbody>${coreTableRows}</tbody>
          </table></div>
          <div class="gl-mt-strip is-compact">
            <span class="gl-pill is-xs ${radarTone(midAl.tone)}" title="${esc(midAl.detail || "")}">中位警戒 · ${esc(midAl.label || "待定")}</span>
            <div class="gl-mt-chips">${midChipsHtml}</div>
          </div>
          ${hlcStripHtml}
        </article>`;
      }).join("");

      mainstreamBody = `${mtQuickTabsHtml}<div class="gl-mt-board">${boardCardsHtml}</div>`;
    }
    const mainstreamPanel = `<section class="gl-panel gl-radar-card gl-mt-panel">
      <header class="gl-head">
        <div class="gl-radar-title"><h3>主流题材与核心梯队</h3>${mtCountBadge}</div>
        <div class="gl-tools"><button type="button" class="gl-rbtn is-sm" data-action="radar-auto-wl">刷新自动梯队</button></div>
      </header>
      ${mainstreamBody}
    </section>`;

    // 右栏：持仓诊断 + 三大择时指数
    const hItems = list(hold.items);
    const syncInfo = hold.sync_info || {};
    const syncTag = syncInfo.synced && syncInfo.as_of
      ? `<span class="gl-pill is-xs info">扶摇同步 ${esc(syncInfo.as_of)}</span>` : "";
    const holdRows = hItems.length ? hItems.map(h => {
      const conf = state.radarPendingDel.get("hold:" + h.code) > Date.now();
      return `<tr>
        <th scope="row" data-label="持仓"><strong>${esc(h.name)}</strong> <small class="gl-muted">${esc(h.code)}</small></th>
        <td class="gl-num" data-label="仓位">${fmtW(h.weight_pct)}%</td>
        <td class="gl-num" data-label="现价/涨跌">${h.price != null ? fixed(h.price) : "—"} <small class="${tone(h.pct)}">${pct(h.pct)}</small></td>
        <td class="gl-num ${tone(h.pnl_pct)}" data-label="浮盈">${h.pnl_pct != null ? pct(h.pnl_pct) : "—"}</td>
        <td data-label="操作指令"><span class="gl-pill is-xs ${radarTone(h.tone)}" title="${esc(h.reason)}">${esc(h.action_text)}</span></td>
        <td class="gl-num gl-hold-acts" data-label="仅记账">
          <button type="button" class="gl-exec-btn is-trim is-xs" data-action="radar-exec-half" data-value="${esc(h.code)}" data-name="${esc(h.name)}" data-alert="${esc(h.action_text)}" title="记录盘中减半" ${busy ? "disabled" : ""}>减半</button>
          <button type="button" class="gl-exec-btn is-sell is-xs" data-action="radar-exec-sell" data-value="${esc(h.code)}" data-name="${esc(h.name)}" data-alert="${esc(h.action_text)}" title="记录我已全部卖出" ${busy ? "disabled" : ""}>已卖</button>
          <button type="button" class="gl-del${conf ? " confirming" : ""}" data-action="radar-del-hold" data-value="${esc(h.code)}" ${busy ? "disabled" : ""}>${conf ? "?" : "删"}</button>
        </td>
      </tr>`;
    }).join("") : `<tr><td colspan="6" class="gl-empty">当前空仓${hold.manual_today ? " · 今日手记保护已开启" : "（点「同步扶摇持仓」、下方手录或在可开仓时点「+ 记买入」记账）"}</td></tr>`;

    const checksHtml = list(reg.checks).map(c => `<div class="gl-radar-chk" data-tone="${radarTone(c.status)}">
      <span>${esc(c.name)}</span><strong class="gl-num">${esc(c.reading)}</strong>
    </div>`).join("");
    const segsHtml = list(vol.segments).map(s => `<div class="gl-radar-seg">
      <small class="gl-muted">${esc(s.label)}</small>
      <strong class="gl-num ${tone(s.delta_pct)}">${s.delta_pct != null ? pct(s.delta_pct) : "未到"}</strong>
      <small class="gl-muted gl-num">${s.today_yi != null ? `${fmt(s.today_yi, 0)}亿/昨${fmt(s.yest_yi || 0, 0)}亿` : esc(s.range || "")}</small>
    </div>`).join("");
    const macdList = records(snap.macd_signals);
    const macdWarnCnt = macdList.filter(m => m.state === "top_div").length;
    const threeIndicesPanel = renderThreeIndicesCard(sortedIndices, vol, macdWarnCnt);
    const macdHtml = macdList.map(m => `<div class="gl-radar-macd"><span>${esc(m.name)} <small class="gl-muted">${esc(m.period)}</small></span><span class="gl-pill is-xs ${radarTone(m.tone)}">${esc(m.label)}</span></div>`).join("");
    const ovsHtml = list(ovs.stocks).map(s => `<div class="gl-radar-chip"><span>${esc(s.name)}</span><strong class="gl-num ${tone(s.pct)}">${pct(s.pct)}</strong></div>`).join("");
    const domHtml = list(snap.domestic_weights).map(s => `<div class="gl-radar-chip"><span>${esc(s.name)}</span><strong class="gl-num ${tone(s.pct)}">${pct(s.pct)}</strong></div>`).join("");

    // 4. 底部默认折叠工具抽屉
    const bt = snap.backtest || {};
    const btModels = list(bt.models);
    const btLead = btModels[0];
    const btHtml = btModels.length ? `<details class="gl-panel gl-radar-card gl-radar-details" data-fold="backtest">
      <summary class="gl-radar-summary">
        <strong>近一年回测与华为节奏验证</strong>
        <span class="gl-muted gl-num">${btLead ? `收益 ${pct(btLead.ret_1y)} · 回撤 ${fmt(btLead.dd_1y, 1)}% · 华为 ${pct(btLead.hw_ret)}` : ""} · ${bt.prefix_verified ? "前缀因果校验通过" : "回测校验"}</span>
      </summary>
      <div class="gl-radar-tscroll"><table class="gl-table">
        <thead><tr><th>方案（纯三家语料）</th><th class="gl-num">近一年收益</th><th class="gl-num">最大回撤</th><th class="gl-num">Calmar</th><th class="gl-num">胜率</th><th class="gl-num">盈亏比</th><th class="gl-num">样本内/外</th><th class="gl-num">华为周期</th></tr></thead>
        <tbody>${btModels.map(m => `<tr>
          <th scope="row"><strong>${esc(m.name)}</strong></th>
          <td class="gl-num ${tone(m.ret_1y)}"><strong>${pct(m.ret_1y)}</strong></td>
          <td class="gl-num">${fmt(m.dd_1y, 2)}%</td>
          <td class="gl-num"><strong>${fmt(m.calmar, 2)}</strong></td>
          <td class="gl-num">${fmt(m.win_rate, 1)}%</td>
          <td class="gl-num">${fmt(m.payoff, 2)}</td>
          <td class="gl-num">${pct(m.is_ret)} / ${pct(m.oos_ret)}</td>
          <td class="gl-num ${tone(m.hw_ret)}"><strong>${pct(m.hw_ret)}</strong> <small class="gl-muted">(DD ${fmt(m.hw_dd, 1)}%)</small></td>
        </tr>`).join("")}</tbody>
      </table></div>
      ${bt.hw_fit_summary ? `<p class="gl-radar-sub gl-radar-pt12">${esc(bt.hw_fit_summary)}</p>` : ""}
    </details>` : "";

    const allRadar = list(snap.radar_stocks);
    const groupMap = new Map();
    for (const r of allRadar) {
      const t = scalar(r.theme) || "未分类";
      if (!groupMap.has(t)) groupMap.set(t, []);
      groupMap.get(t).push(r);
    }
    const groups = Array.from(groupMap.entries()).map(([theme, rows]) => {
      const validPcts = rows.map(x => number(x.pct)).filter(x => x !== null);
      const avgPct = validPcts.length ? validPcts.reduce((a, b) => a + b, 0) / validPcts.length : null;
      return {theme, rows, avgPct};
    });
    const themeNames = ["全部", ...groups.map(g => g.theme)];
    const activeTheme = themeNames.includes(state.radarTheme) ? state.radarTheme : "全部";
    const visibleGroups = activeTheme === "全部" ? groups : groups.filter(g => g.theme === activeTheme);
    const renderRadarRow = r => {
      const conf = state.radarPendingDel.get("radar:" + r.code) > Date.now();
      const held = holdMap.get(scalar(r.code));
      const isBuying = buyDraft && buyDraft.source === "watch" && buyDraft.code === scalar(r.code);
      return `<tr>
        <th scope="row"><strong>${esc(r.name)}</strong> <small class="gl-muted">${esc(r.code)} ${esc(r.role || "")}</small></th>
        <td class="gl-num">${r.price != null ? fixed(r.price) : "—"} <strong class="${tone(r.pct)}">${pct(r.pct)}</strong></td>
        <td><span class="gl-pill is-xs ${radarTone(r.tone)}" title="${esc(r.reason)}">${esc(r.signal_label)}</span>${held ? ` <span class="gl-pill is-xs info">已持 ${fmtW(held.weight_pct)}%</span>` : ""}${isBuying ? renderInlineBuyForm(buyDraft, availPct, busy) : ""}</td>
        <td class="gl-num gl-hold-acts">
          ${isBuying ? "" : `<button type="button" class="gl-exec-btn is-ledger is-xs" data-action="radar-buy-wl" data-value="${esc(r.code)}" data-name="${esc(r.name)}" data-price="${r.price != null ? esc(r.price) : ""}" data-alert="${esc(r.signal_label || "观察池买点")}" title="仅手动记账（不代表当前持有或买入信号）" ${busy ? "disabled" : ""}>${held ? "+ 记加仓" : "+ 记买入"}</button>`}
          <button type="button" class="gl-del${conf ? " confirming" : ""}" data-action="radar-del-radar" data-value="${esc(r.code)}">${conf ? "确认?" : "移"}</button>
        </td>
      </tr>`;
    };
    const groupedHtml = visibleGroups.map(g => `<div class="gl-radar-secgroup">
      <div class="gl-radar-sechead"><div class="gl-radar-sechead-left"><strong>${esc(g.theme)}</strong><span class="gl-muted">${g.rows.length} 只</span><strong class="gl-num ${tone(g.avgPct)}">${g.avgPct != null ? `均 ${pct(g.avgPct)}` : "均 —"}</strong></div></div>
      <div class="gl-radar-tscroll"><table class="gl-table is-compact"><thead><tr><th>标的/角色</th><th class="gl-num">现价/涨跌</th><th>信号</th><th>操作</th></tr></thead><tbody>${g.rows.map(renderRadarRow).join("")}</tbody></table></div>
    </div>`).join("");

    const holdOverallTone = ovSt.status === "danger" ? "danger" : ovSt.status === "warn" ? "warn" : ovSt.status === "unknown" ? "muted" : "info";
    const holdHeadTools = hold.manual_today
      ? `<span class="gl-pill is-xs ${holdOverallTone}">${esc(ovSt.label || "空仓")}</span><span class="gl-pill is-xs info" title="盘中手记已暂停昨日持仓回覆盖；盘后扶摇录入今日收盘后自动同步，或点右侧立即同步">今日手记保护</span><button type="button" class="gl-rbtn is-sm" data-action="radar-sync-fuyao">同步扶摇持仓</button>`
      : `${syncTag}<span class="gl-pill is-xs ${holdOverallTone}">${esc(ovSt.label || "空仓")}</span><button type="button" class="gl-rbtn is-sm" data-action="radar-sync-fuyao">同步扶摇持仓</button>`;

    return `<div class="gl-radar-deck">
      ${head}${notice}${authBar}${staleBar}
      <div id="gl-radar-tabpanel" role="tabpanel" aria-labelledby="gl-radar-tab-main" class="gl-radar-tabpanel">${sellBar}${commander}${volumeFlowPanel}
      <div class="gl-radar-main-grid">
        ${mainstreamPanel}
        <div class="gl-radar-side-stack" data-scroll="side-stack">
          <section class="gl-panel gl-radar-card">
            <header class="gl-head"><h3>持仓诊断（S1–S5）</h3><div class="gl-tools">${holdHeadTools}</div></header>
            <div class="gl-radar-tscroll gl-hold-scroll" data-scroll="positions"><table class="gl-table gl-hold-table is-compact"><thead><tr><th>持仓</th><th class="gl-num">仓位</th><th class="gl-num">现价/涨跌</th><th class="gl-num">浮盈</th><th>操作指令</th><th>仅记账</th></tr></thead><tbody>${holdRows}</tbody></table></div>
            <details class="gl-radar-inline-fold" data-fold="holding-form">
              <summary>+ 手动录入 / 修改持仓成本</summary>
              <form class="gl-radar-form" data-radar-form="holding">
                <input name="code" placeholder="6位代码 如 600410" autocomplete="off" required>
                <input name="weight_pct" type="number" min="0.1" max="100" step="0.5" placeholder="仓位%" required>
                <input name="cost_price" type="number" min="0" step="0.01" placeholder="成本价(选填)">
                <button type="submit" class="gl-rbtn is-accent">保存</button>
              </form>
            </details>
          </section>
          ${threeIndicesPanel}
          ${renderDailyLimitCard(snap.daily_limit_history)}
        </div>
      </div>
      <div class="gl-radar-drawers">
        <details class="gl-panel gl-radar-card gl-radar-details" data-fold="timing">
          <summary class="gl-radar-summary"><strong>择时明细（分时段量能 · MACD · 权重/海外）</strong><span class="gl-muted">展开</span></summary>
          <div class="gl-radar-chks">${checksHtml}</div>
          <div class="gl-radar-segs gl-radar-pt12">${segsHtml || empty("分时段量能待更新")}</div>
          <div class="gl-radar-macds">${macdHtml}</div>
          <div class="gl-radar-subhead gl-radar-pt12"><span class="gl-pill is-xs ${radarTone(domSt.tone)}">国产大中军</span><span class="gl-pill is-xs ${radarTone(ovs.risk)}">${esc(ovs.label || "海外链")} ${ovs.avg_pct != null ? pct(ovs.avg_pct) : ""}</span></div>
          <div class="gl-radar-chips">${domHtml}${ovsHtml}</div>
        </details>
        ${btHtml}
        <details class="gl-panel gl-radar-card gl-radar-details" data-fold="watchlist">
          <summary class="gl-radar-summary"><strong>自定义观察池（${allRadar.length} 只）</strong><span class="gl-muted">展开</span></summary>
          <div class="gl-filters gl-radar-filters-pad"><div class="gl-seg">${themeNames.map(t => {
            const g = groups.find(x => x.theme === t);
            const lbl = t === "全部" ? `全部 (${allRadar.length})` : `${t} (${g.rows.length})`;
            return `<button type="button" data-action="radar-theme" data-value="${esc(t)}" aria-pressed="${t === activeTheme}">${esc(lbl)}</button>`;
          }).join("")}</div></div>
          ${groupedHtml || empty("观察池暂无标的")}
          <form class="gl-radar-form" data-radar-form="watchlist">
            <input name="code" placeholder="新增自选 6位代码" autocomplete="off" required>
            <input name="name" placeholder="名称(选填)" autocomplete="off">
            <input name="theme" placeholder="所属板块/题材" autocomplete="off">
            <button type="submit" class="gl-rbtn">加入自选</button>
          </form>
        </details>
      </div>
      </div>
    </div>`;
  }

  function renderMainriseLifecyclePanel(ml) {
    if (!isRecord(ml)) return "";
    const act = scalar(ml.action) || "WAIT";
    const isFinal = Boolean(ml.is_final);
    const sessionBadge = isFinal
      ? `<span class="gl-pill is-xs info">收盘确认</span>`
      : `<span class="gl-pill is-xs muted" title="盘中只读预览不改变持久化状态，收盘后单一推进">盘中只读预览</span>`;
    const actTone = act === "ENTER" || act === "HOLD"
      ? "ok"
      : act === "CLEAR" ? "danger" : (act === "TRIM" || act === "GUARD") ? "warn" : "muted";
    const mk = isRecord(ml.market) ? ml.market : {};
    const mktCnt = mk.count != null ? `${mk.count}/3` : "—";
    const gaps = list(mk.gaps);
    const hotGapTxt = gaps[0] != null ? pct(gaps[0]) : "—";

    if (act === "WAIT" || !ml.sector) {
      const thsMid = isRecord(ml.ths_hot_mid_barometer) ? ml.ths_hot_mid_barometer : {};
      const thsMidBadge = thsMid.available
        ? `<span class="gl-pill is-xs ${thsMid.status === "扩散" ? "danger" : thsMid.status === "走弱" ? "warn" : "ok"}">热股5-10中位 ${esc(thsMid.status)} ${thsMid.mean_ret != null ? pct(thsMid.mean_ret) : ""}</span>`
        : "";
      return `<section class="gl-panel gl-radar-card gl-ml-panel" data-ml-action="WAIT">
        <header class="gl-head">
          <div class="gl-radar-title">
            <h3>主升共振板块与生命周期</h3>
            <span class="gl-pill is-xs muted">${esc(ml.phase || "空仓观望")}</span>
            <span class="gl-pill is-xs info">主体：进攻增强档（高潮期附稳健减仓备注）</span>
            ${sessionBadge}
          </div>
          <div class="gl-tools">
            <span class="gl-muted gl-num">三指MA10 ${esc(mktCnt)}</span>
            <span class="gl-muted gl-num">热股偏离 ${esc(hotGapTxt)}</span>
            ${thsMidBadge}
          </div>
        </header>
        <p class="gl-ml-wait-note">${esc(ml.note || "未触发主升开启条件，当前空仓观望。主升开启后将自动展开共振板块、0–100分生命周期评分、1–5只核心股理由/建议与分阶段补涨。")}</p>
      </section>`;
    }

    const sc = number(ml.score);
    const sub = isRecord(ml.sub_scores) ? ml.sub_scores : {};
    const mid = isRecord(ml.mid_tier) ? ml.mid_tier : {};
    const thsMid = isRecord(ml.ths_hot_mid_barometer) ? ml.ths_hot_mid_barometer : {};
    const prudent = isRecord(ml.prudent_overlay) ? ml.prudent_overlay : {};
    const secWatch = list(ml.secondary_sectors);
    const cores = list(ml.core_stocks);
    const catchups = list(ml.catchup_stocks);
    const basis = list(ml.exit_basis);
    const exited = list(ml.exited_cores);

    const midTone = mid.status === "扩散" ? "danger" : mid.status === "走弱" ? "warn" : mid.status === "健康" ? "ok" : "muted";
    const subDims = [
      {label: "趋势超额", val: number(sub.trend), max: 25},
      {label: "资金量能", val: number(sub.flow), max: 15},
      {label: "广度子线", val: number(sub.breadth), max: 20},
      {label: "中位健康", val: number(sub.middle), max: 20},
      {label: "三指MA10", val: number(sub.market), max: 20},
    ];
    const dimsHtml = subDims.map(d => {
      const ratio = d.val != null ? Math.max(0, Math.min(100, (d.val / d.max) * 100)) : 0;
      return `<div class="gl-ml-dim">
        <div class="gl-ml-dim-head"><span>${esc(d.label)}</span><strong class="gl-num">${d.val != null ? fmt(d.val, 1) : "—"}/${d.max}</strong></div>
        <div class="gl-ml-bar" aria-hidden="true"><span style="width:${ratio.toFixed(1)}%"></span></div>
      </div>`;
    }).join("");

    const tierText = scalar(ml.tier_display) || scalar(ml.tier) || "主升";
    const totalW = number(ml.total_target_weight);
    const capW = number(ml.tier_cap);
    const halfCapPctTxt = capW != null ? `${fmt(capW * 100, 0)}%` : "50%";
    const halfCapBadge = ml.all_a_half_cap_active
      ? `<span class="gl-pill is-xs warn" title="全A未站上MA10：总目标仓位强制收紧至半仓上限(≤${esc(halfCapPctTxt)})">全A半仓限顶 ≤${esc(halfCapPctTxt)}</span>`
      : "";
    const paperSum = isRecord(ml.paper_ledger_summary) ? ml.paper_ledger_summary : null;
    const paperLotsCnt = paperSum ? number(paperSum.active_lots_count) : null;
    const paperBadge = paperSum && paperSum.s2_s5_enabled
      ? `<span class="gl-pill is-xs muted" title="隔离公开模拟账本已联动（绝不触碰私有持仓），S1–S5 卖点与开盘涨停防幽灵全生效">S1–S5账本联动${paperLotsCnt ? ` (${esc(fmt(paperLotsCnt, 0))})` : ""}</span>`
      : "";
    const prunedList = list(ml.pruned_unfilled).map(scalar).filter(Boolean);
    const blockedSellList = paperSum ? list(paperSum.blocked_sells).map(scalar).filter(Boolean) : [];
    const prunedParts = [];
    if (prunedList.length) prunedParts.push(`开盘涨停/缺价拒买剔除幽灵目标：${prunedList.join("、")}`);
    if (blockedSellList.length) prunedParts.push(`开盘跌停/缺价卖单顺延：${blockedSellList.join("、")}`);
    const prunedHtml = prunedParts.length
      ? `<div class="gl-ml-remark" role="note">${esc(prunedParts.join("；"))}</div>`
      : "";
    const prudentNoteHtml = prudent.active && prudent.note
      ? `<div class="gl-ml-remark" role="note">${esc(prudent.note)}</div>`
      : "";

    const secWatchHtml = secWatch.length
      ? `<div class="gl-ml-secwatch"><span class="gl-muted">同步共振观察（只读不配仓）：</span>${secWatch.map(sw =>
          `<span class="gl-pill is-xs info" title="${esc(sw.note || "")}">${esc(sw.sector)} ${sw.score != null ? `${fmt(sw.score, 1)}分` : ""}${list(sw.top_cores).length ? ` (${esc(list(sw.top_cores).join("、"))})` : ""}</span>`
        ).join(" ")}</div>`
      : "";

    const basisHtml = (basis.length || exited.length)
      ? `<div class="gl-ml-basis" data-tone="${act === "CLEAR" ? "danger" : "warn"}">
          <strong>${act === "CLEAR" ? "清仓依据" : act === "TRIM" ? "减仓预警依据" : "守核提醒"}：</strong>
          <span>${esc(basis.join("；"))}</span>
        </div>`
      : "";

    const thsMidTxt = thsMid.available
      ? `热股5–10名 ${esc(thsMid.status)}（均${thsMid.mean_ret != null ? pct(thsMid.mean_ret) : "—"}，大跌${fmt(thsMid.bad_count ?? 0, 0)}只）`
      : "热股5–10名待采集";

    const coreRowsHtml = cores.length
      ? cores.map(c => {
          const wTxt = c.weight_pct != null ? `${fmt(c.weight_pct, 1)}%` : "0.0%";
          const pWTxt = c.prudent_weight_pct != null ? `（稳健 ${fmt(c.prudent_weight_pct, 1)}%）` : "";
          return `<tr>
            <th scope="row" data-label="核心标的"><strong>${esc(c.name)}</strong> <small class="gl-muted">${esc(c.code)}</small>${c.boards >= 2 ? ` <span class="gl-pill is-xs info">${esc(c.boards)}板</span>` : ""}</th>
            <td class="gl-num" data-label="价值分"><strong>${c.quality != null ? fmt(c.quality, 1) : "—"}</strong></td>
            <td class="gl-num" data-label="参考仓位"><strong>${esc(wTxt)}</strong>${pWTxt ? `<small class="gl-ml-pweight">${esc(pWTxt)}</small>` : ""}</td>
            <td class="gl-num ${tone(c.ret_pct)}" data-label="当日/5日"><strong>${pct(c.ret_pct)}</strong> <small class="gl-muted">5日${pct(c.r5_pct)}</small></td>
            <td class="gl-ml-txt" data-label="选择理由">${esc(c.reason || "—")}</td>
            <td class="gl-ml-txt" data-label="操作建议">${esc(c.advice || "—")}</td>
          </tr>`;
        }).join("")
      : `<tr><td colspan="6" class="gl-empty">当前无符合买入审美（价值分 >= 68 且放量确认）的核心标的，宁缺毋滥。</td></tr>`;

    const catchupBlock = catchups.length
      ? `<div class="gl-ml-subsec">
          <div class="gl-ml-subhead"><h4>分阶段补涨（当前第 ${esc(ml.stage || 2)} 阶段）</h4><span class="gl-muted">仅使用档位预留余量，绝不卖龙头买补涨</span></div>
          <div class="gl-radar-tscroll"><table class="gl-table gl-ml-table is-compact">
            <thead><tr><th>阶段/标的</th><th class="gl-num">参考仓位</th><th class="gl-num">当日/5日</th><th>入选理由</th><th>操作建议</th></tr></thead>
            <tbody>${catchups.map(cu => `<tr>
              <th scope="row" data-label="阶段/标的"><span class="gl-pill is-xs info">第${esc(cu.stage)}阶段</span> <strong>${esc(cu.name)}</strong> <small class="gl-muted">${esc(cu.code)}</small></th>
              <td class="gl-num" data-label="参考仓位"><strong>${cu.weight_pct != null ? `${fmt(cu.weight_pct, 1)}%` : "—"}</strong></td>
              <td class="gl-num ${tone(cu.ret_pct)}" data-label="当日/5日"><strong>${pct(cu.ret_pct)}</strong> <small class="gl-muted">5日${pct(cu.r5_pct)}</small></td>
              <td class="gl-ml-txt" data-label="入选理由">${esc(cu.reason || "—")}</td>
              <td class="gl-ml-txt" data-label="操作建议">${esc(cu.advice || "—")}</td>
            </tr>`).join("")}</tbody>
          </table></div>
        </div>`
      : `<div class="gl-ml-cu-empty">${act === "GUARD" || act === "TRIM" || act === "CLEAR" ? "分阶段补涨：当前处于守核/退潮预警阶段，强封锁新补涨并清退既有补涨。" : "分阶段补涨：暂无满足健康门槛（板块分>=72、中位健康且核心拉开高度）的后续阶段补涨。"}</div>`;

    return `<section class="gl-panel gl-br-panel gl-ml-panel" data-ml-action="${esc(act)}">
      <header class="gl-br-head">
        <div class="gl-br-title">
          <h3>主升共振板块与生命周期 · ${esc(ml.sector)}</h3>
          <span class="gl-pill is-xs ${actTone}">${esc(ml.phase || act)}</span>
          <span class="gl-pill is-xs ${prudent.active ? "warn" : "info"}">${esc(tierText)}</span>
          ${halfCapBadge}
          ${paperBadge}
          ${sessionBadge}
        </div>
        <div class="gl-tools">
          <span class="gl-ml-score" title="0–100 板块全生命周期分（>=70启动 / <55预警减仓 / <38清仓）"><small class="gl-muted">板块分</small> <strong class="gl-num">${sc != null ? fmt(sc, 1) : "—"}</strong><small class="gl-muted">/100</small></span>
          <span class="gl-pill is-xs ${midTone}">中位风向标 ${esc(mid.status || "—")}${mid.mean_ret != null ? ` ${pct(mid.mean_ret)}` : ""}</span>
          <span class="gl-muted gl-num">目标总仓 ${totalW != null ? `${fmt(totalW * 100, 1)}%` : "0%"}${capW != null ? ` / 上限${fmt(capW * 100, 0)}%` : ""}</span>
        </div>
      </header>
      ${prudentNoteHtml}
      ${prunedHtml}
      ${secWatchHtml}
      ${basisHtml}
      <div class="gl-ml-dims">${dimsHtml}</div>
      <div class="gl-ml-midmeta">
        <span>板块中位池（冻结∪昨活跃）：大跌 ${fmt(mid.bad_count ?? 0, 0)}/${fmt(mid.sample ?? 0, 0)} 只，跌停 ${fmt(mid.limit_downs ?? 0, 0)} 只</span>
        <span>${thsMidTxt}</span>
        <span>三指MA10：${esc(mktCnt)}（热股偏离 ${esc(hotGapTxt)}）</span>
      </div>
      <div class="gl-ml-subsec">
        <div class="gl-ml-subhead"><h4>最具价值核心股（${cores.length}/5 只，宁缺毋滥）</h4><span class="gl-muted">主体：进攻增强档（高潮期括号附平衡稳健档减仓备注）</span></div>
        <div class="gl-radar-tscroll"><table class="gl-table gl-ml-table is-compact">
          <thead><tr><th>核心标的</th><th class="gl-num">价值分</th><th class="gl-num">参考仓位</th><th class="gl-num">当日/5日</th><th>选择理由</th><th>操作建议</th></tr></thead>
          <tbody>${coreRowsHtml}</tbody>
        </table></div>
      </div>
      ${catchupBlock}
    </section>`;
  }

  function renderBreakoutProbChart(history, curProb, toneKey, thresholds) {
    const pts = records(history).filter(p => number(p.prob) !== null);
    if (!pts.length) {
      return `<div class="gl-br-chart-wrap">
        <div class="gl-br-chart-head"><span>盘中变盘强度曲线</span><span>开盘连续竞价后自动逐分钟描点</span></div>
        <p class="gl-empty">暂无当日盘中连续采样点，当前展示最新静态评分。</p>
      </div>`;
    }
    const W = 520, H = 124, padL = 32, padR = 14, padT = 12, padB = 22;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const yOf = p => padT + plotH * (1 - Math.max(0, Math.min(100, p)) / 100);
    const xOf = (idx, total) => (total <= 1 ? padL + plotW * 0.5 : padL + (plotW * idx) / (total - 1));
    const readyTh = number(thresholds?.jump_min_prob) ?? 60;
    const highTh = number(thresholds?.high_prob) ?? 75;
    const yReady = yOf(readyTh), yHigh = yOf(highTh);
    const coords = pts.map((p, i) => ({x: xOf(i, pts.length), y: yOf(Number(p.prob)), t: scalar(p.t), prob: Number(p.prob)}));
    const poly = coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const first = coords[0], last = coords[coords.length - 1];
    const areaPath = coords.length >= 2
      ? `M ${first.x.toFixed(1)},${(padT + plotH).toFixed(1)} L ${coords.map(c => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ")} L ${last.x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : "";
    const lineTone = toneKey === "ok" ? "is-ok" : toneKey === "warn" ? "is-warn" : "";
    const midIdx = Math.floor((coords.length - 1) / 2);
    const tickIdxs = coords.length === 1 ? [0] : coords.length === 2 ? [0, 1] : [0, midIdx, coords.length - 1];
    return `<div class="gl-br-chart-wrap">
      <div class="gl-br-chart-head">
        <span>盘中变盘强度曲线（采样 ${pts.length} 点）</span>
        <span class="gl-num">临界线 ${readyTh}分 · 高警报线 ${highTh}分</span>
      </div>
      <svg class="gl-br-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="盘中变盘强度曲线，最新 ${esc(curProb ?? "--")}分">
        <line class="gl-br-chart-grid" x1="${padL}" y1="${yOf(0).toFixed(1)}" x2="${W - padR}" y2="${yOf(0).toFixed(1)}"/>
        <line class="gl-br-chart-grid" x1="${padL}" y1="${yOf(50).toFixed(1)}" x2="${W - padR}" y2="${yOf(50).toFixed(1)}"/>
        <line class="gl-br-chart-grid" x1="${padL}" y1="${yOf(100).toFixed(1)}" x2="${W - padR}" y2="${yOf(100).toFixed(1)}"/>
        <line class="gl-br-chart-ref-ready" x1="${padL}" y1="${yReady.toFixed(1)}" x2="${W - padR}" y2="${yReady.toFixed(1)}"/>
        <line class="gl-br-chart-ref-surge" x1="${padL}" y1="${yHigh.toFixed(1)}" x2="${W - padR}" y2="${yHigh.toFixed(1)}"/>
        <text class="gl-br-chart-txt" x="2" y="${(yOf(100) + 4).toFixed(1)}">100</text>
        <text class="gl-br-chart-txt" x="6" y="${(yHigh + 4).toFixed(1)}">${highTh}</text>
        <text class="gl-br-chart-txt" x="6" y="${(yReady + 4).toFixed(1)}">${readyTh}</text>
        <text class="gl-br-chart-txt" x="14" y="${(yOf(0) + 4).toFixed(1)}">0</text>
        ${areaPath ? `<path class="gl-br-chart-area ${lineTone}" d="${areaPath}"/>` : ""}
        ${coords.length >= 2 ? `<polyline class="gl-br-chart-line ${lineTone}" points="${poly}"/>` : ""}
        <circle class="gl-br-chart-dot ${lineTone}" cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="4.5"/>
        ${tickIdxs.map(ti => {
          const c = coords[ti];
          const anchor = ti === 0 ? "start" : ti === coords.length - 1 ? "end" : "middle";
          return `<text class="gl-br-chart-txt" x="${c.x.toFixed(1)}" y="${H - 4}" text-anchor="${anchor}">${esc(c.t)}</text>`;
        }).join("")}
      </svg>
    </div>`;
  }

  function renderBreakoutSubView(snap, state) {
    const br = isRecord(snap?.breakout_radar) ? snap.breakout_radar : null;
    if (!br) {
      return `<section class="gl-panel gl-br-panel">${empty("服务端尚未返回 breakout_radar 数据，请刷新重试。")}</section>`;
    }
    const pct1 = v => {
      const n = number(v);
      return n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
    };
    const reg = isRecord(snap.regime) ? snap.regime : {};
    const vol = isRecord(snap.volume) ? snap.volume : {};
    const emo = isRecord(snap.emotion) ? snap.emotion : {};
    const broad = records(snap.broad_indices);
    const dims = records(br.dimensions);
    const shortObj = isRecord(br.short_leader) ? br.short_leader : {};
    const primaryShort = isRecord(shortObj.primary) ? shortObj.primary : null;
    const residualShort = isRecord(shortObj.residual) ? shortObj.residual : null;
    const sectors = records(br.potential_sectors);
    const defenses = records(br.defense_sectors);
    const allStocks = records(br.candidate_stocks);
    const guards = list(br.guard_notes).map(scalar).filter(Boolean);
    const recentAlerts = records(br.recent_alerts);
    const th = isRecord(br.thresholds) ? br.thresholds : {};
    const fstats = isRecord(br.filter_stats) ? br.filter_stats : {};

    const activeFilter = state.radarBreakoutSector && sectors.some(s => s.theme === state.radarBreakoutSector)
      ? state.radarBreakoutSector : "";
    const shownStocks = activeFilter ? allStocks.filter(s => s.theme === activeFilter) : allStocks;

    const probVal = number(br.probability);
    const probText = probVal !== null ? `${Math.round(probVal)}分` : "—";
    const dToday = number(br.prob_delta_today);
    const d15 = number(br.prob_delta_15m);
    const deltaTodayBadge = dToday !== null
      ? `<span class="gl-pill is-xs ${dToday >= 10 ? "ok" : dToday <= -10 ? "danger" : "muted"} gl-num">日内 ${dToday >= 0 ? "+" : ""}${Math.round(dToday)}分</span>` : "";
    const delta15Badge = d15 !== null && d15 !== 0
      ? `<span class="gl-pill is-xs ${d15 >= (number(th.jump_delta) ?? 15) ? "ok" : d15 > 0 ? "warn" : "muted"} gl-num">15m ${d15 >= 0 ? "+" : ""}${Math.round(d15)}分</span>` : "";
    const rawVal = number(br.raw_probability);
    const effVal = number(br.eff_probability ?? br.eff_probability_float);
    const hardCeil = number(br.hard_safety_ceiling);
    let rawGapNote = "";
    if (rawVal !== null && effVal !== null && Math.abs(rawVal - effVal) >= 0.45) {
      const smoothTail = probVal !== null && Math.abs(effVal - probVal) >= 0.55 ? ` → 平滑 ${Math.round(probVal)}分` : "";
      rawGapNote = `<span class="gl-pill is-xs warn gl-num">五维 ${fmt(rawVal, 1)}分 → 护栏 ${fmt(effVal, 1)}分${smoothTail}</span>`;
    } else if (effVal !== null && probVal !== null && Math.abs(effVal - probVal) >= 0.95) {
      rawGapNote = `<span class="gl-pill is-xs muted gl-num">实时 ${fmt(effVal, 1)}分 → 平滑 ${Math.round(probVal)}分</span>`;
    } else if (rawVal !== null && effVal !== null && probVal !== null) {
      rawGapNote = `<span class="gl-pill is-xs muted gl-num">五维 ${fmt(rawVal, 1)}分 · 护栏 ${fmt(effVal, 1)}分 · 显示 ${Math.round(probVal)}分</span>`;
    }
    const ceilBadge = hardCeil !== null && hardCeil < 99.5
      ? `<span class="gl-pill is-xs danger gl-num">硬上限 ${fmt(hardCeil, 1)}分</span>` : "";
    const confState = String(br.confirmation_state || "");
    const confBadge = confState === "ALL_MA10_CONFIRMED"
      ? `<span class="gl-pill is-xs ok">三线确认</span>`
      : confState === "LEADING_ALERT"
        ? `<span class="gl-pill is-xs warn">提前预警</span>` : "";
    const breadthSrc = String(br.breadth_source || "");
    const breadthQual = String(br.breadth_quality || "");
    const breadthBadge = breadthSrc === "missing"
      ? `<span class="gl-pill is-xs warn">广度降级</span>`
      : breadthSrc === "estimated"
        ? `<span class="gl-pill is-xs muted">广度估算</span>`
        : breadthQual === "partial"
          ? `<span class="gl-pill is-xs muted">广度缺前值</span>` : "";
    const fakeDegBadge = br.fake_cap_degraded
      ? `<span class="gl-pill is-xs muted">假共振护栏降级</span>` : "";
    const diffBadge = br.sector_diffusion_used
      ? `<span class="gl-pill is-xs info">广度扩散</span>` : "";
    const prodModelTag = String(br.production_model || br.schema_version || "v4.1-fused");
    const revWatchVal = number(br.reversal_watch);
    const revWatchBadge = revWatchVal !== null && revWatchVal >= 50
      ? `<span class="gl-pill is-xs ${revWatchVal >= 80 ? "ok" : "warn"} gl-num">${revWatchVal >= 80 ? "强修复观察" : "恐慌修复观察"} ${Math.round(revWatchVal)}/100</span>` : "";

    const mktUp = number(emo.up_count);
    const mktDown = number(emo.down_count);
    const hasMktBreadth = mktUp !== null && mktDown !== null && mktUp >= 0 && mktDown >= 0 && (mktUp + mktDown) > 0;
    const mktUpInt = hasMktBreadth ? Math.round(mktUp) : 0;
    const mktDownInt = hasMktBreadth ? Math.round(mktDown) : 0;
    const mktBreadthHtml = hasMktBreadth
      ? `<span class="gl-br-mkt-breadth gl-num" title="全市场上涨 ${mktUpInt} 家 / 下跌 ${mktDownInt} 家" aria-label="全市场上涨 ${mktUpInt} 家，下跌 ${mktDownInt} 家"><span class="gl-up">${mktUpInt}</span><span class="gl-br-mkt-sep" aria-hidden="true">/</span><span class="gl-down">${mktDownInt}</span></span>`
      : "";
    const limUpRaw = number(shortObj.market_limit_up ?? emo.limit_up);
    const limDownRaw = number(shortObj.market_limit_down ?? emo.limit_down);
    const limUpInt = limUpRaw !== null && limUpRaw >= 0 ? Math.round(limUpRaw) : null;
    const limDownInt = limDownRaw !== null && limDownRaw >= 0 ? Math.round(limDownRaw) : null;
    const hasLimBreadth = limUpInt !== null || limDownInt !== null;
    // 严格仅由情绪实时口径本身决定是否标注去ST，严禁借用 daily_limit_history.scope
    const isLimNonSt = scalar(emo.scope) === "non_st";
    const limScopePrefix = isLimNonSt ? "非ST" : "";
    const limScopeSuffix = isLimNonSt ? "（已去除ST）" : "";
    const limUpTxt = limUpInt !== null ? String(limUpInt) : "—";
    const limDownTxt = limDownInt !== null ? String(limDownInt) : "—";
    const limAria = `${limScopePrefix}涨停 ${limUpInt !== null ? `${limUpInt} 家` : "暂无"}，跌停 ${limDownInt !== null ? `${limDownInt} 家` : "暂无"}`;
    const limTitle = `${limScopePrefix}涨停 ${limUpInt !== null ? `${limUpInt} 家` : "暂无"} / 跌停 ${limDownInt !== null ? `${limDownInt} 家` : "暂无"}${limScopeSuffix}`;
    const limBreadthHtml = hasLimBreadth
      ? `<span class="gl-br-limit-breadth gl-num" role="group" title="${esc(limTitle)}" aria-label="${esc(limAria)}"><span class="gl-br-mkt-tag">涨跌停</span><span class="gl-up">${esc(limUpTxt)}</span><span class="gl-br-mkt-sep" aria-hidden="true">/</span><span class="gl-down">${esc(limDownTxt)}</span></span>`
      : "";

    const probPanel = `<section class="gl-panel gl-br-panel gl-br-prob-panel" data-tone="${radarTone(br.tone)}">
      <header class="gl-br-head">
        <div class="gl-br-title"><h3>变盘共振强度</h3><span class="gl-pill is-xs ${radarTone(br.tone)}">${esc(br.level || "WAIT")}</span>${confBadge}${revWatchBadge}${breadthBadge}${fakeDegBadge}${diffBadge}</div>
        <span class="gl-muted gl-num">${esc(snap.data_as_of || "--")} · ${esc(shortTime(snap.server_time))}</span>
      </header>
      <div class="gl-br-prob-top">
        <div class="gl-br-prob-reading">
          <strong class="gl-br-prob-score gl-num" data-tone="${radarTone(br.tone)}">${esc(probText)}</strong>
          <div class="gl-br-prob-meta">
            <div class="gl-br-prob-level-row">
              <span class="gl-br-prob-level">${esc(br.level_label || "待同步")}</span>
              ${mktBreadthHtml}
              ${limBreadthHtml}
            </div>
            <div class="gl-br-prob-deltas">${deltaTodayBadge}${delta15Badge}${rawGapNote}${ceilBadge}</div>
          </div>
        </div>
        <span class="gl-pill is-xs ${radarTone(reg.signal_tone)}">开仓轨 ${esc((reg.open_track && reg.open_track.action) || reg.action_code || "WAIT")}</span>
      </div>
      <p class="gl-br-headline">${esc(br.headline || "")}</p>
      ${guards.length ? `<div class="gl-br-guards" role="note">${guards.map(g => `<div class="gl-br-guard-line"><span class="gl-pill is-xs warn">防假变盘</span><span>${esc(g)}</span></div>`).join("")}</div>` : ""}
      ${renderBreakoutProbChart(br.prob_history, probVal, br.tone, th)}
    </section>`;

    const estYi = number(br.volume_summary?.est_total_yi ?? vol.est_total_yi);
    const estDeltaPct = number(br.volume_summary?.delta_pct ?? vol.delta_pct);
    const dimTitleTxt = dims.length === 5 ? "五维变盘节奏拆解" : dims.length === 4 ? "四维变盘节奏拆解" : "变盘节奏权重拆解";
    const idxDimObj = dims.find(d => d.key === "three_indices");
    const dimMaxList = dims.map(d => number(d.max)).filter(v => v !== null && v > 0);
    const dimWeightPillTxt = idxDimObj && dimMaxList.length === dims.length
      ? `回测锚定 ${dimMaxList.map(v => fmt(v, 1)).join("/")} · 三指数最高 ${fmt(idxDimObj.max, 1)} 分`
      : (dimMaxList.length ? `权重合计 ${fmt(dimMaxList.reduce((a, b) => a + b, 0), 1)}%` : "合计 100%");
    const dimsPanel = `<section class="gl-panel gl-br-panel">
      <header class="gl-br-head">
        <div class="gl-br-title"><h3>${esc(dimTitleTxt)}</h3><span class="gl-pill is-xs muted gl-num">${esc(dimWeightPillTxt)}</span></div>
        <span class="gl-muted gl-num">${estYi !== null ? `预估 ${(estYi / 10000).toFixed(2)}万亿` : "量能待补"}${estDeltaPct !== null ? ` (${pct1(estDeltaPct)})` : ""}</span>
      </header>
      ${dims.length ? `<ul class="gl-br-dim-list">${dims.map(d => {
        const sc = number(d.score) ?? 0, mx = number(d.max) ?? 25;
        const ratio = Math.max(0, Math.min(1, mx > 0 ? sc / mx : 0));
        const fillTone = d.tone === "ok" ? "is-ok" : d.tone === "warn" ? "is-warn" : d.tone === "danger" ? "is-danger" : "";
        const subItems = records(d.sub_items);
        const metrics = list(d.metrics).map(scalar).filter(Boolean);
        const subHtml = subItems.length
          ? `<div class="gl-br-idx-tiers gl-num">${subItems.map(it => {
              const tTone = it.tone === "primary" ? "primary" : it.tone === "secondary" ? "secondary" : "bonus";
              const itName = scalar(it.short_name || it.name);
              const itSc = number(it.score), itMx = number(it.max), itPct = number(it.pct);
              return `<span class="gl-br-idx-tier"><span class="gl-idx-tag is-${tTone}">${esc(it.tier || "")}</span><span>${esc(itName)}</span><strong>${itSc !== null ? fmt(itSc, 1) : "—"}/${itMx !== null ? fmt(itMx, 1) : "—"}</strong>${itPct !== null ? `<small class="${tone(itPct)}">(${pct(itPct)})</small>` : ""}</span>`;
            }).join("")}</div>`
          : `<div class="gl-br-dim-metrics gl-num">${metrics.map(m => `<span>${esc(m)}</span>`).join("")}</div>`;
        return `<li class="gl-br-dim-row">
          <div class="gl-br-dim-top">
            <div class="gl-br-dim-name"><strong>${esc(d.title)}</strong><span class="gl-pill is-xs ${radarTone(d.tone)}">${esc(d.label)}</span></div>
            <span class="gl-br-dim-score gl-num">${fmt(sc, 1)} / ${fmt(mx, 1)}</span>
          </div>
          <div class="gl-br-meter" aria-hidden="true"><span class="gl-br-meter-fill ${fillTone}" style="transform:scaleX(${ratio.toFixed(3)})"></span></div>
          ${subHtml}
        </li>`;
      }).join("")}</ul>` : empty("五维拆解等待数据就绪。")}
      ${broad.length ? `<div class="gl-br-broad-strip">
        <div class="gl-br-broad-items gl-num">${broad.map(b => `<span class="gl-br-broad-item"><span class="gl-muted">${esc(b.name)}</span><strong class="${tone(b.pct)}">${pct(b.pct)}</strong></span>`).join("")}</div>
        <span class="gl-muted gl-num"${isLimNonSt ? ` title="统计口径已去除ST"` : ""}>涨停 ${esc(limUpTxt)} · 跌停 ${esc(limDownTxt)}${isLimNonSt ? "（去ST）" : ""}</span>
      </div>` : ""}
    </section>`;

    // 第二屏左：大空头止跌监测
    const shortStocks = records(primaryShort?.stocks);
    const shortTableHtml = shortStocks.length
      ? `<div class="gl-radar-tscroll"><table class="gl-table gl-br-table is-compact">
          <thead><tr><th>空头锚定标的</th><th class="gl-num">现价</th><th class="gl-num">当日涨跌</th><th class="gl-num">12日回撤</th><th>止跌判定</th></tr></thead>
          <tbody>${shortStocks.map(s => {
            const stLbl = s.is_ld ? "仍在跌停" : (number(s.pct) !== null && Number(s.pct) <= -5 ? "大跌未稳" : (number(s.pct) !== null && Number(s.pct) >= 0 ? "翻红止跌" : "窄幅消化"));
            const stTone = s.is_ld || (number(s.pct) !== null && Number(s.pct) <= -5) ? "danger" : (number(s.pct) !== null && Number(s.pct) >= 0 ? "ok" : "warn");
            return `<tr>
              <th scope="row" data-label="空头标的"><span class="gl-br-cell-val"><strong>${esc(s.name)}</strong><small class="gl-muted gl-num">${esc(s.code)}</small></span></th>
              <td class="gl-num" data-label="现价">${s.price != null ? fixed(s.price) : "—"}</td>
              <td class="gl-num ${tone(s.pct)}" data-label="当日涨跌"><strong>${pct(s.pct)}</strong></td>
              <td class="gl-num gl-down" data-label="12日回撤">${pct1(s.drawdown_pct)}</td>
              <td data-label="止跌判定"><span class="gl-pill is-xs ${stTone}">${esc(stLbl)}</span></td>
            </tr>`;
          }).join("")}</tbody>
        </table></div>`
      : empty(primaryShort ? "当前大空头按板块跌幅识别，待补核心个股行情。" : "当前市场未检出连续主杀的情绪大空头，重点盯防残余权重与量能变化。");

    const shortPanel = `<section class="gl-panel gl-br-panel">
      <header class="gl-br-head">
        <div class="gl-br-title"><h3>上一轮大空头止跌监测</h3><span class="gl-pill is-xs ${radarTone(shortObj.tone)}">${esc(shortObj.label || "待识别")}</span></div>
      </header>
      <div class="gl-br-short-block">
        ${primaryShort ? `<div class="gl-br-short-summary">
          <div><strong>${esc(primaryShort.theme)}</strong> <span class="gl-muted">情绪大空头核心</span></div>
          <div class="gl-num">锚定均涨跌 <strong class="${tone(primaryShort.avg_pct)}">${pct(primaryShort.avg_pct)}</strong></div>
        </div>` : ""}
        ${shortTableHtml}
        ${residualShort ? `<div class="gl-br-residual-row">
          <div><strong>${esc(residualShort.theme)}</strong> <span class="gl-muted">· ${esc(residualShort.detail)}</span></div>
          <span class="gl-pill is-xs ${residualShort.state === "DRAGGING" ? "danger" : residualShort.state === "WEAK" ? "warn" : "info"}">${esc(residualShort.label)}</span>
        </div>` : ""}
      </div>
    </section>`;

    // 第二屏右：变盘强势共振潜在板块（未共振时展示潜在板块；主升共振开启后自动换用《主升共振板块与生命周期》）
    const ml = isRecord(snap?.mainrise_lifecycle) ? snap.mainrise_lifecycle : null;
    const mlResonant = Boolean(ml && ml.sector && ml.action && ml.action !== "WAIT");
    const mlMacdPaused = Boolean(ml && (ml.wait_reason_code === "all_a_macd_div_pause" || ml.all_a_macd_div?.paused_entry));
    const mlWaitTip = scalar(ml?.note) || "主升开启后自动切换为《主升共振板块与生命周期》（V5.6 进攻增强主体，含全A半仓/MACD顶背离防护及平衡稳健括号备注）";
    const mlWaitBadge = mlMacdPaused
      ? `<span class="gl-pill is-xs warn" title="${esc(mlWaitTip)}">全A日线MACD顶背离 · 暂停新开</span>`
      : `<span class="gl-pill is-xs muted" title="${esc(mlWaitTip)}">未共振 · 潜在板块</span>`;
    const sectorsPanel = `<section class="gl-panel gl-br-panel">
      <header class="gl-br-head">
        <div class="gl-br-title"><h3>变盘强势共振潜在板块</h3><span class="gl-pill is-xs info">开盘啦精选 × 同花顺人气 · 点击筛股</span>${mlWaitBadge}</div>
        ${activeFilter ? `<button type="button" class="gl-rbtn is-xs" data-action="radar-br-sector" data-value="">显示全部</button>` : ""}
      </header>
      ${sectors.length ? `<div class="gl-radar-tscroll"><table class="gl-table gl-br-table is-compact">
        <thead><tr><th>主概念 / 分支备注 · 双软件人气</th><th>定位</th><th class="gl-num">共振分</th><th class="gl-num">涨跌 / 超额α</th><th class="gl-num">涨停 / 近5日</th><th class="gl-num">量能</th></tr></thead>
        <tbody>${sectors.map(sec => {
          const sel = sec.theme === activeFilter;
          const volTxt = sec.delta_yi != null ? `${sec.delta_yi >= 0 ? "+" : ""}${fmt(sec.delta_yi, 0)}亿` : (sec.vol_ratio != null ? `量比${fmt(sec.vol_ratio, 1)}x` : "—");
          const dualBadges = [];
          if (sec.ths_hot_rank != null) dualBadges.push(`<span class="gl-pill is-xs info" title="${esc(sec.ths_hot_tag || "同花顺人气板块")}">同花顺#${fmt(sec.ths_hot_rank, 0)} ${esc(sec.ths_hot_name || "")}</span>`);
          if (sec.kpl_strength) dualBadges.push(`<small class="gl-muted gl-num">开盘啦强${fmt(sec.kpl_strength, 0)}</small>`);
          const lu5d = sec.hist_5d_lu ? ` · 5日${fmt(sec.hist_5d_lu, 0)}` : "";
          const secBranch = scalar(sec.branch_note);
          return `<tr class="gl-br-clickable${sel ? " is-selected" : ""}" data-br-sector="${esc(sec.theme)}">
            <th scope="row" data-label="主概念">
              <div class="gl-br-sec-col">
                <div class="gl-br-sec-name">
                  <button type="button" class="gl-br-sec-btn" data-action="radar-br-sector" data-value="${esc(sec.theme)}" aria-pressed="${sel}">${esc(sec.theme)}</button>
                  <small class="gl-muted">${esc(sec.camp_name || "")}</small>
                </div>
                ${secBranch ? `<div class="gl-br-branch-note">${esc(secBranch)}</div>` : ""}
                ${dualBadges.length ? `<div class="gl-br-sub-badges">${dualBadges.join(" ")}</div>` : ""}
              </div>
            </th>
            <td data-label="定位"><span class="gl-pill is-xs ${radarTone(sec.role_tone)}" title="${esc(sec.reason || "")}">${esc(sec.role_tag)}</span></td>
            <td class="gl-num" data-label="共振分"><strong>${fmt(sec.resonance_score, 0)}</strong></td>
            <td class="gl-num" data-label="涨跌/超额"><span class="gl-br-cell-val"><span class="${tone(sec.pct)}">${pct(sec.pct)}</span><small class="${tone(sec.alpha_vs_all)}">(${pct1(sec.alpha_vs_all)})</small></span></td>
            <td class="gl-num" data-label="涨停/5日">${fmt(sec.limit_up_count || 0, 0)}家${esc(lu5d)}</td>
            <td class="gl-num" data-label="量能">${esc(volTxt)}</td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>` : empty("当前尚无达标进攻型共振板块，市场可能处极度缩量或防御抱团期。")}
      ${defenses.length ? `<div class="gl-br-defense-strip">
        <div class="gl-br-defense-head">
          <span class="gl-pill is-xs warn">防御跷跷板隔离</span>
          <span>以下为缩量抱团/护盘/医药防御方向，不混入进攻主线：</span>
        </div>
        <div class="gl-br-defense-chips gl-num">${defenses.map(d => `<span class="gl-radar-chip is-xs"><span>${esc(d.name)}</span><strong class="${tone(d.pct)}">${pct(d.pct)}</strong><small class="gl-muted">${esc(d.subtag)}</small></span>`).join("")}</div>
      </div>` : ""}
    </section>`;

    // 第三屏：变盘强势共振合力个股（双软件人气去庄股 + 开盘啦个股板块定义与近5日涨停理由）
    const stockThemes = [...new Set(allStocks.map(s => scalar(s.theme)).filter(Boolean))];
    const filterThemes = [...new Set([...sectors.slice(0, 5).map(s => s.theme), ...stockThemes])].filter(t => allStocks.some(s => s.theme === t));
    const filterBtns = filterThemes.length ? `<div class="gl-seg gl-br-filter-bar" role="group" aria-label="按板块筛选合力个股">
      <button type="button" data-action="radar-br-sector" data-value="" aria-pressed="${!activeFilter}">全部 (${allStocks.length})</button>
      ${filterThemes.map(t => {
        const cnt = allStocks.filter(s => s.theme === t).length;
        return `<button type="button" data-action="radar-br-sector" data-value="${esc(t)}" aria-pressed="${activeFilter === t}">${esc(t)} (${cnt})</button>`;
      }).join("")}
    </div>` : "";

    const filterMetaParts = [];
    if (fstats.ths_hot_count) filterMetaParts.push(`同花顺人气前${fstats.ths_hot_count}`);
    if (fstats.kpl_history_days) filterMetaParts.push(`开盘啦近${fstats.kpl_history_days}日复盘`);
    if (fstats.rejected_low_pop) filterMetaParts.push(`已滤低人气疑似庄股 ${fstats.rejected_low_pop} 只`);
    if (fstats.rejected_illiquid) filterMetaParts.push(`缩量剔除 ${fstats.rejected_illiquid} 只`);
    const filterMetaBadge = filterMetaParts.length
      ? `<span class="gl-pill is-xs muted">${esc(filterMetaParts.join(" · "))}</span>`
      : `<span class="gl-pill is-xs muted">同花顺/开盘啦人气去庄股 · 严禁混入私仓</span>`;

    const stocksPanel = `<section class="gl-panel gl-br-panel">
      <header class="gl-br-head">
        <div class="gl-br-title"><h3>变盘强势共振合力个股</h3>${filterMetaBadge}</div>
        ${filterBtns}
      </header>
      ${shownStocks.length ? `<div class="gl-radar-tscroll"><table class="gl-table gl-br-table gl-br-stock-table is-compact">
        <thead><tr><th>标的 / 代码</th><th>主概念 / 分支备注</th><th>双软件人气与合力</th><th class="gl-num">共振分</th><th class="gl-num">现价 / 涨跌 / α</th><th class="gl-num">成交额 / 均线</th><th>开盘啦板块定义与近几日涨停理由</th></tr></thead>
        <tbody>${shownStocks.map(s => {
          const maTxt = s.above5 && s.above10 ? "站5/10线" : s.above10 ? "守10线" : "均线待补";
          const maTone = s.above5 && s.above10 ? "ok" : s.above10 ? "info" : "muted";
          const bTag = s.boards >= 2 ? ` <span class="gl-pill is-xs ok">${fmt(s.boards, 0)}板</span>` : "";
          const thsBadge = s.ths_rank != null ? `<span class="gl-pill is-xs ${s.ths_rank <= 20 ? "ok" : "info"} gl-num">同花顺 #${fmt(s.ths_rank, 0)}</span>` : "";
          const popTag = s.ths_pop_tag ? `<small class="gl-muted">${esc(s.ths_pop_tag)}</small>` : "";
          const kplTag = s.kpl_hot_tag ? `<small class="gl-muted">${esc(s.kpl_hot_tag)}</small>` : "";
          const consBadge = s.consensus_label ? `<span class="gl-pill is-xs ${radarTone(s.consensus_tone)}">${esc(s.consensus_label)}</span>` : "";
          const brNote = scalar(s.branch_note);
          const ovNote = scalar(s.overlap_note);
          const ovCons = list(s.overlap_concepts).map(scalar).filter(Boolean);
          const ovTitle = ovCons.length ? `重叠概念主线：${ovCons.join(" / ")}` : "跨概念重叠备注";
          const noteRow = (brNote || ovNote) ? `<div class="gl-br-note-row">
            ${brNote ? `<span class="gl-pill is-xs info" title="当日核心细分催化分支">${esc(brNote)}</span>` : ""}
            ${ovNote ? `<small class="gl-br-overlap-note" title="${esc(ovTitle)}">${esc(ovNote)}</small>` : ""}
          </div>` : "";
          const reasonLines = [];
          if (s.kpl_plate || s.reason_today) {
            const kpTxt = s.kpl_plate ? `开盘啦[${s.kpl_plate}]` : "";
            const rtTxt = s.reason_today ? `今日: ${s.reason_today}` : "";
            reasonLines.push(`<span class="gl-br-rea-main">${esc([kpTxt, rtTxt].filter(Boolean).join(" · "))}</span>`);
          }
          if (s.recent_reasons) {
            reasonLines.push(`<small class="gl-muted">前几日: ${esc(s.recent_reasons)}</small>`);
          }
          const concepts = list(s.ths_concepts).map(scalar).filter(Boolean);
          if (concepts.length) {
            reasonLines.push(`<small class="gl-muted">同花顺概念: ${esc(concepts.join(" / "))}</small>`);
          }
          if (!reasonLines.length && s.reason) {
            reasonLines.push(`<small class="gl-muted">${esc(s.reason)}</small>`);
          }
          const sigBadge = `<span class="gl-pill is-xs ${radarTone(s.tone)}">${esc(s.action_label)}</span>`;
          return `<tr>
            <th scope="row" data-label="标的"><span class="gl-br-cell-val"><strong>${esc(s.name)}</strong><small class="gl-muted gl-num">${esc(s.code)}</small>${bTag}</span></th>
            <td data-label="主概念/备注"><div class="gl-br-sec-col"><div class="gl-br-sec-name"><strong>${esc(s.theme)}</strong><span class="gl-pill is-xs muted">${esc(s.tier_role)}</span></div>${noteRow}</div></td>
            <td data-label="人气合力"><span class="gl-br-cell-val">${thsBadge}${consBadge}${popTag}${kplTag}</span></td>
            <td class="gl-num" data-label="共振分"><strong>${fmt(s.resonance_score, 0)}</strong></td>
            <td class="gl-num" data-label="现价/涨跌"><span class="gl-br-cell-val"><span>${fixed(s.price)}</span><strong class="${tone(s.pct)}">${pct(s.pct)}</strong><small class="${tone(s.alpha_vs_all)}">(${pct1(s.alpha_vs_all)})</small></span></td>
            <td class="gl-num" data-label="成交额/均线"><span class="gl-br-cell-val"><span>${s.amount_yi != null ? `${fmt(s.amount_yi, 0)}亿` : "—"}</span><span class="gl-pill is-xs ${maTone}">${esc(maTxt)}</span></span></td>
            <td data-label="开盘啦定义/涨停理由"><div class="gl-br-rea-cell"><div class="gl-br-rea-top">${sigBadge}${s.cross_theme ? `<span class="gl-pill is-xs warn">跨界慎辨</span>` : ""}</div>${reasonLines.join("")}</div></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>` : empty(activeFilter ? `板块「${activeFilter}」暂无通过双软件人气与容量门禁的合力个股。` : "当前暂无满足人气、均线与容量条件的公开合力个股。")}
    </section>`;

    // 第四屏：实时通知通道记录 & 触发规则与去庄口径透明说明
    const barkSt = snap.notify_status?.watch_bark || {};
    const barkReady = Boolean(barkSt.configured && barkSt.encrypted);
    const wm = isRecord(br.weight_model) ? br.weight_model : {};
    const wIdxTxt = fmt(number(wm.three_indices ?? idxDimObj?.max) ?? 44, 1);
    const idxSubs = records(idxDimObj?.sub_items);
    const wHotTxt = fmt(number(wm.index_core_hot ?? idxSubs.find(x => x.code === "883910")?.max) ?? 22, 1);
    const wAllTxt = fmt(number(wm.index_sec_all ?? idxSubs.find(x => x.code === "883957")?.max) ?? 15, 1);
    const wT10Txt = fmt(number(wm.index_gen_top10 ?? idxSubs.find(x => x.code === "883902")?.max) ?? 7, 1);
    const wVolTxt = fmt(number(wm.volume_resonance ?? dims.find(x => x.key === "volume_resonance")?.max) ?? 18, 1);
    const wShortTxt = fmt(number(wm.short_leader ?? dims.find(x => x.key === "short_leader")?.max) ?? 16, 1);
    const wRsTxt = fmt(number(wm.relative_strength ?? dims.find(x => x.key === "relative_strength")?.max) ?? 10, 1);
    const wBoxTxt = fmt(number(wm.consolidation ?? dims.find(x => x.key === "consolidation")?.max) ?? 12, 1);
    const logPanel = `<section class="gl-br-log-grid">
      <div class="gl-panel gl-br-panel">
        <header class="gl-br-head">
          <div class="gl-br-title"><h3>信号大增实时告警记录</h3><span class="gl-pill is-xs ${barkReady ? "info" : "warn"}">${barkReady ? "Bark AES-256-GCM 已就绪" : "Bark 未配置"}</span></div>
          <span class="gl-muted">电脑 SSE + Windows 原生弹窗 + 手表同步</span>
        </header>
        ${recentAlerts.length ? `<ul class="gl-br-alert-list">${recentAlerts.map(a => `<li class="gl-br-alert-item">
          <div class="gl-br-alert-head">
            <span class="gl-pill is-xs ${a.urgency === "P0" ? "ok" : a.urgency === "TEST" ? "info" : "warn"}">${esc(a.urgency || "P1")}</span>
            <strong>${esc(a.title)}</strong>
            <time class="gl-muted gl-num">${esc(a.ts)}</time>
          </div>
          <p>${esc(a.body)}</p>
        </li>`).join("")}</ul>` : empty("今日尚未触发变盘概率大增警报；可点右上角「测试电脑+手表提醒」验证通道。")}
      </div>
      <div class="gl-panel gl-br-panel">
        <header class="gl-br-head"><div class="gl-br-title"><h3>${prodModelTag === "v3.0-fused" ? "回滚基线权重" : "十年跨周期融合权重"}（${esc(prodModelTag)}）与去庄口径</h3></div></header>
        <ol class="gl-br-rules-list">
          <li><strong>${prodModelTag === "v3.0-fused" ? "回滚基线强度指数（v3.0-fused）" : "回测锚定强度指数（三指数最高 + 十年微观结构融合）"}</strong>：0–100 分表示单调变盘信号强度指数（尚未概率校准，非未来上涨原始概率；十年全周期双口径实证见 <code>data/fuyao_breakout_10y_evidence.json</code>）。五维底座严格守恒于 100 分：<strong>三指数趋势与先行共振 ${esc(wIdxTxt)} 分</strong>（<strong>核心·热股 ${esc(wHotTxt)} 分 ＞ 其次·全A ${esc(wAllTxt)} 分 ＞ 一般·昨十 ${esc(wT10Txt)} 分</strong>）＋ 定向增量资金 ${esc(wVolTxt)} 分 ＋ 空头出清与赚钱效应 ${esc(wShortTxt)} 分 ＋ 共振进攻题材 ${esc(wRsTxt)} 分 ＋ 横盘蓄势/深跌出清双形态底座 ${esc(wBoxTxt)} 分${prodModelTag === "v3.0-fused" ? "，配缩量假共振硬上限与单一生产 EMA 防抖。" : "；叠加热股空间高度半门控、5 日量能持续性、极端恐慌修复与高开回落/连涨高潮兑现护栏，经单一生产 EMA 防抖与精确风险封顶输出（独立并跑 <code>v3_ref</code> 盘中双轨留档）。"}</li>
          <li><strong>强度跃升实时告警</strong>：连续竞价实盘新鲜状态下，变盘强度达 <strong>${fmt(th.jump_min_prob ?? 60, 0)} 分</strong>且较日内/15 分钟基线跃升 <strong>+${fmt(th.jump_delta ?? 15, 0)} 分</strong>，或首次突破 <strong>${fmt(th.high_prob ?? 75, 0)} 分 / ${fmt(th.surge_prob ?? 85, 0)} 分</strong>立即触发电脑与手表推送（集合竞价屏蔽，按版本指纹去重）。</li>
          <li><strong>主概念归并 + 细分备注</strong>：将天然一体的小分支（人工智能/大模型/DeepSeek/AI应用/端侧AI/AI安全 → 人工智能/AI；量子科技/网安/数据安全/信创 → 数字经济/信创）统一归口，并按当日股票交叉度自动合并高重叠弱分支；具体催化细分与跨概念重叠附在主概念后备注，同时隔离医药/银行/电力等防御跷跷板。</li>
          <li><strong>人气排行滤除庄股</strong>：优先筛选同花顺实时人气 Top 100 ∩ 开盘啦活跃催化之双软件合力股；无同花顺人气且无开盘啦大额成交（≥15亿）的孤立小票一律过滤，低换手控盘庄股自动剔除。</li>
          <li><strong>多题材个股精准对位</strong>：按「开盘啦当日涨停主板块与理由 → 开盘啦近 5 日历史涨停理由 → 开盘啦热门/直播 → 同花顺上涨理由」四级锚定真实驱动板块，跨界蹭概念显式标黄提示。</li>
        </ol>
      </div>
    </section>`;

    const brSortedIndices = sortThreeIndices(snap.three_indices);
    const brMacdWarnCnt = records(snap.macd_signals).filter(m => m.state === "top_div").length;
    const timingSectionHtml = `<div class="gl-br-timing-grid">
      <div class="gl-br-timing-left">
        ${renderThreeIndicesCard(brSortedIndices, vol, brMacdWarnCnt)}
        ${renderIntradayLimitChartCard(snap.daily_limit_history, emo, shortObj, snap)}
      </div>
      <div class="gl-br-timing-right">
        ${renderDailyLimitCard(snap.daily_limit_history)}
      </div>
    </div>`;

    const midSectionHtml = mlResonant
      ? renderMainriseLifecyclePanel(ml)
      : `<div class="gl-br-mid-grid">${shortPanel}${sectorsPanel}</div>`;

    const diagPanel = renderRadarDiagnosticsDrawer(state);

    return `<div class="gl-br-hero-grid">${probPanel}${dimsPanel}</div>
      ${timingSectionHtml}
      ${midSectionHtml}
      ${stocksPanel}
      ${logPanel}
      ${diagPanel}`;
  }

  function renderRadarDiagnosticsDrawer(state) {
    if (state.publicView) return "";
    const open = Boolean(state.radarDiagOpen);
    const loading = Boolean(state.radarDiagLoading);
    const errTxt = scalar(state.radarDiagError);
    const dig = isRecord(state.radarDiagDigest) ? state.radarDiagDigest : null;
    const srcHealth = isRecord(state.radarDiagSources) ? state.radarDiagSources : null;

    const um = isRecord(dig?.upgrade_readiness) ? dig.upgrade_readiness : (isRecord(dig?.upgrade_monitor) ? dig.upgrade_monitor : null);
    const ov = isRecord(dig?.overview) ? dig.overview : null;
    const umDiag = isRecord(um?.diagnostics) ? um.diagnostics : null;
    const activeCd = number(srcHealth?.active_cooldowns);
    const srcEntries = isRecord(srcHealth?.sources) ? Object.entries(srcHealth.sources) : [];
    const errorSrcCount = number(srcHealth?.error_sources) ?? srcEntries.filter(([, v]) => {
      const st = scalar(v?.status);
      return st === "error" || st === "err";
    }).length;
    const privBlocked = Boolean(state.radarDiagPrivacyBlocked) || (dig && dig.privacy_clean === false);
    const diagStale = (Boolean(state.radarDiagStale) || Boolean(state.radarDiagSourcesStale)) && !privBlocked;

    const headChips = [];
    if (um && !privBlocked) {
      const pctTxt = `${fmt(um.progress_pct ?? 0, 0)}%`;
      const toneCls = um.ready ? "ok" : "info";
      headChips.push(`<span class="gl-pill is-xs ${toneCls} gl-num">升级积累 ${esc(pctTxt)}</span>`);
    }
    if (srcHealth) {
      if (activeCd > 0) {
        headChips.push(`<span class="gl-pill is-xs warn gl-num">限流冷却 ${activeCd}</span>`);
      } else if (errorSrcCount > 0) {
        headChips.push(`<span class="gl-pill is-xs danger gl-num">降级源 ${errorSrcCount}</span>`);
      } else if (srcHealth.service_running) {
        headChips.push(`<span class="gl-pill is-xs ok">数据源正常</span>`);
      } else {
        headChips.push(`<span class="gl-pill is-xs muted">采集待机</span>`);
      }
    }
    if (privBlocked) {
      headChips.push(`<span class="gl-pill is-xs danger">隐私门禁拦截</span>`);
    } else if (diagStale) {
      headChips.push(`<span class="gl-pill is-xs warn">缓存已过期</span>`);
    }

    let bodyHtml = "";
    if (open) {
      if (loading && !dig && !srcHealth && !privBlocked) {
        bodyHtml = `<div class="gl-diag-state" role="status">正在读取实盘双轨归档与数据源健康状态…</div>`;
      } else if ((errTxt || privBlocked) && !dig && !srcHealth) {
        bodyHtml = `<div class="gl-diag-state is-err" role="alert">${esc(errTxt || "检测到归档隐私越界，已拦截输出")}</div>`;
      } else {
        const noticeText = !privBlocked ? scalar(umDiag?.fingerprint_transition_notice) : "";
        const noticeHtml = noticeText
          ? `<div class="gl-diag-notice" role="status">${esc(noticeText)}</div>`
          : "";
        const errBanner = errTxt
          ? `<div class="gl-diag-state is-err" role="alert">${esc(errTxt)}${diagStale ? "（以下保留上次成功快照，已标记过期）" : ""}</div>`
          : "";

        const validDays = !privBlocked ? number(um?.metrics?.valid_trading_days) : null;
        const reqDays = number(um?.thresholds?.min_trading_days) ?? 20;
        const totalDualBuckets = !privBlocked ? number(ov?.total_dual_buckets) : null;
        const meanDiff = !privBlocked ? number(ov?.mean_v4_minus_v3) : null;
        const meanDiffTxt = meanDiff != null ? `${meanDiff >= 0 ? "+" : ""}${fmt(meanDiff, 1)}分` : "—";
        const etaDays = !privBlocked ? number(ov?.eta_trading_days_to_upgrade) : null;
        const etaTxt = um?.ready ? "已达标" : (etaDays != null ? `约 ${fmt(etaDays, 0)} 交易日` : "待绑定");

        const statsHtml = `<div class="gl-diag-stats gl-num">
          <div class="gl-diag-stat"><span>双轨合格日</span><strong>${validDays != null ? `${fmt(validDays, 0)} / ${fmt(reqDays, 0)}` : "—"}</strong><small class="gl-muted">预计达标 ${esc(privBlocked ? "已拦截" : etaTxt)}</small></div>
          <div class="gl-diag-stat"><span>近期双轨桶</span><strong>${totalDualBuckets != null ? fmt(totalDualBuckets, 0) : "—"}</strong><small class="gl-muted">分析 ${fmt(privBlocked ? 0 : (ov?.analyzed_days ?? 0), 0)} 个交易日</small></div>
          <div class="gl-diag-stat"><span>v4 减 v3 分歧均值</span><strong class="${meanDiff != null ? tone(meanDiff) : ""}">${esc(meanDiffTxt)}</strong><small class="gl-muted">模型 ${esc(scalar(um?.expected_production_model) || "v4.1-fused")}</small></div>
          <div class="gl-diag-stat"><span>限流熔断 / 降级源</span><strong class="${(activeCd > 0 || errorSrcCount > 0) ? "is-down" : ""}">${activeCd != null ? `${fmt(activeCd, 0)} / ${fmt(errorSrcCount, 0)}` : "—"}</strong><small class="gl-muted">${srcHealth?.service_running ? "实时采集运行中" : "只读待机态"}</small></div>
        </div>`;

        const daysList = !privBlocked ? records(dig?.days).slice().reverse() : [];
        const daysTableHtml = privBlocked
          ? `<div class="gl-diag-subsec"><div class="gl-diag-state is-err" role="alert">归档白名单校验未通过，已清空旧摘要并拦截明细展示。</div></div>`
          : (daysList.length ? `<div class="gl-diag-subsec">
          <div class="gl-diag-subhead"><h4>近期实盘双轨盘后复盘</h4><span class="gl-muted">当前指纹 <code class="gl-diag-code">${esc(scalar(um?.expected_fingerprint) || "未绑定")}</code></span></div>
          <div class="gl-radar-tscroll" data-scroll="diag-days"><table class="gl-table gl-br-table gl-diag-table is-compact">
            <thead><tr><th>日期</th><th>指纹</th><th class="gl-num">双轨桶</th><th class="gl-num">v4 均 / 峰 / 收</th><th class="gl-num">v3 均 / 收</th><th class="gl-num">v4-v3 分歧</th><th>护栏 / 降级</th></tr></thead>
            <tbody>${daysList.map(d => {
              const v4s = isRecord(d.v4_stats) ? d.v4_stats : {};
              const v3s = isRecord(d.v3_stats) ? d.v3_stats : {};
              const dv = isRecord(d.divergence) ? d.divergence : {};
              const sig = isRecord(d.signals) ? d.signals : {};
              const fpMap = isRecord(d.fingerprints) ? d.fingerprints : {};
              const fpKeys = Object.keys(fpMap);
              const fpLabel = fpKeys.length ? fpKeys.map(k => k.slice(0, 8)).join(" / ") : "v1";
              const isCurFp = um?.expected_fingerprint && fpKeys.includes(um.expected_fingerprint);
              const v4Close = v4s.close != null ? fmt(v4s.close, 0) : (v4s.last_intraday != null ? `${fmt(v4s.last_intraday, 0)}*` : "—");
              const v3Close = v3s.close != null ? fmt(v3s.close, 0) : (v3s.last_intraday != null ? `${fmt(v3s.last_intraday, 0)}*` : "—");
              const dMean = number(dv.mean_delta_v4_minus_v3);
              const dMeanTxt = dMean != null ? `${dMean >= 0 ? "+" : ""}${fmt(dMean, 1)}` : "—";
              const degMap = isRecord(d.degraded_fields) ? d.degraded_fields : {};
              const degKeys = Object.keys(degMap);
              const capTxt = sig.ceiling_active_buckets > 0
                ? (sig.ceiling_cap_hits != null ? `压制 ${sig.ceiling_cap_hits}/${sig.ceiling_active_buckets}` : `激活 ${sig.ceiling_active_buckets}`)
                : "正常";
              const degTxt = degKeys.length ? `降级: ${degKeys.join(", ")}` : "";
              return `<tr>
                <th scope="row" data-label="日期" class="gl-num">${esc(d.day)}${d.has_close_confirm ? "" : ' <small class="gl-muted">未收盘</small>'}</th>
                <td data-label="指纹"><code class="gl-diag-code">${esc(fpLabel)}</code>${isCurFp ? ' <span class="gl-pill is-xs ok">当前</span>' : ' <span class="gl-pill is-xs muted">历史</span>'}</td>
                <td class="gl-num" data-label="双轨桶">${fmt(d.dual_track_buckets ?? d.dual_buckets ?? 0, 0)}</td>
                <td class="gl-num" data-label="v4 均/峰/收">${v4s.mean != null ? fmt(v4s.mean, 1) : "—"} / ${v4s.peak != null ? fmt(v4s.peak, 0) : "—"} / ${esc(v4Close)}</td>
                <td class="gl-num" data-label="v3 均/收">${v3s.mean != null ? fmt(v3s.mean, 1) : "—"} / ${esc(v3Close)}</td>
                <td class="gl-num ${dMean != null ? tone(dMean) : ""}" data-label="v4-v3 分歧">${esc(dMeanTxt)}</td>
                <td data-label="护栏/降级"><span>${esc(capTxt)}</span>${degTxt ? ` <small class="gl-muted">${esc(degTxt)}</small>` : ""}</td>
              </tr>`;
            }).join("")}</tbody>
          </table></div>
        </div>` : `<div class="gl-diag-subsec">${empty("暂无近期盘中双轨归档记录。")}</div>`);

        const cbEntries = isRecord(srcHealth?.circuit_buckets) ? Object.entries(srcHealth.circuit_buckets) : [];
        const srcHtml = `<div class="gl-diag-subsec">
          <div class="gl-diag-subhead"><h4>数据源实时健康与限流熔断</h4><span class="gl-muted">403/429 命中自动指数退避，绝不硬撞 WAF</span></div>
          ${srcEntries.length ? `<div class="gl-diag-src-grid">${srcEntries.map(([name, info]) => {
            const st = scalar(info?.status) || "init";
            const isErr = st === "error" || st === "err";
            const stCls = st === "ok" ? "ok" : isErr ? "danger" : "muted";
            const stLabel = st === "ok" ? "正常" : isErr ? "降级" : "待机";
            const msTxt = number(info?.ms) != null ? `${fmt(info.ms, 0)}ms` : "";
            const errMsg = scalar(info?.err);
            return `<div class="gl-diag-src-item">
              <div class="gl-diag-src-top">
                <strong class="gl-diag-code">${esc(name)}</strong>
                <span class="gl-pill is-xs ${stCls}">${esc(stLabel)}</span>
                ${msTxt ? `<small class="gl-muted gl-num">${esc(msTxt)}</small>` : ""}
              </div>
              ${errMsg ? `<div class="gl-diag-src-err">${esc(errMsg)}</div>` : (info?.updated_at ? `<div class="gl-diag-src-meta gl-num">更新于 ${esc(info.updated_at)}</div>` : "")}
            </div>`;
          }).join("")}</div>` : `<div class="gl-muted">暂无采集源状态记录。</div>`}
          ${cbEntries.length ? `<div class="gl-diag-cb-list">${cbEntries.map(([bk, info]) => {
            const inCd = Boolean(info?.in_cooldown);
            const rem = number(info?.cooldown_remaining_sec) ?? 0;
            return `<span class="gl-radar-chip is-xs gl-num"><code class="gl-diag-code">${esc(bk)}</code><span class="gl-pill is-xs ${inCd ? "warn" : "ok"}">${inCd ? `冷却 ${fmt(rem, 0)}s` : "通畅"}</span><small class="gl-muted">拦截 ${fmt(info?.rate_limit_blocks ?? 0, 0)} / 避让 ${fmt(info?.cooldown_skips ?? 0, 0)}</small></span>`;
          }).join("")}</div>` : ""}
        </div>`;

        bodyHtml = `${errBanner}${noticeHtml}${statsHtml}${daysTableHtml}${srcHtml}`;
      }
    }

    return `<section class="gl-panel gl-br-panel gl-diag-panel" aria-label="实盘双轨与数据源诊断">
      <header class="gl-br-head">
        <div class="gl-br-title"><h3>实盘双轨与数据源诊断</h3>${headChips.join("")}</div>
        <div class="gl-diag-actions">
          ${open ? `<button type="button" class="gl-rbtn is-xs" data-action="radar-diag-refresh" aria-busy="${loading}">${loading ? "刷新中…" : "刷新诊断"}</button>` : ""}
          <button type="button" class="gl-rbtn is-xs" data-action="radar-diag-toggle" aria-expanded="${open}">${open ? "收起诊断" : "展开实盘诊断"}</button>
        </div>
      </header>
      ${bodyHtml}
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
      radar: null, radarError: false, radarSse: false, radarTheme: "全部", radarMainTheme: "",
      radarSubView: "main", radarBreakoutSector: "",
      radarDiagOpen: false, radarDiagLoading: false, radarDiagError: "",
      radarDiagDigest: null, radarDiagSources: null, radarDiagPrivacyBlocked: false,
      radarDiagStale: false, radarDiagSourcesStale: false,
      radarVolTab: "inflow", radarVolSrc: "kpl", radarShowExecs: false, radarBuyDraft: null, radarCoreRows: [], tradeBusy: false,
      radarNeedAuth: false,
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
    if (mounted?.host === host && host.contains(mounted.root)) {
      if (options.query && typeof mounted.applyQuery === "function") mounted.applyQuery(options.query);
      return;
    }
    unmount();
    const state = initialState();
    state.publicView = !!options.publicView;
    if (state.publicView) state.view = "state";
    if (!state.publicView && options.query) {
      try {
        const sp = new URLSearchParams(String(options.query));
        const qv = sp.get("view");
        const qsub = sp.get("sub");
        if (qv && VIEWS.some(([k]) => k === qv)) state.view = qv;
        if (qsub === "breakout") {
          state.view = "radar";
          state.radarSubView = "breakout";
        }
      } catch {}
    }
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
    let radarSseCtrl = null, radarSseReconnect = 0, radarPollTimer = 0, radarLastVer = 0, radarLastAlertSeq = 0, radarBootId = "";
    let radarEditAuth = "", radarPendingRetry = null;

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
      const seq = Number(al.seq || 0);
      if (seq > 0 && seq <= radarLastAlertSeq) return;
      if (seq > 0) radarLastAlertSeq = seq;
      state.radarNotice = `[${scalar(al.urgency) || "提醒"}] ${scalar(al.title)} — ${scalar(al.body)}`;
      if (al.sound !== false) playRadarBeep();
      try {
        if ("Notification" in win && win.Notification?.permission === "granted") {
          const notif = new win.Notification(scalar(al.title) || "扶摇盘中雷达提醒", {body: scalar(al.body) || "请切回天枢观澜查看"});
          if (al.kind === "breakout_surge") {
            notif.onclick = () => {
              try { win.focus(); } catch {}
              state.radarSubView = "breakout";
              if (state.view !== "radar") { chooseView("radar"); startRadarLive(); }
              update("radar");
            };
          }
        }
      } catch {}
      update("radar");
    }
    function applyRadarSnap(snap) {
      if (!isRecord(snap) || !isRecord(snap.regime) || !isRecord(snap.holdings)) return false;
      if (snap.boot_id && radarBootId && snap.boot_id !== radarBootId) { radarLastVer = 0; radarLastAlertSeq = 0; }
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
    let radarDiagSeq = 0;
    function loadRadarDiagnostics() {
      if (state.publicView) return;
      const seq = ++radarDiagSeq;
      state.radarDiagLoading = true;
      state.radarDiagError = "";
      update("radar");
      const headers = {"X-CEO-Hub": "1"};
      let pending = 2;
      let digErr = "";
      let srcErr = "";
      const finishOne = () => {
        if (!active || seq !== radarDiagSeq) return;
        pending = Math.max(0, pending - 1);
        state.radarDiagError = [digErr, srcErr].filter(Boolean).join("；");
        if (pending === 0) state.radarDiagLoading = false;
        update("radar");
      };
      // P2-03：两路独立消费，摘要一旦返回 422 或 privacy_clean=false 立即清空旧缓存并重绘，不等待另一路挂起
      win.fetch("/api/guanlan/radar/postmarket-digest?days=10", {headers, credentials: "same-origin"})
        .then(async r => ({ok: r.ok, status: r.status, body: await r.json().catch(() => ({}))}))
        .then(res => {
          if (!active || seq !== radarDiagSeq) return;
          if (res.ok && res.body?.privacy_clean !== false) {
            state.radarDiagDigest = res.body;
            state.radarDiagPrivacyBlocked = false;
            state.radarDiagStale = false;
          } else if (res.status === 422 || res.body?.privacy_clean === false) {
            state.radarDiagDigest = null;
            state.radarDiagPrivacyBlocked = true;
            state.radarDiagStale = false;
            digErr = res.body?.error || "检测到归档隐私越界，已拦截输出";
          } else {
            digErr = res.body?.error || `双轨复盘接口返回 ${res.status}`;
            state.radarDiagStale = Boolean(state.radarDiagDigest);
          }
          finishOne();
        })
        .catch(() => {
          if (!active || seq !== radarDiagSeq) return;
          digErr = "双轨复盘接口请求失败";
          state.radarDiagStale = Boolean(state.radarDiagDigest);
          finishOne();
        });
      // P2-N02：源健康刷新失败时显式标记过期，不静默伪装最新快照
      win.fetch("/api/guanlan/radar/sources-health", {headers, credentials: "same-origin"})
        .then(async r => ({ok: r.ok, status: r.status, body: await r.json().catch(() => ({}))}))
        .then(res => {
          if (!active || seq !== radarDiagSeq) return;
          if (res.ok) {
            state.radarDiagSources = res.body;
            state.radarDiagSourcesStale = false;
          } else {
            srcErr = res.body?.error || `源健康接口返回 ${res.status}`;
            state.radarDiagSourcesStale = Boolean(state.radarDiagSources);
          }
          finishOne();
        })
        .catch(() => {
          if (!active || seq !== radarDiagSeq) return;
          srcErr = "源健康接口请求失败";
          state.radarDiagSourcesStale = Boolean(state.radarDiagSources);
          finishOne();
        });
    }
    async function radarPost(subpath, payload) {
      const headers = {"X-CEO-Hub": "1", "Content-Type": "application/json"};
      if (radarEditAuth) headers.Authorization = radarEditAuth;
      const res = await win.fetch(`/api/guanlan/radar/${subpath}`, {
        method: "POST",
        headers,
        credentials: "same-origin",
        body: JSON.stringify(payload || {})
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        radarEditAuth = "";
        state.radarNeedAuth = true;
        const err = new Error(data.error || "此操作需要输入天枢编辑口令（仅当前页内存保存）");
        err.status = 401;
        throw err;
      }
      if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
      state.radarNeedAuth = false;
      return data;
    }

    // 刷新后仍停留在同一条目、列表位置、按稳定 data-fold key 恢复 details 展开态及键盘焦点。
    function paint(slot, html, resetScroll = "") {
      const panel = slots[slot], focused = doc.activeElement;
      const focusKey = panel.contains(focused) ? focused : null;
      const positions = Array.from(panel.querySelectorAll("[data-scroll]"), e => [e.dataset.scroll, e.scrollTop, e.scrollLeft]);
      const openFolds = slot === "radar"
        ? new Set(Array.from(panel.querySelectorAll("details[data-fold]"), el => el.open ? el.dataset.fold : "").filter(Boolean))
        : null;
      const x = win.scrollX, y = win.scrollY, previous = panel.style.minHeight;
      panel.style.minHeight = panel.offsetHeight + "px";
      try {
        panel.innerHTML = html;
      } finally {
        panel.style.minHeight = previous;
        if (win.scrollY !== y || win.scrollX !== x) win.scrollTo(x, y);
      }
      if (openFolds) {
        panel.querySelectorAll("details[data-fold]").forEach(el => {
          if (openFolds.has(el.dataset.fold)) el.open = true;
        });
      }
      for (const [key, y, x] of positions) {
        const el = Array.from(panel.querySelectorAll("[data-scroll]")).find(n => n.dataset.scroll === key);
        if (el && key !== resetScroll) { el.scrollTop = y; el.scrollLeft = x; }
      }
      if (slot === "radar" && focusKey?.tagName === "INPUT") {
        const fEl = focusKey.closest("form");
        const kind = fEl?.dataset.radarForm || "";
        const fSource = fEl?.dataset.source || "";
        const fCode = fEl?.dataset.code || "";
        const fTheme = fEl?.dataset.theme || "";
        const targetForm = Array.from(panel.querySelectorAll("form[data-radar-form]")).find(el =>
          (el.dataset.radarForm || "") === kind
          && (el.dataset.source || "") === fSource
          && (el.dataset.code || "") === fCode
          && (el.dataset.theme || "") === fTheme);
        const input = targetForm?.querySelector(`input[name="${focusKey.name}"]`);
        input?.focus({preventScroll: true});
        return;
      }
      if (focusKey) {
        const focusForm = slot === "radar" ? focusKey.closest("form[data-radar-form]") : null;
        if (focusForm) {
          const kind = focusForm.dataset.radarForm || "";
          const fSource = focusForm.dataset.source || "";
          const fCode = focusForm.dataset.code || "";
          const fTheme = focusForm.dataset.theme || "";
          const targetForm = Array.from(panel.querySelectorAll("form[data-radar-form]")).find(el =>
            (el.dataset.radarForm || "") === kind
            && (el.dataset.source || "") === fSource
            && (el.dataset.code || "") === fCode
            && (el.dataset.theme || "") === fTheme);
          const next = targetForm
            ? Array.from(targetForm.querySelectorAll("button")).find(btn =>
                btn.type === focusKey.type && (btn.dataset.action || "") === (focusKey.dataset.action || ""))
            : null;
          if (next && !next.disabled) next.focus({preventScroll: true});
          return;
        }
        const replacement = focusKey.dataset.scroll
          ? Array.from(panel.querySelectorAll("[data-scroll]")).find(el => el.dataset.scroll === focusKey.dataset.scroll)
          : Array.from(panel.querySelectorAll("button,a[href]")).find(el => {
              if (focusKey.tagName === "A") return el.href === focusKey.href;
              if (!focusKey.dataset.action || el.dataset.action !== focusKey.dataset.action) return false;
              if (focusKey.dataset.code || focusKey.dataset.theme) {
                return (el.dataset.code || "") === (focusKey.dataset.code || "")
                  && (el.dataset.theme || "") === (focusKey.dataset.theme || "");
              }
              return el.dataset.value === focusKey.dataset.value;
            });
        const next = replacement?.disabled ? replacement.parentElement?.querySelector("button:enabled") : replacement;
        next?.focus({preventScroll: true});
      }
    }
    function updateStatus() {
      status.innerHTML = [!slots.news.hidden && statusHtml(state.news, "news"),
        !slots.market.hidden && statusHtml(state.market)].filter(Boolean).join(" ");
    }
    function update(slot, resetScroll, opts = {}) {
      if (slots[slot].hidden || doc.visibilityState !== "visible") return;
      if (slot === "news") paint("news", renderNews(state));
      if (slot === "market") paint("market", marketHtml(state), resetScroll);
      if (slot === "radar") {
        if (!opts.skipDraftSync) {
          const draft = state.radarBuyDraft;
          const form = slots.radar.querySelector('form[data-radar-form="quick-buy"]');
          if (draft && form && form.dataset.source === draft.source && form.dataset.code === draft.code
            && (form.dataset.theme || "") === (draft.theme || "")) {
            const wIn = form.querySelector('input[name="weight_pct"]');
            const pIn = form.querySelector('input[name="cost_price"]');
            if (wIn) draft.weight = wIn.value;
            if (pIn) draft.price = pIn.value;
          }
        }
        paint("radar", radarHtml(state), resetScroll);
      }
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
      const radarTab = event.target.closest('[role="tab"][data-action="radar-subview"]');
      if (radarTab && root.contains(radarTab)) {
        const subKeys = ["main", "breakout"];
        const rIdx = Math.max(0, subKeys.indexOf(radarTab.dataset.value)), rCnt = subKeys.length;
        const rTarget = {ArrowLeft: (rIdx + rCnt - 1) % rCnt, ArrowRight: (rIdx + 1) % rCnt, Home: 0, End: rCnt - 1}[event.key];
        if (!Number.isInteger(rTarget)) return;
        event.preventDefault();
        const nextSub = subKeys[rTarget];
        if (state.radarSubView !== nextSub) {
          state.radarSubView = nextSub;
          update("radar");
        }
        root.querySelector(`#gl-radar-tab-${nextSub}`)?.focus({preventScroll: true});
        return;
      }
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
    async function recordRadarTrade(payload, undo = false) {
      if (state.publicView || state.tradeBusy || !state.radar?.holdings) return;
      state.tradeBusy = true;
      update("radar");
      try {
        const reqBody = {revision: state.radar.holdings.revision, ...payload};
        const res = await radarPost(undo ? "trade/undo" : "trade/execute", reqBody);
        if (!undo && payload.action === "buy" && state.radarBuyDraft?.code === payload.code) {
          state.radarBuyDraft = null;
        }
        radarPendingRetry = null;
        state.radarNotice = undo
          ? "已撤销上笔记账，私仓已精准恢复。"
          : "已更新私仓（仅记录盘中实操，不发送委托），可在上方一键撤销。";
        if (res.snapshot) applyRadarSnap(res.snapshot);
      } catch (err) {
        if (err?.status === 401) {
          radarPendingRetry = () => recordRadarTrade(payload, undo);
        } else {
          loadRadarOnce();
        }
        state.radarNotice = err.message || "执行失败";
      } finally {
        state.tradeBusy = false;
        update("radar");
      }
    }
    function onClick(event) {
      const b = event.target.closest("button[data-action]");
      if (!b) {
        const brRow = event.target.closest("[data-br-sector]");
        if (brRow && root.contains(brRow)) {
          const secVal = brRow.dataset.brSector || "";
          state.radarBreakoutSector = state.radarBreakoutSector === secVal ? "" : secVal;
          update("radar");
          return;
        }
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
        case "radar-main-theme": {
          state.radarMainTheme = (state.radarMainTheme === (v || "")) ? "" : (v || "");
          update("radar");
          if (state.radarMainTheme) {
            const cards = slots.radar.querySelectorAll("[data-theme-card]");
            const targetCard = Array.from(cards).find(el => el.dataset.themeCard === state.radarMainTheme);
            if (targetCard && typeof targetCard.scrollIntoView === "function") {
              const reduceMotion = Boolean(
                doc.body?.classList?.contains?.("ts-motion-paused")
                || win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
              );
              targetCard.scrollIntoView({behavior: reduceMotion ? "auto" : "smooth", block: "nearest"});
            }
          }
          break;
        }
        case "radar-subview": {
          const nextSub = v === "breakout" ? "breakout" : "main";
          if (state.radarSubView !== nextSub) {
            state.radarSubView = nextSub;
            update("radar");
          }
          break;
        }
        case "radar-br-sector":
          state.radarBreakoutSector = (v && state.radarBreakoutSector !== v) ? v : "";
          update("radar");
          break;
        case "radar-diag-toggle":
          state.radarDiagOpen = !state.radarDiagOpen;
          if (state.radarDiagOpen && !state.radarDiagDigest && !state.radarDiagSources && !state.radarDiagLoading) {
            loadRadarDiagnostics();
          } else {
            update("radar");
          }
          break;
        case "radar-diag-refresh":
          if (state.radarDiagLoading) break;
          if (!state.radarDiagOpen) state.radarDiagOpen = true;
          loadRadarDiagnostics();
          break;
        case "radar-theme":
          state.radarTheme = v || "全部"; update("radar"); break;
        case "radar-vol-tab":
          state.radarVolTab = v || "inflow"; update("radar", "industries"); break;
        case "radar-vol-src":
          state.radarVolSrc = v === "ind" ? "ind" : "kpl"; update("radar", "industries"); break;
        case "radar-dismiss-notice":
          state.radarNotice = ""; update("radar"); break;
        case "radar-toggle-execs":
          state.radarShowExecs = !state.radarShowExecs; update("radar"); break;
        case "radar-auth-cancel":
          state.radarNeedAuth = false; radarPendingRetry = null; update("radar"); break;
        case "radar-buy-open": {
          if (state.tradeBusy || state.publicView) break;
          const bCode = b.dataset.code || "";
          const bTheme = b.dataset.theme || "";
          let row = null;
          if (bCode) {
            row = state.radarCoreRows?.find(r => scalar(r.code) === bCode && (r._theme || "") === bTheme) || null;
          } else {
            const idx = Number(v);
            row = Number.isInteger(idx) ? state.radarCoreRows?.[idx] : null;
          }
          if (!row?.code) break;
          state.radarBuyDraft = {
            code: row.code, name: row.name || row.code, source: "core", theme: row._theme || bTheme || "",
            price: number(row.price) ?? "", weight: "",
            signal: row.signal_label || "核心买点",
          };
          update("radar", "", {skipDraftSync: true});
          slots.radar.querySelector('form[data-radar-form="quick-buy"] input')?.focus();
          break;
        }
        case "radar-buy-wl":
          if (state.tradeBusy || state.publicView) break;
          state.radarBuyDraft = {
            code: v, name: b.dataset.name || v, source: "watch",
            price: number(b.dataset.price) ?? "", weight: "",
            signal: b.dataset.alert || "观察池买点",
          };
          update("radar", "", {skipDraftSync: true});
          slots.radar.querySelector('form[data-radar-form="quick-buy"] input')?.focus();
          break;
        case "radar-buy-cancel":
          state.radarBuyDraft = null; update("radar", "", {skipDraftSync: true}); break;
        case "radar-exec-sell": case "radar-exec-half":
          recordRadarTrade({
            action: b.dataset.action === "radar-exec-half" ? "half" : "sell",
            code: v, name: b.dataset.name || "", source_alert: b.dataset.alert || "",
          });
          break;
        case "radar-undo-trade":
          recordRadarTrade({id: v}, true);
          break;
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
        case "radar-sync-fuyao": {
          const doSyncFuyao = () => {
            state.radarNotice = "正在从扶摇最新收盘账本同步持仓…"; update("radar");
            radarPost("holdings/sync-fuyao", {}).then(res => {
              if (res.snapshot) applyRadarSnap(res.snapshot);
              const info = res.info || {};
              state.radarNotice = res.synced
                ? `已按扶摇 ${info.as_of || ""} 收盘账本更新持仓（共 ${info.synced_count ?? 0} 只）。`
                : `扶摇同步未变更：${res.reason || res.error || "已是最新"}`;
              update("radar");
            }).catch(e => {
              if (e.status === 401) radarPendingRetry = doSyncFuyao;
              state.radarNotice = `同步失败：${e.message}`; update("radar");
            });
          };
          doSyncFuyao();
          break;
        }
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
      if (kind === "edit-auth") {
        const secret = String(form.querySelector('input[name="secret"]')?.value || "");
        if (!secret) return;
        try {
          const bytes = new TextEncoder().encode("editor:" + secret);
          let bin = "";
          bytes.forEach(b => { bin += String.fromCharCode(b); });
          radarEditAuth = "Basic " + win.btoa(bin);
        } catch {
          radarEditAuth = "Basic " + win.btoa("editor:" + secret);
        }
        state.radarNeedAuth = false;
        const retry = radarPendingRetry;
        radarPendingRetry = null;
        if (retry) retry();
        else update("radar");
        return;
      }
      if (kind === "quick-buy") {
        const draft = state.radarBuyDraft;
        if (!draft || draft.source !== form.dataset.source || draft.code !== form.dataset.code
          || (draft.theme || "") !== (form.dataset.theme || "")) return;
        const w = Number(form.querySelector('input[name="weight_pct"]')?.value);
        const p = Number(form.querySelector('input[name="cost_price"]')?.value);
        recordRadarTrade({
          action: "buy", code: draft.code, name: draft.name,
          weight_pct: w, cost_price: p, source_alert: draft.signal || "",
        });
        return;
      }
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
    mounted = {host, root, applyQuery(queryStr) {
      if (state.publicView || !queryStr) return;
      try {
        const sp = new URLSearchParams(String(queryStr));
        const qv = sp.get("view");
        const qsub = sp.get("sub");
        let targetView = state.view;
        if (qv && VIEWS.some(([k]) => k === qv)) targetView = qv;
        if (qsub === "breakout") { targetView = "radar"; state.radarSubView = "breakout"; }
        else if (qsub === "main") { state.radarSubView = "main"; }
        if (targetView !== state.view) {
          chooseView(targetView); update("news"); update("market"); update("radar"); reload(); schedule();
          if (targetView === "radar") startRadarLive();
        } else if (targetView === "radar") {
          update("radar");
        }
      } catch {}
    }, dispose() {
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
      update("news"); update("market"); update("radar");
      if (state.view === "radar") startRadarLive();
      reload(); schedule();
    }
  }
  if (typeof window !== "undefined") window.Guanlan = {mount, unmount};
  if (typeof module !== "undefined" && module.exports) module.exports = {
    mount, unmount, initialState, selectNews, sortPlates: sortRows, stamp, tradingWindow, safeLink, renderNews, marketHtml, radarHtml, renderDailyLimitCard, renderIntradayLimitChartCard
  };
})();
