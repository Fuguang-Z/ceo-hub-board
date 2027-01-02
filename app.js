/* 天枢看板：读取 window.DASHBOARD（由 hub/build_site.py 生成），无框架、无外部依赖。 */
(() => {
  const D = window.DASHBOARD;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  if (!D) { document.querySelector("main").innerHTML = '<p class="empty">没有看板数据，请先运行 <code>python hub/build_site.py</code>。</p>'; return; }

  const ASHARE = "https://fuguang-z.github.io/ashare-market-state/";
  const PALETTE = ["#4f8cff", "#38bdf8", "#22c55e", "#f59e0b", "#a78bfa", "#f472b6", "#94a3b8", "#fb7185"];
  const proposals = D.proposals || [];
  const intelCards = D.agents.find((a) => a.id === "intel")?.list?.cards || [];
  const lingxiByCard = new Map();
  const lingxiIds = new Set();
  const hubPath = (ref) => ref.replace(/^hub:/, "");
  for (const p of proposals) {
    if (D.public || p.agentId !== "intel" || !p.source) continue;
    const matches = intelCards.filter((c) => (c.files || []).some((ref) => hubPath(ref) === hubPath(p.source)));
    if (matches.length !== 1) continue;
    const card = matches[0];
    if (!lingxiByCard.has(card)) lingxiByCard.set(card, []);
    lingxiByCard.get(card).push(p);
    lingxiIds.add(p.id);
  }
  const decisionsByProposal = new Map(D.decisions.filter((d) => d.proposal).map((d) => [d.proposal, d]));
  const proposalDecision = (p) => p.decision || decisionsByProposal.get(p.id);
  const isProposalPending = (p) => {
    if (p.delivery) return false;
    const decision = proposalDecision(p);
    return decision ? decision.status === "pending" : p.status === "proposed";
  };
  const landedIds = new Set(proposals.filter((p) => lingxiIds.has(p.id) && p.delivery).map((p) => p.id));
  const queueDecisions = D.decisions.filter((d) => !landedIds.has(d.proposal));
  const pendingDecisions = queueDecisions.filter((d) => d.status === "pending");
  const lingxiPending = proposals.filter((p) => lingxiIds.has(p.id) && isProposalPending(p)).length;
  const todoTickets = D.tickets.filter((t) => !D.decisions.some((d) => d.status === "pending" && d.key && d.key === t.key));
  const hhmm = (iso) => esc(String(iso || "").slice(11, 16));

  // ── 顶栏 ──
  const active = D.agents.filter((a) => !a.paused);  // D53：封存的不算在岗
  const online = active.filter((a) => a.status !== "idle" && !a.stale).length;
  $("#online").innerHTML = `<span class="dot">●</span> ${online}/${active.length} Agent 在岗`;
  $("#updated").textContent = `更新 ${D.generatedAt.slice(5, 16).replace("T", " ")}${D.public ? " · 公开版" : ""}`;

  const agentTabs = D.agents.map((a) => ({
    id: "agent:" + a.id,
    label: a.name.replace(/ ?Agent/, "").split("·")[0].trim(),
    fullLabel: a.name,
    paused: a.paused,
    badge: a.id === "intel" ? lingxiPending : 0,
  }));
  if (!D.public) {
    const zaowuTab = { id: "render3d", label: "造物", fullLabel: "造物 · 3D 智能建模渲染工坊" };
    const knowledgeIdx = agentTabs.findIndex((t) => t.id === "agent:knowledge" || t.label === "石渠");
    if (knowledgeIdx >= 0) agentTabs.splice(knowledgeIdx, 0, zaowuTab);
    else agentTabs.push(zaowuTab);
  }
  const queueCount = pendingDecisions.length + todoTickets.length + (D.todos || []).length;
  const tabs = [{ id: "overview", label: "总览" },
    ...(D.public ? [] : [{ id: "qiming", label: "启明", fullLabel: "启明 · 伴生进化（主动建议与待办拍板）", badge: queueCount }]),
    { id: "cmd", label: "指令", fullLabel: D.public ? "指令" : "指令 · 全域指挥与留言协同" },
    { id: "changes", label: "脉络", fullLabel: "脉络 · 接续与变更", badge: (D.changes?.open || []).length },
    { id: "audit", label: "勘合", badge: D.audit?._split ? (D.audit.badgeCount || 0) : (D.audit?.entries || []).filter(e => !e.workflow?.eligibleForCard || e.workflow?.card?.state !== "stored").length },
    ...(D.public ? [{ id: "queue", label: "待办", badge: queueCount }] : []),
    { id: "annual", label: "轻体" },
    ...(D.public ? [] : [{ id: "freedom", label: "扶摇", fullLabel: "扶摇 · 自由" }]),  // 扶摇 · 自由（10-29）：个人财务，公开看板不出现
    ...agentTabs];
  // 顶部导航只显示古名；完整职能名称保留在悬停提示和无障碍名称中。
  const panelId = tab => tab.startsWith("agent:") ? "view-agent" : "view-" + tab;
  const tabBar = $("#tabs");
  tabBar.innerHTML = tabs.map((t, index) => {
    const fullLabel = t.fullLabel || t.label;
    return `<button type="button" role="tab" id="main-tab-${index}" data-tab="${esc(t.id)}" aria-controls="${panelId(t.id)}" aria-selected="false" tabindex="-1" aria-label="${esc(fullLabel)}" title="${esc(fullLabel + (t.paused ? "（已封存，暂停推进）" : ""))}"${t.paused ? ' class="paused"' : ""}>${esc(t.label)}${t.badge ? `<span class="badge">${t.badge}</span>` : ""}</button>`;
  }).join("");
  const buttons = Array.from(document.querySelectorAll("#tabs button"));
  for (const b of buttons) {
    const panel = $("#" + panelId(b.dataset.tab));
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", b.id);
    panel.tabIndex = 0;
  }
  tabBar.addEventListener("click", (e) => { const b = e.target.closest("[role=tab]"); if (b) go(b.dataset.tab); });

  // 手机端「全部频道」快捷网格抽屉（桌面端隐藏，解决 18 个频道横滑翻找不便）
  const drawerBtn = $("#tabs-drawer-btn");
  const drawerEl = $("#tabs-drawer");
  const setDrawerOpen = (open) => {
    if (!drawerBtn || !drawerEl) return;
    drawerEl.hidden = !open;
    drawerBtn.setAttribute("aria-expanded", String(!!open));
    drawerBtn.setAttribute("aria-label", open ? "收起全部频道" : "展开全部频道");
  };
  const centerActiveTab = () => {
    if (!tabBar || !currentTab) return;
    const activeBtn = buttons.find((b) => b.dataset.tab === currentTab);
    if (!activeBtn || tabBar.scrollWidth <= tabBar.clientWidth) return;
    const tr = typeof tabBar.getBoundingClientRect === "function" ? tabBar.getBoundingClientRect() : null;
    const br = typeof activeBtn.getBoundingClientRect === "function" ? activeBtn.getBoundingClientRect() : null;
    if (tr && br && tr.width > 0) {
      tabBar.scrollLeft = Math.max(0, tabBar.scrollLeft + (br.left - tr.left) - (tr.width - br.width) / 2);
    }
  };
  if (drawerEl) {
    drawerEl.innerHTML = `<div class="tabs-drawer-grid">${tabs.map((t) => {
      const fullLabel = t.fullLabel || t.label;
      return `<button type="button" class="tabs-drawer-item${t.paused ? " paused" : ""}" data-tab="${esc(t.id)}" aria-label="${esc(fullLabel)}"><span>${esc(t.label)}</span>${t.badge ? `<span class="badge">${esc(t.badge)}</span>` : ""}</button>`;
    }).join("")}</div>`;
    drawerEl.addEventListener("click", (e) => {
      const b = e.target?.closest?.("button[data-tab]");
      if (!b) return;
      const targetTab = b.dataset.tab;
      setDrawerOpen(false);
      go(targetTab, true);
    });
  }
  if (drawerBtn && drawerEl) {
    drawerBtn.addEventListener("click", () => setDrawerOpen(drawerEl.hidden));
    document.addEventListener("click", (e) => {
      if (drawerEl.hidden) return;
      const target = e.target;
      if (drawerBtn.contains?.(target) || drawerEl.contains?.(target)) return;
      setDrawerOpen(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !drawerEl.hidden) {
        setDrawerOpen(false);
        if (typeof drawerBtn.focus === "function") drawerBtn.focus();
      }
    });
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    let resizeRaf = 0;
    const onViewportChange = () => {
      if (typeof window.innerWidth === "number" && window.innerWidth > 640 && drawerEl && !drawerEl.hidden) {
        setDrawerOpen(false);
      }
      if (typeof requestAnimationFrame === "function") {
        if (resizeRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; centerActiveTab(); });
      } else {
        centerActiveTab();
      }
    };
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("orientationchange", onViewportChange);
  }
  tabBar.addEventListener("keydown", (e) => {
    const index = buttons.indexOf(e.target);
    if (index < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    const last = buttons.length - 1;
    let next;
    switch (e.key) {
      case "ArrowLeft": next = index ? index - 1 : last; break;
      case "ArrowRight": next = index === last ? 0 : index + 1; break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      default: return;
    }
    e.preventDefault();
    go(buttons[next].dataset.tab);
    buttons[next].focus();
  });

  // Templates in the page declare the dependency order. Each shared script/style executes once.
  const scripts = new Map();
  const scriptEls = new Map();
  const styles = new Map();
  const groupReady = new Set();
  function resetScript(src) {
    scripts.delete(src);
    const el = scriptEls.get(src);
    if (el) {
      try { el.remove(); } catch (_) {}
      scriptEls.delete(src);
    }
  }
  function loadScript(src) {
    if (!scripts.has(src)) {
      const request = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        scriptEls.set(src, script);
        script.onload = resolve;
        script.onerror = () => { resetScript(src); reject(new Error("script load failed")); };
        document.head.append(script);
      });
      scripts.set(src, request.catch(error => { resetScript(src); throw error; }));
    }
    return scripts.get(src);
  }
  function loadStyle(href) {
    if (!document.head || typeof document.createElement !== "function") return Promise.resolve();
    if (!styles.has(href)) {
      const request = new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        link.onload = resolve;
        link.onerror = () => { link.remove(); reject(new Error("style load failed")); };
        document.head.append(link);
      });
      styles.set(href, request.catch(error => { styles.delete(href); throw error; }));
    }
    return styles.get(href);
  }
  const tplAssets = (id, selector) => {
    const tpl = $("#" + id);
    if (!tpl?.content || typeof tpl.content.querySelectorAll !== "function") return [];
    return [...tpl.content.querySelectorAll(selector)];
  };
  function loadStyles(groups) {
    const tasks = [];
    for (const group of groups) {
      for (const link of tplAssets(group + "-styles", "link[rel=stylesheet][href]")) {
        const href = link.getAttribute("href");
        if (href) tasks.push(loadStyle(href));
      }
    }
    return tasks.length ? Promise.all(tasks) : Promise.resolve();
  }
  async function loadGroupScripts(group) {
    for (const asset of tplAssets(group + "-scripts", "script[src]")) {
      if (!D.public && asset.hasAttribute("data-optional")) continue;
      try { await loadScript(asset.getAttribute("src")); }
      catch (error) { if (!asset.hasAttribute("data-optional")) throw error; }
    }
  }
  function resetGroupScripts(group) {
    groupReady.delete(group);
    for (const asset of tplAssets(group + "-scripts", "script[src]")) {
      const src = asset.getAttribute("src");
      if (src) resetScript(src);
    }
  }
  function isGroupReady(group, globalName) {
    if (globalName && !window[globalName]) return false;
    return groupReady.has(group) || !tplAssets(group + "-styles", "link[rel=stylesheet][href]").length;
  }
  async function ensureGroup(group, globalName) {
    if (isGroupReady(group, globalName)) return;
    warmScripts([group], "preload");
    await loadStyles([group]);
    if (!globalName || !window[globalName]) {
      await loadGroupScripts(group);
    }
    if (globalName && !window[globalName]) {
      resetGroupScripts(group);
      throw new Error(`${group} global missing`);
    }
    groupReady.add(group);
  }
  async function ensureSplitData(section, globalName, hashName, defaultFallback) {
    const current = D[section];
    if (!current?._split) return current;
    const expectedHash = current._hash || "";
    const primary = current._shard || defaultFallback;
    const fallback = current._fallback || defaultFallback;
    const loadFrom = async (src) => {
      delete window[globalName];
      delete window[hashName];
      await loadScript(src);
      if (!window[globalName]) {
        resetScript(src);
        throw new Error(`${section} data missing`);
      }
      if (expectedHash && window[hashName] !== expectedHash) {
        delete window[globalName];
        delete window[hashName];
        resetScript(src);
        throw new Error(`${section} version mismatch`);
      }
      D[section] = window[globalName];
      return D[section];
    };
    try {
      return await loadFrom(primary);
    } catch (err) {
      if (fallback && fallback !== primary) {
        return await loadFrom(fallback);
      }
      throw err;
    }
  }
  const ensureAuditData = () => ensureSplitData("audit", "DASHBOARD_AUDIT", "DASHBOARD_AUDIT_HASH", "data/dashboard-audit.js");
  const ensureChangesData = () => ensureSplitData("changes", "DASHBOARD_CHANGES", "DASHBOARD_CHANGES_HASH", "data/dashboard-changes.js");
  const pageLoads = new Set();
  const prefetched = new Set();
  function warmHref(href, asType, rel = "preload") {
    if (!href || !document.head || typeof document.createElement !== "function") return;
    if ((asType === "script" && scripts.has(href)) || (asType === "style" && styles.has(href)) || prefetched.has(href)) return;
    prefetched.add(href);
    try {
      const link = document.createElement("link");
      link.rel = rel;
      link.as = asType;
      link.href = href;
      document.head.append(link);
    } catch (_) {}
  }
  function warmScripts(groups, rel = "preload") {
    if (!document.head || typeof document.createElement !== "function") return;
    for (const group of groups) {
      for (const asset of tplAssets(group + "-styles", "link[rel=stylesheet][href]")) {
        warmHref(asset.getAttribute("href"), "style", rel);
      }
      for (const asset of tplAssets(group + "-scripts", "script[src]")) {
        if (!D.public && asset.hasAttribute("data-optional")) continue;
        warmHref(asset.getAttribute("src"), "script", rel);
      }
    }
  }
  async function loadPage(tab, panel) {
    if (pageLoads.has(tab) || (tab === "annual" && window.CEO_ANNUAL_TRADING && groupReady.has("annual"))) return;
    pageLoads.add(tab);
    const groups = tab === "freedom" ? ["annual", "freedom"] : ["annual"];
    warmScripts(groups, "preload");
    panel.innerHTML = '<p class="empty" role="status" data-loading-placeholder>正在加载页面…</p>';
    try {
      // 先完成样式加载再执行会自动渲染的脚本，避免无样式闪烁、图表量错宽度及失败后重试被全局状态短路。
      await loadStyles(groups);
      for (const group of groups) {
        const tpl = $("#" + group + "-scripts");
        if (!tpl) continue;
        for (const asset of tpl.content.querySelectorAll("script[src]")) {
          if (!D.public && asset.hasAttribute("data-optional")) continue;
          try { await loadScript(asset.getAttribute("src")); }
          catch (error) { if (!asset.hasAttribute("data-optional")) throw error; }
        }
        if (group === "annual" && !window.CEO_ANNUAL_TRADING) {
          resetGroupScripts("annual");
          throw new Error("annual init missing");
        }
        if (group === "freedom" && tab === "freedom" && panel.innerHTML.includes("data-loading-placeholder")) {
          resetGroupScripts("freedom");
          throw new Error("freedom init missing");
        }
        groupReady.add(group);
      }
    } catch {
      pageLoads.delete(tab);
      panel.innerHTML = '<p class="empty" role="alert">页面加载失败。 <button type="button" class="ts-head-btn" data-retry-page>重新加载</button></p>';
    }
  }
  $("#tabs")?.addEventListener("pointerenter", (e) => {
    const t = e.target?.closest?.("button[data-tab]")?.dataset?.tab;
    if (t === "annual") warmScripts(["annual"], "preload");
    else if (t === "freedom") warmScripts(["annual", "freedom"], "preload");
    else if (t === "audit") { warmScripts(["audit"], "preload"); if (D.audit?._split) warmHref(D.audit._shard || "data/dashboard-audit.js", "script", "preload"); }
    else if (t === "changes") { if (D.changes?._split) warmHref(D.changes._shard || "data/dashboard-changes.js", "script", "preload"); }
    else if (t === "qiming" || t === "cmd" || t === "render3d") warmScripts([t], "preload");
    else if (t === "agent:invest") warmScripts(["invest"], "preload");
    else if (t === "agent:knowledge") warmScripts(["knowledge"], "preload");
  }, true);
  let currentTab;
  let lastCmdQuery;
  let pendingQimingSub = "";
  let navGen = 0;
  function go(rawTab, focusPanel = false) {
    const qIdx = String(rawTab || "").indexOf("?");
    let tab = qIdx >= 0 ? rawTab.slice(0, qIdx) : rawTab;
    const queryStr = qIdx >= 0 ? rawTab.slice(qIdx + 1) : "";
    let targetSub = "";
    if (tab === "outputs") {
      tab = "changes";
      history.replaceState(null, "", "#changes");
    }
    if (!D.public && tab === "queue") {
      tab = "qiming";
      pendingQimingSub = "queue";
    } else if (tab === "qiming" && queryStr) {
      const sp = new URLSearchParams(queryStr);
      if (sp.get("sub")) pendingQimingSub = sp.get("sub");
    }
    if (tab === "fleet") {
      tab = "cmd";
      targetSub = "fleet";
    }
    const index = tabs.findIndex(t => t.id === tab);
    if (index < 0) return;
    const panel = $("#" + panelId(tab));
    if (currentTab === tab && !queryStr && !targetSub && !(tab === "qiming" && pendingQimingSub)) { if (focusPanel) panel.focus(); return; }
    currentTab = tab;
    navGen += 1;
    if (tab !== "agent:invest") window.Guanlan?.unmount();
    if (tab !== "cmd") window.TianShuFleet?.unmount();
    if (tab !== "render3d") window.unmountRender3D?.();
    buttons.forEach((b, i) => {
      b.setAttribute("aria-selected", i === index);
      b.tabIndex = i === index ? 0 : -1;
    });
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(centerActiveTab);
    else centerActiveTab();
    if (drawerEl && typeof drawerEl.querySelectorAll === "function") {
      drawerEl.querySelectorAll("button[data-tab]").forEach((b) => {
        if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
        else b.removeAttribute?.("aria-current");
      });
      setDrawerOpen(false);
    }
    document.querySelectorAll(".view").forEach(v => {
      const hidden = v !== panel;
      if (v.hidden !== hidden) v.hidden = hidden;
    });
    panel.setAttribute("aria-labelledby", "main-tab-" + index);
    window.TianShuScenes?.show(tab, !!D.agents.find((a) => `agent:${a.id}` === tab)?.paused);
    if (tab.startsWith("agent:")) renderAgent(tab.slice(6), queryStr || undefined);
    if (tab === "changes") renderChanges();
    if (tab === "audit") renderAudit();
    if (tab === "qiming") renderQiming();
    if (tab === "annual" || tab === "freedom") loadPage(tab, panel);
    if (tab === "cmd") renderCmd(queryStr || targetSub || undefined);
    if (tab === "render3d") renderRender3DTab();
    if (focusPanel) panel.focus();
    try { localStorage.setItem("ceo-hub-tab", tab); } catch (_) {}
    const nextHash = queryStr && (tab === "cmd" || tab === "agent:invest") ? `${tab}?${queryStr}` : tab;
    if (routeFromHash() !== nextHash) history.replaceState(null, "", "#" + encodeURI(nextHash));
  }

  const headLogo = (key) => window.TianShuScenes?.logo ? window.TianShuScenes.logo(key) : `<div class="ts-head-logo" data-logo="${esc(key)}" aria-hidden="true"></div>`;

  // ── 启明 · 伴生进化（D68，仅私有天枢挂载）──
  let qimingMounted = false;
  function renderQiming() {
    const host = $("#view-qiming");
    if (!host) return;
    if (isGroupReady("qiming", "TianShuQiming")) {
      qimingMounted = true;
      window.TianShuQiming.mount(host, { publicView: D.public });
      if (pendingQimingSub) {
        const sub = pendingQimingSub;
        pendingQimingSub = "";
        window.TianShuQiming.selectSub?.(sub);
      }
      return;
    }
    const qmHead = `<header class="ts-page-head qm-head"><div class="ts-head-main">${headLogo("qiming")}<div class="ts-head-copy"><div class="ts-head-title"><h2>启明 <span>· 伴生进化</span></h2></div><p class="ts-head-desc">主导 Agent 主动建议、待办拍板、保密个人画像、长期记忆与无损交接舱</p></div></div></header>`;
    if (!window.TianShuQiming && !tplAssets("qiming-scripts", "script[src]").length) {
      host.innerHTML = `${qmHead}<article class="panel"><p class="empty" role="alert">启明模块未加载，请刷新页面后重试。</p></article>`;
      return;
    }
    const gen = navGen;
    host.innerHTML = `${qmHead}<article class="panel"><p class="empty" role="status">正在加载启明模块…</p></article>`;
    ensureGroup("qiming", "TianShuQiming").then(() => {
      if (gen !== navGen || currentTab !== "qiming") return;
      qimingMounted = true;
      window.TianShuQiming.mount(host, { publicView: D.public });
      if (pendingQimingSub) {
        const sub = pendingQimingSub;
        pendingQimingSub = "";
        window.TianShuQiming.selectSub?.(sub);
      }
    }).catch(() => {
      if (gen !== navGen || currentTab !== "qiming") return;
      host.innerHTML = `${qmHead}<article class="panel"><p class="empty" role="alert">启明模块加载失败。 <button type="button" class="ts-head-btn" data-retry-tab="qiming">重新加载</button></p></article>`;
    });
  }

  // ── 勘合：只读呈现交叉审核、两轮上限与实际入库卡片。 ──
  function renderAudit() {
    const host = $("#view-audit");
    if (!host) return;
    const opts = { canOpenFiles: !D.public && /^(127\.0\.0\.1|localhost|100\.\d+\.\d+\.\d+)$/.test(location.hostname) };
    if (isGroupReady("audit", "TianShuAudit") && !D.audit?._split) {
      window.TianShuAudit.mount(host, D.audit, opts);
      return;
    }
    const auditHead = `<header class="ts-page-head audit-head"><div class="ts-head-main">${headLogo("audit")}<div class="ts-head-copy"><div class="ts-head-title"><h2>勘合 <span>· 技能库</span></h2></div><p class="ts-head-desc">电脑、Agent、天枢与 Git 设置的交叉审核链与已落盘技能卡片</p></div></div></header>`;
    if (!window.TianShuAudit && !tplAssets("audit-scripts", "script[src]").length) {
      host.innerHTML = `${auditHead}<article class="panel"><p class="empty" role="alert">勘合界面未加载，请刷新页面后重试。</p></article>`;
      return;
    }
    const gen = navGen;
    host.innerHTML = `${auditHead}<article class="panel"><p class="empty" role="status">正在加载勘合记录…</p></article>`;
    Promise.all([ensureGroup("audit", "TianShuAudit"), ensureAuditData()]).then(() => {
      if (gen !== navGen || currentTab !== "audit") return;
      window.TianShuAudit.mount(host, D.audit, opts);
    }).catch(() => {
      if (gen !== navGen || currentTab !== "audit") return;
      host.innerHTML = `${auditHead}<article class="panel"><p class="empty" role="alert">勘合数据加载失败。 <button type="button" class="ts-head-btn" data-retry-tab="audit">重新加载</button></p></article>`;
    });
  }

  // ── 指令 / 造物按需加载 ──
  function renderCmd(sub) {
    lastCmdQuery = sub;
    if (isGroupReady("cmd", "TianShuCmd")) {
      window.TianShuCmd.activate(sub);
      return;
    }
    const host = $("#view-cmd");
    if (!host || (!window.TianShuCmd && !tplAssets("cmd-scripts", "script[src]").length)) return;
    const gen = navGen;
    window.__tsCmdManaged = true;
    host.innerHTML = '<article class="panel"><p class="empty" role="status">正在加载指挥台…</p></article>';
    ensureGroup("cmd", "TianShuCmd").then(() => {
      if (gen !== navGen || currentTab !== "cmd") return;
      window.TianShuCmd.activate(lastCmdQuery);
    }).catch(() => {
      if (gen !== navGen || currentTab !== "cmd") return;
      host.innerHTML = '<article class="panel"><p class="empty" role="alert">指挥台加载失败。 <button type="button" class="ts-head-btn" data-retry-tab="cmd">重新加载</button></p></article>';
    });
  }
  function renderRender3DTab() {
    if (isGroupReady("render3d", "renderRender3D")) {
      window.renderRender3D();
      return;
    }
    const host = $("#view-render3d");
    if (!host || (!window.renderRender3D && !tplAssets("render3d-scripts", "script[src]").length)) return;
    const gen = navGen;
    host.innerHTML = '<article class="panel"><p class="empty" role="status">正在加载造物 3D 工坊…</p></article>';
    ensureGroup("render3d", "renderRender3D").then(() => {
      if (gen !== navGen || currentTab !== "render3d") return;
      window.renderRender3D();
    }).catch(() => {
      if (gen !== navGen || currentTab !== "render3d") return;
      host.innerHTML = '<article class="panel"><p class="empty" role="alert">造物模块加载失败。 <button type="button" class="ts-head-btn" data-retry-tab="render3d">重新加载</button></p></article>';
    });
  }

  // 私有工作台空闲期轻量同步启明待看建议角标，避免首屏加载完整 qiming.js（57KB）。
  if (!D.public && /^(127\.0\.0\.1|localhost|100\.\d+\.\d+\.\d+)$/.test(location.hostname || "") && typeof fetch === "function") {
    const warmQimingBadge = () => {
      if (qimingMounted) return;
      fetch("/api/agi/overview", { headers: { "X-CEO-Hub": "1" } })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || qimingMounted) return;
          const n = (Number(data.stats?.advisoriesNew) || 0) + queueCount;
          const btn = document.querySelector('#tabs button[data-tab="qiming"]');
          if (!btn) return;
          let badge = btn.querySelector(".badge");
          if (n > 0) {
            if (!badge) {
              badge = document.createElement("span");
              badge.className = "badge";
              btn.appendChild(badge);
            }
            badge.textContent = String(n);
          } else if (badge) {
            badge.remove();
          }
        })
        .catch(() => {});
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(warmQimingBadge, { timeout: 1500 });
    else if (typeof setTimeout === "function") setTimeout(warmQimingBadge, 600);
  }

  // ── 总览：组织拓扑 ──
  const p = Math.max(0, D.founder.pending - proposals.filter((p) =>
    landedIds.has(p.id) && proposalDecision(p)?.status === "pending").length);
  $("#founder").innerHTML = `<div class="avatar">我</div>
    <div class="who"><b>${esc(D.founder.name)}</b><small>只看汇报 · 做决策 · 开拓新板块</small></div>
    <a class="pending ${p ? "" : "zero"}" href="#queue" data-go="queue">${p ? `待你拍板 ${p} 件` : "无需拍板"}</a>`;
  $("#ceo").innerHTML = `<div class="row"><div class="ring"></div>
      <div><b>${esc(D.ceo.name === "CEO Agent" ? "天枢" : D.ceo.name)}</b><small style="display:block">${esc(D.ceo.role)}</small></div></div>
    <div class="stats"><span>日报 <b>${esc(D.ceo.reportsIn)}/${esc(D.ceo.agentsTotal)}</b></span>
      <span>自动修复 <b>${esc(D.ceo.autoFixed)}</b></span><span>在办工单 <b>${esc(D.ceo.ticketsOpen)}</b></span>
      <span>汇总 <b>${esc(D.ceo.schedule)}</b></span></div>`;

  // 扶摇 · 自由（10-29 发起人：排在各分支第一个、论文之前）：个人财务只在本页签内现取，卡片不带任何金额；公开看板不出现
  const freedomCard = D.public ? "" : `<a class="card fy-card" href="#freedom" data-go="freedom">
      <div class="hd"><span class="status ok"></span>扶摇 · 自由</div>
      <div class="big">收入 · 交易</div>
      <div class="sub">工资与收入 · 股票</div>
      <ul><li><span>工资与收入</span><b>工资表 · 收入分析</b></li><li><span>股票</span><b>交易 · 资金 · 交割单 · 历史</b></li></ul>
      <div class="sched"><span>来自 收入明细原表 · NAS 私有</span></div>
    </a>`;
  $("#agents").innerHTML = freedomCard + D.agents.map((a) => {
    const n = { P0: 0, P1: 0, P2: 0 };
    a.issues.forEach((i) => n[i.level]++);
    const main = a.kpis[0];
    const items = a.items.slice(0, 3).map((it) =>
      `<li><span>${esc(it.label)}</span><b>${esc(it.value)}</b></li>`).join("");
    return `<a class="card${a.paused ? " paused" : ""}" href="#agent:${esc(encodeURIComponent(a.id))}" data-go="agent:${esc(a.id)}">
      <div class="hd"><span class="status ${esc(a.paused ? "idle" : a.status)}"></span>${esc(a.name)}${a.paused ? ' <span class="stale">封存</span>' : a.stale ? ' <span class="stale">旧日报</span>' : ""}</div>
      ${a.paused ? "" : `<div class="big">${esc(main ? main.value : "—")}</div>`}
      <div class="sub" title="${esc(a.headline)}">${esc(main && !a.paused ? main.label + " · " : "")}${esc(a.domain)}</div>
      <ul>${items}</ul>
      <div class="sched"><span>${a.source ? `来自 ${esc(a.source)}` : `日报 ${esc(a.schedule)}`} · ${esc(a.owner)}</span>
        <span class="chips">${a.paused ? "" : ["P0", "P1", "P2"].filter((l) => n[l]).map((l) => `<span class="chip ${l}">${l} ${n[l]}</span>`).join("")}</span></div>
    </a>`;
  }).join("");

  document.addEventListener("click", e => {
    if (e.defaultPrevented || e.button > 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest("a[data-go]");
    if (link) { e.preventDefault(); go(link.dataset.go, true); return; }
    const trigger = e.target.closest("[data-go]");
    if (trigger) { go(trigger.dataset.go, true); return; }
    if (e.target.closest("[data-retry-page]") && (currentTab === "annual" || currentTab === "freedom")) {
      const panel = $("#" + panelId(currentTab));
      panel.focus();
      loadPage(currentTab, panel);
      return;
    }
    const retryTabBtn = e.target.closest("[data-retry-tab]");
    if (retryTabBtn) {
      navGen += 1;
      const rt = retryTabBtn.dataset.retryTab;
      if (rt === "audit") renderAudit();
      else if (rt === "changes") renderChanges();
      else if (rt === "qiming") renderQiming();
      else if (rt === "cmd") renderCmd(lastCmdQuery);
      else if (rt === "render3d") renderRender3DTab();
      else if (rt === "invest" || rt === "knowledge") renderAgent(rt);
    }
  });
  document.addEventListener("keydown", (e) => { if (!e.isComposing && e.keyCode !== 229 && e.key === "Enter" && e.target.dataset?.go) go(e.target.dataset.go, true); });

  // ── 总览：队列 / 日志 / 工作量 / 简报 ──
  // 文件引用 → 可读位置 + 打开/定位按钮（按钮在天枢（本机）里才可用，见 workbench.js）
  const prettyRef = (r) => {
    const [k, ...rest] = String(r).split(":"); const v = rest.join(":");
    const [head, ...tail] = v.split("/");
    const name = { out: "成果同步区", proj: "项目", hub: "天枢", abs: "本机" }[k] || k;
    return k === "abs" ? v : `${name} › ${head}${tail.length ? " › " + tail.join("/") : ""}`;
  };
  window.filesHtml = (files) => (files && files.length) ? `<div class="files">${files.map((r) =>
    `<span class="fref" data-ref="${esc(r)}"><code title="${esc(r)}">${esc(prettyRef(r))}</code>
      <button class="fbtn" data-act="open" data-ref="${esc(r)}">打开</button><button class="fbtn" data-act="reveal" data-ref="${esc(r)}">定位</button></span>`).join("")}</div>` : "";
  const decisionRow = (d) => `<div class="q"><span class="id">${esc(d.id)}</span>
    <div class="t">${esc(d.title)}<small>${esc(d.from)} · ${esc(d.reason)}${d.status !== "pending" ? ` · 已${d.status === "decided" ? "拍板" : "驳回"}：${esc(d.decision)}` : ""}</small>
    ${d.detail && d.status === "pending" ? `<small class="detail">${esc(d.detail)}</small>` : ""}${filesHtml(d.files)}</div></div>`;
  const ticketRow = (t) => `<div class="q"><span class="chip ${esc(t.level)}">${esc(t.level)}</span>
    <div class="t">${esc(t.title)}<small>派给 ${esc(t.owner)} · 第 ${esc(t.days)} 天${t.days >= 2 ? "（明天起可能上报你）" : ""}</small>
    ${t.detail ? `<small class="detail">${esc(t.detail)}</small>` : ""}${filesHtml(t.files)}</div></div>`;
  const todoRows = [
    ...pendingDecisions.map((d) => ({ tag: d.kind === "suggestion" ? "建议" : "拍板", cls: d.kind === "suggestion" ? "P1" : "P0",
      title: `${d.id} ${d.title}`, where: d.reason, detail: d.detail, files: d.files })),
    ...(D.todos || []).map((t) => ({ tag: "待处理", cls: "P1", title: t.title, where: `${t.from}${t.where ? ` · ${t.where}` : ""}`, files: t.files })),
    ...todoTickets.map((t) => ({ tag: t.level, cls: t.level, title: t.title, where: `派给 ${t.owner} · 第 ${t.days} 天${t.days >= 2 ? "（明天起可能上报你）" : ""}`, detail: t.detail, files: t.files })),
  ];
  const todoRowHtml = (r) => `<div class="q"><span class="chip ${esc(r.cls)}">${esc(r.tag)}</span>
    <div class="t">${esc(r.title)}<small>${esc(r.where || "")}</small>${r.detail ? `<small class="detail">${esc(r.detail)}</small>` : ""}${filesHtml(r.files)}</div></div>`;
  const ovQueueEl = $("#ov-queue");
  const ovQueueHead = ovQueueEl?.previousElementSibling;
  const renderOvQueue = (liveRows = []) => {
    const combined = [...liveRows, ...todoRows];
    if (ovQueueHead && ovQueueHead.tagName === "H3") {
      ovQueueHead.innerHTML = `待你拍板 / 在办工单${combined.length ? ` <small>${combined.length} 项</small>` : ""}`;
    }
    const listHtml = combined.map((r) => r.href
      ? `<div class="q q-live"><span class="chip ${esc(r.cls)}">${esc(r.tag)}</span>
          <div class="t"><a class="q-link" href="${esc(r.href)}" data-go="${esc(r.go || "cmd")}">${esc(r.title)}</a><small>${esc(r.where || "")}</small></div></div>`
      : todoRowHtml(r)).join("");
    const actionsHtml = D.public ? "" : `<div class="ov-queue-actions">
      <a class="ov-qbtn primary" href="#cmd" data-go="cmd">前往 24h 天枢主脑发指令</a>
      <a class="ov-qbtn" href="#queue" data-go="queue">查看全部待办${todoRows.length ? `（${todoRows.length}）` : ""}</a>
    </div>`;
    const listBody = `<div class="ov-queue-list">${listHtml || '<p class="empty">当前没有待拍板或待处理事项。</p>'}</div>`;
    ovQueueEl.innerHTML = listBody + actionsHtml;
  };
  renderOvQueue();

  $("#ov-log").innerHTML = D.log.slice(0, 40).map((r) => `<li class="${esc(r.level)}"><time>${hhmm(r.t)}</time>
    <span class="actor" title="${esc(r.machine || "")}">${esc(r.actor)}</span><span class="ev">${esc(r.event)}${r.detail ? `<small>${esc(r.detail)}</small>` : ""}</span></li>`).join("")
    || '<li class="empty">暂无日志</li>';

  const W = D.workload, colors = {};
  W.actors.forEach((a, i) => (colors[a] = PALETTE[i % PALETTE.length]));
  const max = Math.max(1, ...W.days.map((d) => Object.values(W.matrix[d] || {}).reduce((s, v) => s + v, 0)));
  $("#ov-work").innerHTML = `<div class="bars">${W.days.map((d) => {
      const m = W.matrix[d] || {};
      const tot = Object.values(m).reduce((s, v) => s + v, 0);
      return `<div class="bar" title="${esc(d)}：${esc(tot)} 条">${W.actors.filter((a) => m[a]).map((a) =>
        `<i style="height:${(m[a] / max) * 140}px;background:${colors[a]}" title="${esc(a)} ${esc(m[a])}"></i>`).join("")}</div>`;
    }).join("")}</div>
    <div class="axis"><span>${esc(W.days[0].slice(5))}</span><span>${esc(W.days.at(-1).slice(5))}</span></div>
    <div class="legend">${W.actors.map((a) => `<span style="--c:${colors[a]}">${esc(a)}</span>`).join("")}</div>`;

  if (!D.public && /^(127\.0\.0\.1|localhost|100\.\d+\.\d+\.\d+|.*\.ts\.net)$/.test(location.hostname)) {
    const CMD_FAIL_RE = /^（(?:DeepSeek (?:返回 \d+|返回空结果|暂时连不上)|NAS 上还没有配置 DeepSeek 密钥)/;
    fetch("/api/cmd?active_only=1", { headers: { "X-CEO-Hub": "1" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const items = Array.isArray(j?.items) ? j.items : [];
        const live = [];
        for (const c of items) {
          if (!c || c.status === "done") continue;
          const last = Array.isArray(c.replies) && c.replies.length ? c.replies[c.replies.length - 1] : null;
          const isFailed = c.status === "failed" || Boolean(last && (last.failed === true || CMD_FAIL_RE.test(String(last.text || ""))));
          if (isFailed) {
            live.push({
              tag: "指令失败",
              cls: "P0",
              title: c.text || "（图片/附件指令）",
              where: `单号 ${c.id} · ${last?.text ? String(last.text).slice(0, 60) : "调用失败，可前往重发"}`,
              href: "#cmd",
              go: "cmd",
            });
          } else if (c.status === "pending") {
            live.push({
              tag: "待回复",
              cls: "P2",
              title: c.text || "（图片/附件指令）",
              where: `单号 ${c.id} · 投递 ${c.to || ""} · ${c.at || ""}`,
              href: "#cmd",
              go: "cmd",
            });
          }
          if (live.length >= 3) break;
        }
        if (live.length) renderOvQueue(live);
      })
      .catch(() => {});
  }

  if (D.ceo.brief) {
    $("#brief").innerHTML = esc(D.ceo.brief.replace(/\n{2,}/g, "\n")).replace(/^#+ (.*)$/gm, "<b>$1</b>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  } else $("#brief-panel").hidden = true;

  // ── 待办页（私有版并入「启明 → 待办与拍板」，公开版保留独立 #view-queue）──
  const qTodosHtml = todoRows.map(todoRowHtml).join("")
    || '<p class="empty">暂无需要你处理的问题。</p>';
  const qDecisionsHtml = queueDecisions.map(decisionRow).join("")
    || `<p class="empty">暂无${lingxiByCard.size ? "其他" : ""}待拍板事项。P1 连续 3 天未解决或出现 P0 时会出现在这里（天枢提示，不接飞书）。</p>`;
  const qTicketsHtml = D.tickets.map(ticketRow).join("") || '<p class="empty">暂无在办工单。</p>';
  const PSTAGE = { proposed: ["待拍板", "P1"], dispatched: ["执行中", "P2"], reviewing: ["待验收", "P1"],
    accepted: ["已验收", "P2"], failed: ["验收不通过·重派", "P0"], rejected: ["已驳回", "P2"], approved: ["已同意", "P2"] };
  function proposalRow(p, decision, files) {
    const [label, cls] = PSTAGE[p.status] || [p.status, "P2"];
    const eff = p.effect ? ` · 效果：${esc(p.metric)} ${p.effect.delta >= 0 ? "+" : ""}${esc(p.effect.delta)}` : "";
    return `<div class="q"><span class="chip ${cls}">${esc(label)}</span><div class="t">${esc(p.id)} ${esc(p.title)}
      <small>${decision ? `${esc(decision.id)} · ` : ""}${esc(p.from)} 提出 · 负责 ${esc(p.owner)} · ${esc(p.created)}${eff}</small>
      ${decision?.detail ? `<small class="detail">${esc(decision.detail)}</small>` : ""}
      ${decision && decision.status !== "pending" ? `<small>已${decision.status === "decided" ? "拍板" : "驳回"}：${esc(decision.decision)}</small>` : ""}${filesHtml(files)}</div></div>`;
  }
  const qProposalsHtml = proposals.filter((p) => !lingxiIds.has(p.id)).map((p) => proposalRow(p)).join("")
    || (lingxiByCard.size ? '<p class="empty">暂无其他建议。</p>' : '<p class="empty">暂无建议。情报 Agent 研究视频后提炼的建议会出现在这里。</p>');
  if ($("#q-todos")) $("#q-todos").innerHTML = qTodosHtml;
  if ($("#q-decisions")) $("#q-decisions").innerHTML = qDecisionsHtml;
  if ($("#q-tickets")) $("#q-tickets").innerHTML = qTicketsHtml;
  if ($("#q-proposals")) $("#q-proposals").innerHTML = qProposalsHtml;
  window.TianShuQueue = {
    count: queueCount,
    renderHtml: () => `
      <article class="panel"><h3>需要你处理的问题 <small>每条附对应文件：天枢里点「打开」直接改，点「定位」在资源管理器里找到</small></h3><div class="q-scroll">${qTodosHtml}</div></article>
      <article class="panel"><h3>待你拍板</h3><div class="q-scroll">${qDecisionsHtml}</div>
        <p class="hint">拍板命令：<code>python hub/decide.py &lt;编号&gt; "你的决定"</code>，驳回加 <code>--dismiss</code>。</p></article>
      <article class="panel"><h3>在办工单（天枢已派给负责 AI）</h3><div class="q-scroll">${qTicketsHtml}</div></article>
      <article class="panel"><h3>建议闭环 <small>给建议 → 拍板 → 派活 → 验收 → 回流</small></h3><div class="q-scroll">${qProposalsHtml}</div>
        <p class="hint">验收命令（以 Gemini 署名为例）：<code>python hub/accept.py &lt;建议编号&gt; pass|fail "说明" --agent Gemini</code></p></article>`,
  };

  // ── 变更页：项目版本 / 开工收工 / 改动批次 / 中枢提交 ──
  const mmdd = (iso) => esc(String(iso || "—").slice(5, 16).replace("T", " "));
  const nText = (n) => n ? `+${esc(n.added)} ~${esc(n.modified)} -${esc(n.deleted)}` : "";
  let changesPainted = false;
  function paintHandoffs(groups = {}) {
    const root = $("#c-handoffs");
    if (!root) return;
    if (D.public) {
      root.innerHTML = '<p class="empty">公开版不显示接续卡。</p>';
      return;
    }
    const labels = { active: "当前接续", auto: "自动保底", done: "历史归档" };
    const states = { active: "在办", auto: "自动保底", done: "已归档" };
    let group = "active";
    root.innerHTML = `<div class="handoff-tools">
      <div role="group" aria-label="接续卡分组">${Object.entries(labels).map(([key, label]) =>
        `<button type="button" data-group="${key}" aria-pressed="${key === group}">${label} (${groups[key]?.length || 0})</button>`).join("")}</div>
      <input type="search" aria-label="搜索当前分组的接续卡" placeholder="搜索标题、文件名或摘要">
      </div><div class="handoff-list" role="region" aria-label="接续卡列表" tabindex="0"></div>`;
    const search = root.querySelector("input");
    const list = root.querySelector(".handoff-list");
    const buttons = root.querySelectorAll("button[data-group]");
    if (!search || !list) return;
    function render() {
      const term = search.value.trim().toLowerCase();
      const cards = (groups[group] || []).filter(c =>
        !term || [c.title, c.name, c.summary].some(s => s?.toLowerCase().includes(term)));
      list.innerHTML = cards.map(card => `<div class="handoff-row">
        <div><span class="chip ${group === "active" ? "P1" : "P2"}">${states[group]}</span> <strong>${esc(card.title)}</strong>
        <small>${esc(card.name)} · ${esc(card.updated.slice(0, 16).replace("T", " "))}</small>
        ${card.summary ? `<p>${esc(card.summary)}</p>` : ""}</div>
        ${window.filesHtml([card.ref])}</div>`).join("") ||
        `<p class="empty" role="status">${term ? "本组没有匹配的接续卡" : "本组暂无接续卡"}</p>`;
      list.scrollTop = 0;
      list.dispatchEvent(new Event("handoffs-rendered", { bubbles: true }));
    }
    buttons.forEach(button => button.addEventListener("click", () => {
      group = button.dataset.group;
      buttons.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      render();
    }));
    search.addEventListener("input", e => {
      if (!e.isComposing && e.keyCode !== 229) render();
    });
    search.addEventListener("compositionend", render);
    render();
  }
  function paintChanges(C) {
    const data = C || { projects: [], open: [], batches: [], tasks: [] };
    paintHandoffs(data.handoffs);
    $("#c-versions").innerHTML = (data.open.length ? data.open.map((t) =>
        `<div class="q"><span class="chip P1">在办</span><div class="t">${esc(t.machine)} · ${esc(t.agent)} 正在改 ${esc(t.project)}<small>${mmdd(t.t)} 开工</small></div></div>`).join("") : "")
      + (data.projects.length ? `<div class="versions-scroll" role="region" aria-label="项目版本对照表" tabindex="0"><table><tr><th>项目</th><th>电脑</th><th>版本</th><th>文件数</th><th>最近改动</th><th>状态</th></tr>${data.projects.map((p) =>
        p.machines.map((m, i) => `<tr>${i ? "" : `<td rowspan="${p.machines.length}">${esc(p.name)}<small class="n"> ${esc(p.sync)}${p.scoped ? " · 只同步部分目录" : ""}</small></td>`}
          <td>${esc(m.label)}</td><td><code>${esc(m.fingerprint)}</code></td><td>${esc(m.files)}</td>
          <td class="n">${m.lastAt ? `${mmdd(m.lastAt)} · ${esc(m.lastBy)}` : `扫描 ${mmdd(m.scannedAt)}`}</td>
          <td>${p.gaps.filter((g) => g.who === m.label).map((g) => `<span class="chip P1">落后${esc(g.than)} ${esc(g.n)}</span>`).join("") || (p.machines.length > 1 ? '<span class="chip ok">已同步</span>' : "")}</td></tr>`).join("")).join("")}</table></div>`
        : '<p class="empty">还没有项目清单。运行 <code>python hub/changes.py scan</code> 建立基线。</p>');
    $("#c-tasks").innerHTML = data.tasks.map((t) => `<div class="q"><span class="chip ${t.event === "begin" ? "P2" : "ok"}">${t.event === "begin" ? "开工" : "收工"}</span>
      <div class="t">${esc(t.agent)} @ ${esc(t.machine)} · ${esc(t.project)}${t.forced ? ' <span class="chip P1">放行</span>' : ""}
      <small>${mmdd(t.t)}${t.n ? " · " + nText(t.n) : ""}${t.text ? " · " + esc(t.text) : ""}</small></div></div>`).join("") || '<p class="empty">近 14 天没有开工记录。</p>';
    $("#c-batches").innerHTML = data.batches.map((b) => {
      const list = ["added", "modified", "deleted"].flatMap((k) => (b[k] || []).map((p) => `${{ added: "+", modified: "~", deleted: "-" }[k]} ${p}`));
      return `<div class="q"><span class="chip ${b.by === "未登记" ? "P1" : "P2"}">${esc(b.by)}</span>
        <div class="t">${esc(b.project)} · ${esc(b.machine)} <code>${esc(b.fingerprint || "")}</code><small>${mmdd(b.t)} · ${nText(b.n)}</small>
        ${list.length ? `<details><summary>${list.length}${b.truncated ? "+" : ""} 个路径</summary><pre>${esc(list.join("\n"))}</pre></details>` : ""}</div></div>`;
    }).join("") || '<p class="empty">近 14 天没有文件改动。</p>';
    changesPainted = true;
  }
  function renderChanges() {
    if (changesPainted && !D.changes?._split) return;
    if (!D.changes?._split) {
      paintChanges(D.changes);
      return;
    }
    const gen = navGen;
    $("#c-versions").innerHTML = '<p class="empty" role="status">正在加载变更记录…</p>';
    ensureChangesData().then((data) => {
      if (gen !== navGen || currentTab !== "changes") return;
      paintChanges(data);
    }).catch(() => {
      if (gen !== navGen || currentTab !== "changes") return;
      $("#c-versions").innerHTML = '<p class="empty" role="alert">变更数据加载失败。 <button type="button" class="ts-head-btn" data-retry-tab="changes">重新加载</button></p>';
    });
  }
  if (!D.changes?._split) paintChanges(D.changes);
  $("#c-commits").innerHTML = (D.commits || []).length ? `<table><tr><th>时间</th><th>提交</th><th>作者</th>${D.public ? "" : "<th>说明</th>"}</tr>${D.commits.map((c) =>
    `<tr><td>${mmdd(c.t)}</td><td><code>${esc(c.hash)}</code></td><td>${esc(c.author)}</td>${D.public ? "" : `<td class="n">${esc(c.subject)}</td>`}</tr>`).join("")}</table>` : '<p class="empty">无提交记录</p>';

  // ── Agent 详情页 ──
  // 只有市场专注视图接管 iframe 高度，全景由 CSS 按视口排版。
  function fitAshare() {
    if (!document.body.classList.contains("full-embed")) return;
    const box = document.querySelector(".ashare-full");
    if (!box || !box.offsetParent) return;
    const r = box.getBoundingClientRect();
    box.querySelector("iframe").style.height = `${Math.max(420, innerHeight - (r.top + scrollY) - 16)}px`;
  }
  window.addEventListener("resize", fitAshare);

  // 明细：有 group 的分成多个大板块（如简牍的「技术标」「竣工资料」），没有的仍是一个「明细」
  function itemPanels(items) {
    const table = (rows) => `<table class="items"><thead><tr><th>项目</th><th>值</th><th>说明</th><th>路径</th></tr></thead><tbody>${rows.map((it) =>
      `<tr><td data-k="项目">${esc(it.label)}</td><td data-k="值">${esc(it.value)}</td><td class="n" data-k="说明">${esc(it.note || "") || "—"}</td>
       <td class="path" data-k="路径">${(it.files || []).length ? filesHtml(it.files) : '<span class="n">—</span>'}</td></tr>`).join("")}</tbody></table>`;
    if (!items.length) return '<article class="panel"><h3>明细</h3><p class="empty">暂无明细</p></article>';
    const groups = [...new Set(items.map((it) => it.group || ""))];
    return groups.map((g) => `<article class="panel"><h3>${g ? esc(g) : "明细"}</h3>${table(items.filter((it) => (it.group || "") === g))}</article>`).join("");
  }

  const lingxiValue = (value) => /^https:\/\/[^\s]+$/i.test(value) ?
    `<a href="${esc(value)}" target="_blank" rel="noopener noreferrer">${esc(value)}</a>` : esc(value);

  function lingxiSections(sections) {
    return sections.map(({ title, fields, table, note }) => `<section class="lingxi-section"><h5>${esc(title)}</h5>
      ${fields?.length ? `<dl>${fields.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${lingxiValue(value)}</dd>`).join("")}</dl>` : ""}
      ${table?.rows?.length ? `<div class="lingxi-table" role="region" aria-label="${esc(title)}" tabindex="0">
        <table><thead><tr>${table.columns.map((column) => `<th scope="col">${esc(column)}</th>`).join("")}</tr></thead>
        <tbody>${table.rows.map((row) => `<tr>${row.map((value) => `<td>${lingxiValue(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : ""}
      ${note ? `<p class="n">${esc(note)}</p>` : ""}</section>`).join("");
  }

  const REVIEW_FIELDS = ["标的或主题", "选对依据", "下车原因", "若持有至今结果", "可改进的一条纪律"];
  const REVIEW_KEY = "tianshu-lingxi-reviews-v1";
  const beijingDate = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

  function lingxiReviewForm() {
    const today = beijingDate();
    return `<form class="lingxi-form" data-lingxi-review><h5>记一条交易纪律复盘</h5>
      <label>复盘日期 <input type="date" name="date" required value="${today}" max="${today}"></label>
      ${REVIEW_FIELDS.map((field, i) => `<label>${field}<textarea name="field-${i}" required maxlength="400"></textarea></label>`).join("")}
      <p class="n">内容存于当前浏览器。证据不足的比较结果可填写「无法计算」并注明缺口。</p>
      <button type="submit">保存复盘</button> <output aria-live="polite"></output><div data-lingxi-reviews></div></form>`;
  }

  function mountLingxiReview(form) {
    if (!form) return;
    const output = form.querySelector("output");
    const list = form.querySelector("[data-lingxi-reviews]");
    const read = () => {
      try {
        const entries = JSON.parse(localStorage.getItem(REVIEW_KEY) || "[]");
        return Array.isArray(entries) ? entries.filter((r) => r?.date && Array.isArray(r.values)) : [];
      } catch (_) { return []; }
    };
    function refresh() {
      const entries = read();
      const day = new Date(`${beijingDate()}T00:00:00Z`);
      day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
      const weekStart = day.toISOString().slice(0, 10);
      const count = entries.filter((entry) => entry.date >= weekStart && entry.date <= beijingDate()).length;
      list.innerHTML = `<p class="n">本周 ${count} 条 · 交易纪律复盘</p>` + entries.slice().reverse().map(({ date, values }) =>
        `<details><summary>${esc(date)} · ${esc(values[0])}</summary><dl>${values.map((value, i) =>
          `<dt>${esc(REVIEW_FIELDS[i])}</dt><dd>${esc(value)}</dd>`).join("")}</dl></details>`).join("");
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const values = REVIEW_FIELDS.map((_, i) => String(data.get(`field-${i}`) || "").trim());
      if (values.some((value) => !value)) { output.textContent = "请完整填写各项。"; return; }
      try {
        localStorage.setItem(REVIEW_KEY, JSON.stringify([...read(), { date: data.get("date"), values }]));
        form.reset();
        output.textContent = "已保存。";
        refresh();
      } catch (_) { output.textContent = "当前浏览器无法保存，填写内容已保留。"; }
    });
    refresh();
  }

  let marketTools;
  function mountLingxiTools(host) {
    const search = host.querySelector("#lingxi-search");
    const status = host.querySelector(".lingxi-search output");
    if (search) search.addEventListener("input", () => {
      const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      let matches = 0;
      for (const card of host.querySelectorAll("[data-lingxi-source]")) {
        const source = card.dataset.lingxiSource.toLowerCase();
        const items = [...card.querySelectorAll("[data-lingxi-item]")];
        for (const item of items) {
          item.hidden = !terms.every((term) => `${source} ${item.textContent.toLowerCase()}`.includes(term));
          if (!item.hidden) matches++;
        }
        const description = [...card.children].filter((child) => !child.matches("section.lingxi-closure"))
          .map((child) => child.textContent.toLowerCase()).join(" ");
        card.hidden = !items.some((item) => !item.hidden) && !terms.every((term) => description.includes(term));
      }
      status.textContent = terms.length ? `匹配 ${matches} 项已上线内容` : "";
    });
    mountLingxiReview(host.querySelector("[data-lingxi-review]"));
    const mounts = [...host.querySelectorAll("[data-lingxi-market]")];
    if (!mounts.length) return;
    if (!marketTools) marketTools = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "lingxi-market.js?v=20261109b";
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
    marketTools.then(() => mounts.forEach((mount) => {
      mount.innerHTML = window.TianShuLingxiMarket?.render(mount.dataset.lingxiMarket) || "";
    })).catch(() => {
      marketTools = undefined;
      mounts.forEach((mount) => { mount.textContent = "规则工具加载失败，重新打开灵犀可重试。"; });
    });
  }

  function lingxiDelivery(p) {
    const delivery = p.delivery;
    const hasMarketTool = ["S1108-01", "S1108-09", "S1108-10", "S1108-16"].includes(p.id);
    const reviewStatus = { accepted: "已验收", failed: "待修正", rejected: "已驳回" }[p.status];
    return `<article class="lingxi-delivery" data-lingxi-item="${esc(p.id)}">
      <h4>${esc(p.title)} <span class="chip ok">已上线</span></h4>
      <small class="n">${esc(p.id)}${reviewStatus ? ` · ${reviewStatus}` : ""}${delivery.tags?.length ? ` · ${delivery.tags.map(esc).join(" · ")}` : ""}</small>
      <p>${esc(delivery.summary)}</p>
      <details><summary>查看内容${hasMarketTool ? "与工具" : ""}</summary>
        ${lingxiSections(delivery.sections)}${delivery.note ? `<p class="n">${esc(delivery.note)}</p>` : ""}
        ${p.id === "S1108-15" ? lingxiReviewForm() : ""}
        ${hasMarketTool ? `<div class="lingxi-form" data-lingxi-market="${p.id}"></div>` : ""}
      </details></article>`;
  }

  function lingxiClosure(card, cardFiles) {
    const rows = lingxiByCard.get(card) || [];
    const landed = rows.filter((p) => p.delivery).sort((a, b) => a.id.localeCompare(b.id));
    const remaining = rows.filter((p) => !p.delivery);
    return `${landed.length ? `<section class="lingxi-closure"><h4>灵犀闭环 <small>${landed.length} 项已上线</small></h4>
      ${landed.map(lingxiDelivery).join("")}</section>` : ""}
      ${card.extraction?.length ? `<details class="lingxi-closure"><summary>结构化提炼</summary>${lingxiSections(card.extraction)}</details>` : ""}
      ${remaining.length ? `<details class="lingxi-closure"><summary>其他建议 · ${remaining.length} 条</summary>${remaining.map((p) => {
        const decision = proposalDecision(p);
        const attachments = [...new Set([...(p.files || []), ...(decision?.files || [])])].filter((ref) => !cardFiles.includes(ref));
        return proposalRow(p, decision, attachments);
      }).join("")}</details>` : ""}`;
  }

  function listHtml(L, isIntel) {
    if (!L) return "";
    if (L.cards) return `<article class="panel"><h3>${esc(L.title)}</h3>
      ${isIntel ? `<div class="lingxi-search"><label for="lingxi-search">检索灵犀内容</label>
        <input id="lingxi-search" type="search" placeholder="关键词、标签或建议编号" autocomplete="off">
        <output for="lingxi-search" aria-live="polite"></output></div>` : ""}
      <div class="${isIntel ? "lingxi-cards" : "list-scroll"}">${L.cards.map((c) => {
      const cardFiles = isIntel ? (c.files || []).map((ref) => ref.includes(":") ? ref : `hub:${ref}`) : c.files;
      return `<div class="sum-card"${isIntel ? ` data-lingxi-source="${esc(c.title)}"` : ""}><b>${esc(c.title)}</b><small>${esc(c.meta)}</small>
        ${c.points.length ? `<ul>${c.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
        ${c.landing ? `<p class="landing"><span>落地</span>${esc(c.landing)}</p>` : ""}${filesHtml(cardFiles)}${isIntel ? lingxiClosure(c, cardFiles) : ""}</div>`;
    }).join("") || '<p class="empty">暂无</p>'}</div>
      </article>`;
    return `<article class="panel"><h3>${esc(L.title)}</h3><div class="list-scroll"><table class="compact"><thead><tr>${L.cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>${L.rows.map((r) => `<tr>${r.map((v, i) => `<td${i === r.length - 1 ? ' class="n"' : ""}>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></article>`;
  }

  const splitHeadTitle = (name) => {
    const clean = String(name || "").trim();
    const parts = clean.split(/\s*·\s*/);
    return parts.length > 1 ? `${esc(parts[0])} <span>· ${esc(parts.slice(1).join(" · "))}</span>` : esc(clean);
  };

  function renderAgent(id, queryStr) {
    const a = D.agents.find((x) => x.id === id);
    const tk = D.tickets.filter((t) => t.agent === id);
    if (id === "invest") {
      const host = $("#view-agent");
      const mountOpts = { fitAshare, logoHTML: headLogo("invest"), publicView: D.public, query: queryStr || "" };
      if (isGroupReady("invest", "Guanlan")) {
        window.Guanlan.mount(host, mountOpts);
      } else if (window.Guanlan || tplAssets("invest-scripts", "script[src]").length) {
        const gen = navGen;
        host.innerHTML = '<article class="panel"><p class="empty" role="status">正在加载观澜行情面板…</p></article>';
        ensureGroup("invest", "Guanlan").then(() => {
          if (gen !== navGen || currentTab !== "agent:invest") return;
          window.Guanlan.mount(host, mountOpts);
        }).catch(() => {
          if (gen !== navGen || currentTab !== "agent:invest") return;
          host.innerHTML = `<article class="panel"><p class="empty" role="alert">观澜模块加载失败。 <button type="button" class="ts-head-btn" data-retry-tab="invest">重新加载</button> <a class="ts-head-btn" href="${ASHARE}" target="_blank" rel="noopener noreferrer">打开 A 股市场状态 ↗</a></p></article>`;
        });
      } else {
        host.innerHTML = `<a class="ts-head-btn" href="${ASHARE}" target="_blank" rel="noopener noreferrer">打开 A 股市场状态 ↗</a>`;
      }
      return;
    }
    const detailHead = `
      <header class="ts-page-head detail-hd">
        <div class="ts-head-main">${headLogo(id)}<div class="ts-head-copy">
          <div class="ts-head-title"><h2>${splitHeadTitle(a.name)}</h2>${a.paused ? '<span class="ts-head-chip">已封存</span>' : ""}</div>
          <p class="ts-head-desc">${esc(a.domain)}</p>
          <p class="ts-head-meta">负责 ${esc(a.owner)} · 每天 ${esc(a.schedule)} 交日报${a.reportAt ? ` · 本次 ${esc(a.reportAt.slice(5, 16).replace("T", " "))}` : ""}</p>
        </div></div>
      </header>`;
    const detailBody = `
      ${a.paused ? `<p class="paused-note">已封存，暂停推进：日报照收，不派工单、不上报拍板。${esc(a.pausedNote || "")}</p>` : ""}
      <div class="kpis">${a.kpis.map((k) => `<div class="kpi"><small>${esc(k.label)}</small><b>${esc(k.value)}</b></div>`).join("") || '<p class="empty">暂无指标</p>'}</div>
      ${id === "intel" ? listHtml(a.list, true) : ""}
      <article class="panel"><h3>给天枢的汇报${a.source ? ` <small>采用 ${esc(a.source)} 的进度（证据 ${esc((a.asOf || "—").slice(0, 16).replace("T", " "))}）</small>` : ""}</h3><p>${esc(a.summary) || "（无）"}</p>
        ${a.peers && a.peers.length > 1 ? `<table><tr><th>电脑</th><th>证据时间</th><th>状态</th></tr>${a.peers.map((p) =>
          `<tr><td>${esc(p.label)}</td><td>${esc((p.asOf || "—").slice(0, 16).replace("T", " "))}</td><td class="n">${esc(p.headline)}</td></tr>`).join("")}</table>` : ""}</article>
      ${itemPanels(a.items)}
      ${id === "intel" ? "" : listHtml(a.list, false)}
      <article class="panel"><h3>问题 <small>P2 自修 · P1 天枢派单 · P0 上报你</small></h3>${a.issues.map((i) =>
        `<div class="q"><span class="chip ${esc(i.level)}">${esc(i.level)}</span><div class="t">${esc(i.title)}${i.detail ? `<small>${esc(i.detail)}</small>` : ""}</div></div>`).join("") || '<p class="empty">无问题</p>'}
        ${tk.length ? `<h3 style="margin-top:14px">在办工单</h3>${tk.map(ticketRow).join("")}` : ""}</article>`;
    const host = $("#view-agent");
    host.innerHTML = detailHead + detailBody;
    if (id === "intel" && !D.public) mountLingxiTools(host);
    if (id === "knowledge" && !D.public) {
      if (isGroupReady("knowledge", "TianShuLibrary")) {
        window.TianShuLibrary.mount(host, { dashboard: D, agent: a, legacyHTML: detailBody });
      } else if (window.TianShuLibrary || tplAssets("knowledge-scripts", "script[src]").length) {
        const gen = navGen;
        host.innerHTML = `${detailHead}<article class="panel"><p class="empty" role="status">正在加载石渠馆藏…</p></article>`;
        ensureGroup("knowledge", "TianShuLibrary").then(() => {
          if (gen !== navGen || currentTab !== "agent:knowledge") return;
          window.TianShuLibrary.mount(host, { dashboard: D, agent: a, legacyHTML: detailBody });
        }).catch(() => {
          if (gen !== navGen || currentTab !== "agent:knowledge") return;
          host.innerHTML = `${detailHead}<article class="panel"><p class="empty" role="alert">石渠模块加载失败。 <button type="button" class="ts-head-btn" data-retry-tab="knowledge">重新加载</button></p></article>${detailBody}`;
        });
      }
    }
  }

  const baseTabOf = (t) => String(t || "").split("?")[0];
  const canGo = (t) => { const b = baseTabOf(t); return b === "fleet" || b === "outputs" || b === "queue" || tabs.some((x) => x.id === b); };
  function routeFromHash() {
    const raw = location.hash.slice(1);
    try { return decodeURIComponent(raw); } catch { return raw; }
  }
  window.addEventListener("hashchange", () => {
    const h = routeFromHash();
    if (!canGo(h)) return;
    const leavingPanel = $("#" + panelId(currentTab));
    go(h, leavingPanel ? leavingPanel.contains(document.activeElement) : false);
  });
  let start = routeFromHash();
  try { start = start || localStorage.getItem("ceo-hub-tab"); } catch (_) {}
  go(canGo(start) ? start : "overview");
})();
