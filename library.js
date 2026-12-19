/* 石渠私人图书馆（D77 消化分层版）：只收经消化吸收或正式成书的参考资料，每份均可以 PDF 打开；
   原始打印/截图/抓取件归入 raw-source 原始溯源层默认折叠，主书架优先呈现「精华导读」与「自有精编」；我方成果见「成果」板块。
   只在 NAS/本机私有看板按需读取目录，不写日报、公开数据或浏览器持久存储。 */
(() => {
  const esc = value => String(value ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const CATALOG_REF = "proj:outputs/石渠库藏/catalog.json";
  const FILE_TYPES = new Set(["PDF", "PPTX", "PPT", "DOCX", "DOC", "XLSX", "XLS", "CSV", "MD", "TXT", "JSON", "ZIP"]);
  const TIER_LABELS = { guide: "精华导读", digest: "自有精编", "reference-book": "正式文献", "raw-source": "原始溯源" };
  const TIER_ORDER = { guide: 1, digest: 3, "reference-book": 5, "raw-source": 8 };
  const TIER_FILTERS = ["精选主藏", "全部层次", "仅精华导读", "仅自有精编", "仅正式文献", "原始溯源（raw）"];
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const formatOf = name => String(name || "").split(".").pop().toUpperCase();
  const tierOf = item => {
    const raw = String(item?.curationTier || "").trim();
    if (Object.prototype.hasOwnProperty.call(TIER_LABELS, raw)) return raw;
    return item?.guide === true ? "guide" : "reference-book";
  };
  const matchTier = (item, filter) => {
    const tier = tierOf(item);
    if (filter === "全部层次") return true;
    if (filter === "仅精华导读") return tier === "guide";
    if (filter === "仅自有精编") return tier === "digest";
    if (filter === "仅正式文献") return tier === "reference-book";
    if (filter === "原始溯源（raw）") return tier === "raw-source";
    return tier !== "raw-source";
  };
  const sizeLabel = size => Number.isFinite(size) && size > 0 ? size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB` : "";
  const dayLabel = value => {
    const date = typeof value === "number" ? new Date(value * 1000) : new Date(value || "");
    return Number.isFinite(date.getTime()) ? date.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }) : "";
  };
  const safeRef = ref => typeof ref === "string" && /^(proj:[A-Za-z0-9_-]+(?:\/|$)|out:|hub:)/.test(ref)
    && !ref.split(/[\\/]/).some(part => part === "..") && !/[\u0000-\u001f]/.test(ref);
  // /api/file 会同源内联返回；未知类型或目录不可直接打开，避免 HTML/SVG 执行脚本。
  const readableRef = ref => safeRef(ref) && FILE_TYPES.has(formatOf(ref));
  const safeUrl = value => {
    try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url.href : ""; } catch (_) { return ""; }
  };
  let active = null;

  function manifestItems(document) {
    if (!object(document) || document.schemaVersion !== 1 || !Array.isArray(document.items)) throw new Error("馆藏目录版本不支持");
    const inLibrary = ref => typeof ref === "string" && ref.startsWith("proj:outputs/石渠库藏/") && safeRef(ref);
    return document.items.flatMap(item => {
      if (!object(item) || typeof item.title !== "string" || !item.title.trim() || !inLibrary(item.ref)
          || (item.kind && item.kind !== "reference")) return [];
      // pdfRef 是非 PDF 原件的 PDF 展示件；原件仍可从「原件」链接打开。
      const pdfRef = inLibrary(item.pdfRef) && formatOf(item.pdfRef) === "PDF" ? item.pdfRef : "";
      const curationTier = tierOf(item);
      const sourceText = curationTier === "guide" ? "石渠精华导读"
        : curationTier === "digest" ? "自有消化精编 PDF"
        : curationTier === "raw-source" ? (pdfRef ? "原始溯源（PDF 展示件）" : "原始溯源原件")
        : pdfRef ? "PDF 展示件 · 原件已保留" : "馆藏正式文献";
      return [{ id: `catalog:${String(item.id || item.ref)}`, title: item.title, fileName: String(item.fileName || ""),
        ref: pdfRef || item.ref, sourceRef: pdfRef ? item.ref : "", guide: item.guide === true || curationTier === "guide",
        curationTier, evidenceLevel: String(item.evidenceLevel || ""),
        pinOrder: Number.isSafeInteger(item.pinOrder) && item.pinOrder > 0 ? item.pinOrder : null,
        section: String(item.section || "学习与前沿"), task: String(item.task || "已归档资料"),
        topic: String(item.topic || "待精读"), format: String(item.format || formatOf(item.fileName)),
        size: pdfRef && Number.isFinite(item.pdfSize) ? item.pdfSize : item.size, modifiedAt: item.modifiedAt,
        source: sourceText,
        rank: Number.isSafeInteger(item.rank) && item.rank > 0 ? item.rank : null,
        ranks: Array.isArray(item.ranks) ? item.ranks.filter(rank => Number.isSafeInteger(rank) && rank > 0) : [],
        rankStatus: String(item.rankStatus || ""),
        aliases: Array.isArray(item.aliases) ? item.aliases.filter(alias => object(alias) && typeof alias.path === "string").map(alias => alias.path) : [],
        tags: Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === "string") : [] }];
    });
  }

  function financeItems(ledger, base) {
    if (!object(ledger) || !Array.isArray(ledger.pdfs)) return [];
    const files = ledger.pdfs.filter(file => object(file) && Number.isInteger(file.i) && file.i >= 0 && file.i < 100).map(file => ({
      id: `finance:pdf:${file.i}`, title: String(file.name || `交割单原件 ${file.i + 1}`).replace(/\.pdf$/i, ""),
      fileName: String(file.name || ""), url: `${base}/api/freedom/pdf/${file.i}`, section: "扶摇 · 财务",
      task: "交割单原件", topic: "私有凭证", format: "PDF", curationTier: "reference-book",
      size: file.size, source: "NAS 原件", tags: []
    }));
    return files;
  }

  function indexLibrary(items) {
    const unique = new Map();
    for (const item of items) {
      const key = item.ref || item.url || item.id;
      if (!unique.has(key)) unique.set(key, item);
    }
    // 精华导读置顶，其次自有消化精编，再按既有阅读排名，原始溯源排后。
    const sorted = [...unique.values()].sort((a, b) =>
      (a.pinOrder || TIER_ORDER[tierOf(a)] || 9) - (b.pinOrder || TIER_ORDER[tierOf(b)] || 9)
      || (a.rank || Infinity) - (b.rank || Infinity));
    const group = () => ({ items: [], tasks: new Set(), formats: new Set() });
    const sections = new Map(), all = group(), search = new Map();
    let curatedCount = 0, rawCount = 0;
    for (const item of sorted) {
      if (tierOf(item) === "raw-source") rawCount += 1; else curatedCount += 1;
      if (!sections.has(item.section)) sections.set(item.section, group());
      for (const shelf of [all, sections.get(item.section)]) {
        shelf.items.push(item);
        shelf.tasks.add(item.task);
        if (item.format) shelf.formats.add(item.format);
      }
      search.set(item, [item.title, item.fileName, item.task, item.topic, TIER_LABELS[tierOf(item)] || "", item.rankStatus, ...(item.tags || []), ...(item.aliases || [])].join(" ").toLocaleLowerCase());
    }
    return { sections, all, search, curatedCount, rawCount };
  }

  function filterItems(items, searchMap, { task = "全部任务", format = "全部格式", tier = "精选主藏", q = "" } = {}) {
    const query = String(q || "").trim().toLocaleLowerCase();
    return items.filter(item => matchTier(item, tier)
      && (task === "全部任务" || item.task === task)
      && (format === "全部格式" || item.format === format)
      && (!query || (searchMap.get(item) || "").includes(query)));
  }

  function mount(host, { dashboard, agent, legacyHTML = "" }) {
    active?.abort();
    if (dashboard.public) { host.innerHTML = legacyHTML; return; } // 清掉旧私有视图，且不请求私人接口。
    const controller = new AbortController(); active = controller;
    let index = indexLibrary([]);
    const state = { section: "全部", task: "全部任务", format: "全部格式", tier: "精选主藏", q: "", page: 0,
      loading: true, catalogState: "loading", financeState: "loading", nasBase: "", canOpenFiles: false, updatedAt: "" };
    const sqLogo = window.TianShuScenes?.logo ? window.TianShuScenes.logo("knowledge") : '<div class="ts-head-logo" data-logo="knowledge" aria-hidden="true"></div>';
    host.innerHTML = `<section class="sq-library" aria-label="石渠私人图书馆">
      <header class="ts-page-head sq-hero">
        <div class="ts-head-main">${sqLogo}<div class="ts-head-copy">
          <div class="ts-head-title"><h2>石渠 <span>· 库藏</span></h2></div>
          <p class="ts-head-desc">遵循「先消化吸收、后自有精编 PDF 入藏」原则（D77）：主书架默认呈现各任务的「精华导读」「自有精编」与「正式文献」，原始抓取/网帖打印件收纳于「原始溯源（raw）」层可一键查核。我方项目成果见<a href="#outputs">「成果」板块</a>。</p>
        </div></div>
        <div class="ts-head-actions"><button class="ts-head-btn sq-refresh" type="button" data-library-refresh>刷新馆藏</button></div>
      </header>
      <div class="sq-summary" aria-live="polite"></div><div class="sq-notices" role="status"></div>
      <div class="sq-layout"><aside class="sq-shelves" aria-label="馆藏板块"></aside><div class="sq-main">
        <form class="sq-toolbar" role="search"><label class="sq-search"><span>检索馆藏</span><input type="search" name="q" placeholder="搜索标题、主题或任务" autocomplete="off"></label>
          <label><span>任务</span><select name="task" aria-label="按任务筛选"></select></label>
          <label><span>消化层次</span><select name="tier" aria-label="按消化层次筛选"></select></label>
          <label><span>原件格式</span><select name="format" aria-label="按原件格式筛选"></select></label></form>
        <div class="sq-result-head" aria-live="polite"></div><div class="sq-grid"></div><nav class="sq-pages" aria-label="馆藏分页"></nav>
      </div></div><details class="sq-legacy"><summary>夜间文档统计（项目工作文档，属过程与成果，不列入馆藏）</summary><div>${legacyHTML}</div></details>
      <p class="sq-footnote">石渠实行四级分层（精华导读 / 自有精编 / 正式文献 / 原始溯源）：每条均支持直接以 PDF 打开，原始抓取与网帖打印件保留在 objects/ 供随时回溯核实，相同内容按 SHA-256 幂等去重。</p>
    </section>`;
    const shell = host.querySelector(".sq-library"), $ = selector => shell.querySelector(selector);
    const stillHere = () => shell.isConnected && host.querySelector(".sq-library") === shell && !controller.signal.aborted;
    const api = async route => {
      const request = new AbortController(), abort = () => request.abort();
      controller.signal.addEventListener("abort", abort, { once: true });
      if (controller.signal.aborted) request.abort();
      const timeout = setTimeout(abort, 10000);
      try {
        const response = await fetch(route, { headers: { "X-CEO-Hub": "1" }, cache: "no-store", signal: request.signal });
        if (!response.ok) throw new Error("资料暂不可用");
        return await response.json();
      } finally { clearTimeout(timeout); controller.signal.removeEventListener("abort", abort); }
    };
    const fileUrl = item => item.url || (readableRef(item.ref) && state.canOpenFiles ? `${state.nasBase}/api/file?ref=${encodeURIComponent(item.ref)}` : "");
    const shelf = () => state.section === "全部" ? index.all : index.sections.get(state.section) || index.all;
    const selectOptions = (values, selected) => values.map(value => `<option${value === selected ? " selected" : ""}>${esc(value)}</option>`).join("");
    const sectionCount = section => {
      const list = section === "全部" ? index.all.items : (index.sections.get(section)?.items || []);
      return list.filter(item => matchTier(item, state.tier)).length;
    };
    function render() {
      if (!stillHere()) return;
      const sections = ["全部", ...index.sections.keys()];
      const tierItems = shelf().items.filter(item => matchTier(item, state.tier));
      const tasks = ["全部任务", ...new Set(tierItems.map(item => item.task))];
      const formats = ["全部格式", ...new Set(tierItems.map(item => item.format).filter(Boolean))];
      if (!tasks.includes(state.task)) state.task = "全部任务";
      if (!formats.includes(state.format)) state.format = "全部格式";
      $(".sq-summary").innerHTML = `<div><b>${index.curatedCount}</b><span>份精选主藏</span></div>${index.rawCount ? `<div><b>${index.rawCount}</b><span>份原始溯源</span></div>` : ""}<div><b>${sections.length - 1}</b><span>个板块</span></div><div><b>${index.all.tasks.size}</b><span>项任务</span></div><p>${state.loading ? "正在读取私人馆藏…" : state.catalogState === "ready" ? "馆藏目录已读取" : "部分目录尚未读取"}${state.updatedAt ? `<small>目录更新 ${esc(dayLabel(state.updatedAt))}</small>` : ""}</p>`;
      const notes = [];
      if (state.catalogState === "unavailable") notes.push("馆藏目录暂不可用，请稍后刷新。");
      if (state.catalogState === "nas-only") notes.push(`完整私人馆藏在天枢 NAS 中查看。${state.nasBase ? `<a href="${esc(state.nasBase)}/#agent:knowledge" target="_blank" rel="noopener noreferrer">打开 NAS 馆藏</a>` : "请先连接天枢 NAS。"}`);
      if (state.financeState === "unavailable") notes.push("交割单原件目录暂不可用，可稍后刷新。");
      $(".sq-notices").innerHTML = notes.map(note => `<p>${note}</p>`).join("");
      const focusedShelf = document.activeElement?.dataset.librarySection;
      $(".sq-shelves").innerHTML = `<h3>馆藏板块</h3>${sections.map(section => `<button type="button" data-library-section="${esc(section)}" aria-pressed="${section === state.section}"><span>${esc(section)}</span><b>${sectionCount(section)}</b></button>`).join("")}`;
      if (focusedShelf) $(`[data-library-section="${CSS.escape(focusedShelf)}"]`)?.focus({ preventScroll: true });
      $("select[name=task]").innerHTML = selectOptions(tasks, state.task);
      $("select[name=tier]").innerHTML = selectOptions(TIER_FILTERS, state.tier);
      $("select[name=format]").innerHTML = selectOptions(formats, state.format);
      renderResults();
    }
    function renderResults() {
      const results = filterItems(shelf().items, index.search, state);
      const per = window.matchMedia("(max-width: 600px)").matches ? 8 : 18, pages = Math.max(1, Math.ceil(results.length / per));
      state.page = Math.min(state.page, pages - 1);
      const tierHint = state.tier === "精选主藏" && index.rawCount ? ` · 原始溯源已折叠` : ` · ${state.tier}`;
      $(".sq-result-head").innerHTML = `<h3 tabindex="-1">${esc(state.section === "全部" ? "全部馆藏" : state.section)}</h3><span>${results.length} 份${esc(tierHint)}${state.q ? ` · “${esc(state.q)}”` : ""}</span>`;
      $(".sq-grid").innerHTML = results.slice(state.page * per, (state.page + 1) * per).map(item => {
        const url = fileUrl(item), shown = formatOf(item.ref) === "PDF" || item.url ? "PDF" : item.format;
        const format = FILE_TYPES.has(shown) ? shown : "文档", original = item.sourceRef && fileUrl({ ref: item.sourceRef });
        const tier = tierOf(item), tierLabel = TIER_LABELS[tier] || "正式文献";
        const ranking = item.rank ? `阅读 ${String(item.rank).padStart(2, "0")}${item.ranks.length > 1 ? ` · 原排名 ${item.ranks.join(" / ")}` : ""}` : item.rankStatus || "";
        const aliases = item.aliases || [];
        const cardCls = tier === "guide" ? " sq-guide" : tier === "digest" ? " sq-digest" : tier === "raw-source" ? " sq-raw" : "";
        return `<article class="sq-book${cardCls}"><div class="sq-book-top"><span class="sq-format" data-format="${esc(format)}">${esc(format)}</span><span class="sq-tier" data-tier="${esc(tier)}">${esc(tierLabel)}</span><span class="sq-topic">${esc(item.topic || item.section)}</span></div>
          ${ranking ? `<p class="sq-rank${item.rank ? "" : " sq-rank-pending"}">${esc(ranking)}</p>` : ""}
          <h4>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a>` : esc(item.title)}</h4>
          <p class="sq-task">${esc(item.task)}</p><div class="sq-book-meta">${[item.sourceRef ? `原件 ${item.format}` : "", sizeLabel(item.size), dayLabel(item.modifiedAt)].filter(Boolean).map(value => `<span>${esc(value)}</span>`).join("")}</div>
          ${aliases.length ? `<details class="sq-provenance"><summary>来源与别名 · ${aliases.length} 处</summary><ul>${aliases.map(alias => `<li>${esc(alias)}</li>`).join("")}</ul></details>` : ""}
          <div class="sq-book-bottom"><small>${esc(item.source || "来源资料")}${original ? ` · <a href="${esc(original)}" target="_blank" rel="noopener noreferrer">原件</a>` : ""}</small>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${tier === "guide" ? "阅读导读" : tier === "digest" ? "阅读精编" : "打开 PDF"}<span aria-hidden="true"> ↗</span></a>` : `<span class="sq-unlocated">${state.canOpenFiles ? "暂不可打开" : "在天枢 NAS 中打开"}</span>`}</div></article>`;
      }).join("") || `<div class="sq-empty"><b>${state.loading ? "正在整理馆藏入口" : "没有匹配的馆藏"}</b><p>${state.loading ? "文档将按板块和任务呈现。" : "可更换板块、层次筛选、任务或关键词。"}</p></div>`;
      $(".sq-pages").innerHTML = pages > 1 ? `<button type="button" data-library-page="${state.page - 1}" ${state.page === 0 ? "disabled" : ""}>上一页</button><span>第 ${state.page + 1} / ${pages} 页</span><button type="button" data-library-page="${state.page + 1}" ${state.page >= pages - 1 ? "disabled" : ""}>下一页</button>` : "";
    }
    shell.addEventListener("submit", event => event.preventDefault(), { signal: controller.signal });
    function search(event) {
      if (event.target.name !== "q" || event.isComposing || event.target.value.trim() === state.q) return;
      state.q = event.target.value.trim(); state.page = 0; renderResults();
    }
    shell.addEventListener("input", search, { signal: controller.signal });
    shell.addEventListener("compositionend", search, { signal: controller.signal });
    shell.addEventListener("change", event => {
      if (!["task", "format", "tier"].includes(event.target.name)) return;
      state[event.target.name] = event.target.value; state.page = 0;
      if (event.target.name === "tier") render(); else renderResults();
    }, { signal: controller.signal });
    shell.addEventListener("click", event => {
      const button = event.target.closest("button"); if (!button) return;
      if (button.hasAttribute("data-library-section")) { state.section = button.dataset.librarySection; state.task = "全部任务"; state.format = "全部格式"; state.page = 0; render(); }
      else if (button.hasAttribute("data-library-page")) { state.page = Math.max(0, Number(button.dataset.libraryPage) || 0); renderResults(); $(".sq-result-head h3").focus(); }
      else if (button.hasAttribute("data-library-refresh")) {
        mount(host, { dashboard, agent, legacyHTML });
        host.querySelector("[data-library-refresh]")?.focus({ preventScroll: true });
      }
    }, { signal: controller.signal });
    render();
    (async () => {
      let ping;
      try { ping = await api("/api/ping"); } catch (_) { ping = null; }
      if (!stillHere()) return;
      const nasMode = ping?.mode === "nas";
      state.nasBase = nasMode ? "" : safeUrl(ping?.nas || "").replace(/\/$/, "");
      state.canOpenFiles = nasMode || !!state.nasBase;
      const catalog = nasMode ? api(`/api/file?ref=${encodeURIComponent(CATALOG_REF)}`).then(document => {
        index = indexLibrary(index.all.items.concat(manifestItems(document))); state.updatedAt = document.generatedAt || ""; state.catalogState = "ready";
      }).catch(() => { state.catalogState = "unavailable"; }).finally(render) : Promise.resolve().then(() => { state.catalogState = "nas-only"; render(); });
      const finance = api("/api/freedom").then(document => {
        if (!document.ledger || !state.canOpenFiles) throw new Error("原件目录未就绪");
        index = indexLibrary(index.all.items.concat(financeItems(document.ledger, state.nasBase))); state.financeState = "ready";
      }).catch(() => { state.financeState = "unavailable"; }).finally(render);
      await Promise.allSettled([catalog, finance]);
      state.loading = false; render();
    })();
  }
  const apiExport = Object.freeze({ mount, _test: Object.freeze({ manifestItems, indexLibrary, filterItems, tierOf, matchTier }) });
  if (typeof window !== "undefined") {
  window.TianShuLibrary = apiExport;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = apiExport;
})();
