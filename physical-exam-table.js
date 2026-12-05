/* 轻体 · 原报告项目按年份对照。数据只由外层私网视图传入。 */
(function (root) {
  "use strict";

  const abnormal = new Set(["high", "low", "borderline", "abnormal"]);
  const flagLabels = { high: "偏高", low: "偏低", borderline: "边缘", abnormal: "异常" };
  const trends = {
    up: ["up", "↑ 上升"], down: ["down", "↓ 下降"], stable: ["stable", "→ 平稳"],
    worsened: ["up", "↑ 需关注"], improved: ["down", "↓ 改善"],
    fluctuating: ["warn", "↕ 波动"], na: ["na", "—"],
  };
  const escaped = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, character => escaped[character]);
  const list = value => Array.isArray(value) ? value : [];
  const normalize = value => String(value ?? "").normalize("NFKC").toLowerCase().trim();

  function yearsOf(data, categories) {
    const years = new Set(list(data.profile?.yearsCovered).map(Number));
    for (const category of categories) {
      for (const item of list(category.items)) {
        for (const key of Object.keys(item.values || {})) years.add(Number(key));
      }
    }
    return [...years].filter(year => Number.isInteger(year) && year > 0).sort((a, b) => a - b);
  }

  function abnormalHistory(item) {
    return item.everAbnormal === true || Object.values(item.values || {}).some(value => abnormal.has(value?.flag));
  }

  function resultCell(result, standard) {
    const value = result?.raw === "" || result?.raw == null ? result?.num : result.raw;
    if (value == null) return '<td class="px-value-missing"><span aria-label="当年未测">—</span></td>';
    const flag = abnormal.has(result.flag) ? result.flag : "normal";
    const label = flag === "high" ? '<span aria-hidden="true">↑</span><span class="px-table-sr">偏高</span>'
      : flag === "low" ? '<span aria-hidden="true">↓</span><span class="px-table-sr">偏低</span>' : esc(flagLabels[flag]);
    const reference = result.ref && result.ref !== standard
      ? `<small class="px-year-ref">该年参考：${esc(result.ref)}</small>` : "";
    return `<td class="px-value-${flag}"><span data-px-text>${esc(value)}</span>${
      label ? ` <span class="px-value-flag">${label}</span>` : ""}${reference}</td>`;
  }

  function referenceText(item) {
    if (item.refText) return item.refText;
    if (item.refLow != null && item.refHigh != null) return `${item.refLow}–${item.refHigh}`;
    if (item.refLow != null) return `≥ ${item.refLow}`;
    if (item.refHigh != null) return `≤ ${item.refHigh}`;
    return "";
  }

  function row(item, years) {
    const values = item.values || {};
    const latestResult = values[years.at(-1)];
    const latest = latestResult != null && abnormal.has(latestResult.flag || item.latestStatus);
    const standard = referenceText(item);
    const [tone, label] = Object.hasOwn(trends, item.trend) ? trends[item.trend] : ["na", item.trend || "—"];
    return `<tr data-px-ever="${abnormalHistory(item)}" data-px-latest="${latest}">
      <th scope="row"><span data-px-text>${esc(item.name)}</span>${
        item.code ? `<small data-px-text class="px-item-code">${esc(item.code)}</small>` : ""}</th>
      <td>${esc(item.unit || "—")}</td><td class="px-item-ref">${esc(standard || "—")}</td>
      ${years.map(year => resultCell(values[year], standard)).join("")}
      <td><span class="px-trend px-trend-${tone}">${esc(label)}</span></td></tr>`;
  }

  function group(category, years) {
    const items = list(category.items);
    const ever = items.filter(abnormalHistory).length;
    const longResults = items.some(item => Object.values(item.values || {}).some(result => result?.raw?.length > 32));
    return `<details open class="px-category" data-px-group="${esc(category.id || category.name)}">
      <summary><strong data-px-category-name>${esc(category.name)}</strong>
        <span class="px-category-meta"><span data-px-group-count>${items.length} 项</span><span>曾异常 ${ever} 项</span></span>
      </summary>
      <div class="px-table-scroll" tabindex="0" role="region" aria-label="${esc(category.name)}历年指标表">
        <table class="px-metric-table${longResults ? " px-table-narrative" : ""}"><caption class="px-table-sr">${esc(category.name)}历年检查结果</caption>
          <colgroup><col class="px-col-name"><col class="px-col-unit"><col class="px-col-ref">
            ${years.map(() => '<col class="px-col-year">').join("")}<col class="px-col-trend"></colgroup>
          <thead><tr><th scope="col">检查项目</th><th scope="col">单位</th><th scope="col">标准参考范围</th>
            ${years.map(year => `<th scope="col">${year}</th>`).join("")}<th scope="col">趋势</th></tr></thead>
          <tbody>${items.map(item => row(item, years)).join("")}</tbody>
        </table>
      </div></details>`;
  }

  function conclusionList(label, entries) {
    const values = list(entries);
    return `<div><h5>${label}</h5>${values.length
      ? `<ul>${values.map(text => `<li>${esc(text)}</li>`).join("")}</ul>` : "<p>原报告未列出</p>"}</div>`;
  }

  function conclusions(records) {
    return `<section class="px-conclusions"><h3>历年总检结论</h3>${list(records).length
      ? [...records].sort((a,b) => a.year - b.year).map(record => `<details class="px-year-report" data-px-report="${esc(record.year)}">
        <summary><strong>${esc(record.year)} 年</strong><span class="px-report-source">${esc(record.date)}　${esc(record.hospital)}</span></summary>
        <div class="px-report-columns">${conclusionList("总检异常摘要", record.abnormalSummary)}
        ${conclusionList("原报告医生建议", record.doctorAdvice)}</div></details>`).join("")
      : "<p>暂无年度总检结论。</p>"}</section>`;
  }

  function render(data) {
    const categories = [...list(data.allCategories)].sort((a,b) => (a.order ?? 0) - (b.order ?? 0));
    const years = yearsOf(data, categories);
    const total = categories.reduce((sum, c) => sum + list(c.items).length, 0);
    return `<section id="px-archive" class="px-archive" data-px-archive>
      <h3>历年指标逐项对比</h3>
      <div class="px-archive-controls"><div class="px-filter-set" role="group" aria-label="指标范围">
        <button type="button" data-px-filter="all" aria-pressed="true">全部指标（${total} 项）</button>
        <button type="button" data-px-filter="ever" aria-pressed="false">仅看曾异常项</button>
        <button type="button" data-px-filter="latest" aria-pressed="false">仅看最新年异常项</button>
      </div><label class="px-archive-search"><span class="px-table-sr">搜索项目、代码、结果或大类</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/></svg>
        <input data-px-search type="search" autocomplete="off" placeholder="搜索项目、代码、结果或大类">
      </label></div>
      <nav class="px-category-jumps" aria-label="检查大类快速跳转">
        ${categories.map((c,i) => `<button type="button" data-px-jump="${i}">${esc(c.name)}</button>`).join("")}
      </nav><div class="px-archive-status"><p aria-live="polite" aria-atomic="true" data-px-count>${categories.length} 个大类，共 ${total} 项</p>
        <button type="button" class="px-toggle-groups" data-px-toggle>全部折叠大类</button></div>
      <p class="px-archive-empty" data-px-empty ${total ? "hidden" : ""}>没有符合条件的指标。</p>
      ${categories.map(category => group(category, years)).join("")}
      ${conclusions(data.yearlyConclusions)}
    </section>`;
  }

  function bind(host, state = {}) {
    const archive = host.querySelector("[data-px-archive]");
    if (!archive) return () => {};
    const search = archive.querySelector("[data-px-search]");
    const count = archive.querySelector("[data-px-count]");
    const empty = archive.querySelector("[data-px-empty]");
    const toggle = archive.querySelector("[data-px-toggle]");
    const filters = [...archive.querySelectorAll("[data-px-filter]")];
    const jumps = [...archive.querySelectorAll("[data-px-jump]")];
    const reports = [...archive.querySelectorAll("[data-px-report]")];
    const groups = [...archive.querySelectorAll("[data-px-group]")].map((element, index) => {
      const name = normalize(element.querySelector("[data-px-category-name]").textContent);
      return { element, name, jump: jumps[index], count: element.querySelector("[data-px-group-count]"),
        rows: [...element.querySelectorAll("tbody tr")].map(tr => ({
          tr, text: normalize([...tr.querySelectorAll("[data-px-text]")].map(el => el.textContent).join("\n"))
        }))
      };
    });
    let filter = filters.some(button => button.dataset.pxFilter === state.filter) ? state.filter : "all";

    function updateToggle() {
      const visible = groups.filter(g => !g.element.hidden);
      toggle.disabled = !visible.length;
      toggle.textContent = visible.length && visible.every(g => g.element.open) ? "全部折叠大类" : "全部展开大类";
    }

    function filterRows() {
      const query = normalize(search.value);
      let matches = 0;
      let groupCount = 0;
      for (const group of groups) {
        let visible = 0;
        for (const {tr, text} of group.rows) {
          const match = (filter === "all" || tr.dataset[filter === "ever" ? "pxEver" : "pxLatest"] === "true")
            && (group.name.includes(query) || text.includes(query));
          tr.hidden = !match;
          if (match) visible++;
        }
        group.element.hidden = !visible;
        group.jump.disabled = !visible;
        group.count.textContent = visible === group.rows.length ? `${visible} 项` : `匹配 ${visible} / ${group.rows.length} 项`;
        if (visible) {
          groupCount++;
          matches += visible;
          if (query) group.element.open = true;
        }
      }
      count.textContent = `${groupCount} 个大类，共 ${matches} 项`;
      empty.hidden = !!matches;
      updateToggle();
    }

    function click(event) {
      const button = event.target.closest("button");
      if (!button || !archive.contains(button)) return;
      if (filters.includes(button)) {
        filter = button.dataset.pxFilter;
        for (const option of filters) option.setAttribute("aria-pressed", String(option === button));
        filterRows();
      } else if (button === toggle) {
        const visible = groups.filter(g => !g.element.hidden);
        const open = visible.some(g => !g.element.open);
        for (const group of visible) group.element.open = open;
        updateToggle();
      } else if (button.hasAttribute("data-px-jump") && !button.disabled) {
        const section = groups[Number(button.dataset.pxJump)].element;
        section.open = true;
        section.querySelector("summary").focus({ preventScroll: true });
        section.scrollIntoView({ block: "start" });
      }
    }
    if (state.filter) {
      search.value = state.query ?? "";
      for (const option of filters) option.setAttribute("aria-pressed", String(option.dataset.pxFilter === filter));
      filterRows();
      for (const {element} of groups) element.open = state.groupOpen?.get(element.dataset.pxGroup) ?? element.open;
      for (const report of reports) report.open = state.reportOpen?.get(report.dataset.pxReport) ?? report.open;
    }
    updateToggle();
    search.addEventListener("input", filterRows);
    archive.addEventListener("click", click);
    archive.addEventListener("toggle", updateToggle, true);
    return () => {
      search.removeEventListener("input", filterRows);
      archive.removeEventListener("click", click);
      archive.removeEventListener("toggle", updateToggle, true);
      state.filter = filter;
      state.query = search.value;
      state.groupOpen = new Map(groups.map(({element}) => [element.dataset.pxGroup, element.open]));
      state.reportOpen = new Map(reports.map(report => [report.dataset.pxReport, report.open]));
    };
  }

  const api = { render, bind };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PhysicalExamTable = api;
})(typeof window !== "undefined" ? window : globalThis);
