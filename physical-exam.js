/* Private exam records live only in the mounted view. The public site ships this renderer. */
(() => {
  "use strict";
  const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const list = value => Array.isArray(value) ? value : [];
  const abnormal = new Set(["high", "low", "borderline", "abnormal"]);
  const priorities = { P0: "核心优先", P1: "重点改善", P2: "持续保持" };
  const sections = [["plan", "优化建议"], ["trends", "关键趋势与 CT"], ["archive", "全量指标对照"]];
  const metric = (label, value, unit = "项") => `<div><dt>${label}</dt><dd>${Number.isFinite(value) ? value : "—"}<small>${unit}</small></dd></div>`;

  function overview(data) {
    const summary = data.executiveSummary || {}, stats = summary.stats || {};
    const years = [...new Set(list(data.profile?.yearsCovered))].filter(Number.isInteger).sort((a, b) => a - b);
    const latest = years.at(-1), report = list(data.yearlyConclusions).find(row => row.year === latest);
    const continuous = years.length > 1 && latest - years[0] + 1 === years.length;
    const span = years.length > 1 ? `${years[0]}–${latest}` : latest ?? "";
    const counts = list(data.allCategories).map(group => [group.name,
      list(group.items).filter(item => abnormal.has(item.values?.[latest]?.flag)).length]);
    const totalFlags = counts.reduce((sum, [, count]) => sum + count, 0);
    return `<header class="px-overview">
      <div class="px-dateline"><span>健康态势总览</span><span>${span} · ${years.length} 年${continuous ? "连续" : ""}追踪</span></div>
      <h3>${escape(summary.headline) || "历年体检总览"}</h3>
      <ul class="px-highlights">${list(summary.highlights).map(value => `<li>${escape(value)}</li>`).join("")}</ul>
      <dl class="px-metrics">${metric("覆盖年份", stats.yearsCount ?? years.length, "年")}
        ${metric("追踪指标", stats.totalMetricsCount ?? list(data.allCategories).reduce((n, g) => n + list(g.items).length, 0))}
        ${metric("最新总检异常", report?.abnormalSummary?.length)}
        ${metric("最新异常指标", stats.latestAbnormalCount)}
        ${metric("趋势改善", stats.improvedCount)}${metric("趋势关注", stats.worsenedCount)}</dl>
      <details class="px-flag-summary" data-px-plan-detail="flags"><summary>${latest ?? ""} 年化验及各类红标 <b>${totalFlags} 项</b></summary>
        <ul>${counts.filter(([, n]) => n).map(([name, n]) => `<li>${escape(name)} <b>${n} 项</b></li>`).join("") || "<li>各类均无红标</li>"}</ul>
      </details>
    </header>`;
  }

  function actionCard(area, priority) {
    const label = area.priorityLabel || priorities[priority] || "";
    const tag = label.toUpperCase().startsWith(priority) ? label : [priority, label].filter(Boolean).join(" ");
    return `<details class="px-action" data-px-plan-detail="action-${escape(area.id ?? area.title)}"><summary><h5><span class="px-priority chip ${Object.hasOwn(priorities, priority) ? priority : ""}">${escape(tag)}</span> ${escape(area.title)}</h5>
      <span class="px-action-target"><b>年度目标</b> ${escape(area.target)}</span></summary>
      <div class="px-action-body">
      <dl class="px-action-facts"><div><dt>历年依据</dt><dd>${escape(area.evidence)}</dd></div></dl>
      <ul class="px-steps">${list(area.actions).map(action => `<li><strong>${escape(action.dimension)}</strong><span>${escape(action.detail)}</span></li>`).join("")}</ul>
      <p class="px-recheck"><strong>复查节点</strong> ${escape(area.recheckSchedule)}</p></div></details>`;
  }

  function renderPlan(data) {
    const plan = data.optimizationPlan || {}, areas = list(plan.focusAreas);
    const groups = new Map(Object.keys(priorities).map(key => [key, []]));
    for (const area of areas) {
      const raw = String(area.priority ?? "").trim().toUpperCase();
      const key = raw.match(/^P[012](?!\d)/)?.[0] || raw;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(area);
    }
    return `${overview(data)}<section class="px-plan" aria-labelledby="px-plan-title">
      <h3 class="px-section-title" id="px-plan-title">${escape(plan.planYear || "新一年")} 身体优化建议</h3>
      ${[...groups].filter(([, rows]) => rows.length).map(([key, rows]) => `<section class="px-priority-group" data-priority="${Object.hasOwn(priorities, key) ? key : "other"}">
        <h4><span>${escape(key)}</span> ${escape(Object.hasOwn(priorities, key) ? priorities[key] : "行动建议")}</h4>
        <div class="px-actions">${rows.map(row => actionCard(row, key)).join("")}</div>
      </section>`).join("")}
      <div class="px-routine-calendar"><section><h4>每周打卡基线</h4><dl class="px-routine">${list(plan.weeklyRoutine).map(row =>
        `<div><dt>${escape(row.pillar)}</dt><dd>${escape(row.rule)}</dd></div>`).join("")}</dl></section>
        <section><h4>新一年复查日历</h4><ol class="px-calendar">${list(plan.recheckCalendar).map(row =>
        `<li><b>${escape(row.timing)}</b><div><strong>${list(row.items).map(escape).join("、")}</strong><p>${escape(row.goal)}</p></div></li>`).join("")}</ol></section></div>
      ${plan.disclaimer ? `<p class="px-disclaimer">${escape(plan.disclaimer)}</p>` : ""}</section>`;
  }

  function notice(title, message, {locked = false, retry = false} = {}) {
    const lock = '<svg class="px-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></svg>';
    return `<div class="px-notice" role="status">${locked ? lock : ""}<div><h3>${title}</h3><p>${message}</p>
      ${retry ? '<button type="button" class="px-retry">重新读取</button>' : ""}</div></div>`;
  }

  function renderTabs(data) {
    const categories = data.allCategories;
    const ctYears = new Set(list(data.ctComparisons).map(entry => entry.year).filter(Number.isInteger));
    const counts = {
      plan: `${list(data.optimizationPlan?.focusAreas).length} 项建议`,
      trends: `${list(data.keyCharts).length} 指标 · ${ctYears.size} 年 CT`,
      archive: `${categories.length} 类 · ${categories.reduce((n, group) => n + list(group.items).length, 0)} 项`,
    };
    return `<div class="px-sub-switch" role="tablist" aria-label="体检分析子页">${sections.map(([key, title]) =>
      `<button type="button" role="tab" id="px-tab-${key}" data-px-subtab="${key}" aria-controls="px-panel-${key}">
        <b>${title}</b><small>${counts[key]}</small></button>`).join("")}</div>
      ${sections.map(([key]) => `<div id="px-panel-${key}" class="px-sub-panel" role="tabpanel" aria-labelledby="px-tab-${key}" tabindex="0" hidden></div>`).join("")}`;
  }

  function mountSection(panel, key, data, state) {
    if (key === "trends") {
      const charts = window.PhysicalExamCharts;
      panel.innerHTML = charts.render(data.keyCharts, data.ctComparisons, data.profile?.yearsCovered);
      return charts.bind(panel, state.charts ??= {});
    }
    if (key === "archive") {
      const table = window.PhysicalExamTable;
      panel.innerHTML = table.render(data);
      return table.bind(panel, state.table ??= {});
    }
    panel.innerHTML = renderPlan(data);
    const details = [...panel.querySelectorAll("[data-px-plan-detail]")];
    for (const row of details) row.open = state.openPlanDetails?.has(row.dataset.pxPlanDetail) ?? false;
    return () => {
      state.openPlanDetails = new Set(details.filter(row => row.open).map(row => row.dataset.pxPlanDetail));
    };
  }

  function bindTabs(host, data, state) {
    host.innerHTML = renderTabs(data);
    const tabs = [...host.querySelectorAll("[data-px-subtab]")];
    const controller = new AbortController();
    let panel, unbind;
    function show(tab, focus = false) {
      const key = tab.dataset.pxSubtab;
      if (focus) tab.focus();
      if (panel && state.subtab === key) return;
      if (panel) {
        unbind?.();
        panel.hidden = true;
        panel.replaceChildren();
      }
      for (const button of tabs) {
        button.setAttribute("aria-selected", String(button === tab));
        button.tabIndex = button === tab ? 0 : -1;
      }
      state.subtab = key;
      panel = host.querySelector(`#px-panel-${key}`);
      panel.hidden = false;
      try {
        unbind = mountSection(panel, key, data, state);
      } catch {
        unbind = undefined;
        panel.innerHTML = notice("此页体检资料暂时无法显示", "请重新读取私网工作台的档案。", {retry: true});
      }
    }
    show(tabs.find(tab => tab.dataset.pxSubtab === state.subtab) || tabs[0]);
    host.addEventListener("click", event => {
      const tab = event.target.closest("[data-px-subtab]");
      if (tab) show(tab, true);
    }, {signal: controller.signal});
    host.addEventListener("keydown", event => {
      const index = tabs.indexOf(event.target.closest("[data-px-subtab]"));
      if (index < 0) return;
      const next = {ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
        Home: 0, End: tabs.length - 1};
      if (!Object.hasOwn(next, event.key)) return;
      event.preventDefault();
      show(tabs[next[event.key]], true);
    }, {signal: controller.signal});
    return () => {
      controller.abort();
      unbind?.();
    };
  }

  function mount(host, { nas = false, state = {} } = {}) {
    const controller = new AbortController();
    let unbindTabs;
    async function read() {
      unbindTabs?.();
      unbindTabs = undefined;
      host.innerHTML = notice("正在读取体检档案", "正在从私网工作台读取。");
      try {
        const response = await fetch("/api/annual/health/exams", {
          headers: { "X-CEO-Hub": "1" }, cache: "no-store", credentials: "same-origin",
          mode: "same-origin", redirect: "error", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (result.ok !== true) throw new Error();
        if (result.available === false) {
          host.innerHTML = notice("尚未上传体检档案", "档案上传到私网工作台后，可在此查看历年对照。", {retry: true});
          return;
        }
        const data = result.data;
        if (result.available !== true || !data || !Array.isArray(data.allCategories)) throw new Error();
        unbindTabs = bindTabs(host, data, state);
      } catch {
        if (!controller.signal.aborted) host.innerHTML = notice("体检档案暂时无法读取", "请稍后重试，或检查私网中的档案是否完整。", {retry: true});
      }
    }
    if (nas === true) {
      host.addEventListener("click", event => {
        if (event.target.closest(".px-retry")) void read();
      }, {signal: controller.signal});
      void read();
    } else {
      host.innerHTML = notice("体检档案仅在私网可见", "请从天枢 NAS 工作台打开「历年体检分析」。", {locked: true});
    }
    return () => {
      controller.abort();
      unbindTabs?.();
      unbindTabs = undefined;
      host.replaceChildren();
    };
  }
  window.PhysicalExam = { mount, renderPlan };
})();
