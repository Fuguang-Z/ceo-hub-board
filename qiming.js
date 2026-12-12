/* 天枢「启明 · 伴生进化」界面（D68）：主导 Agent 主动建议、保密个人画像、长期记忆与无损交接舱。
 * 仅在私有天枢（NAS / 本机代理至 NAS）挂载；公开看板严禁加载或暴露 L2 私有数据。 */
(() => {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmtTime = (iso) => (iso ? String(iso).slice(0, 16).replace("T", " ") : "—");

  const ADV_STATUS_META = {
    new: { label: "待看", cls: "qm-tag-medium" },
    discussing: { label: "讨论中", cls: "qm-tag-exploratory" },
    adopted: { label: "已采纳", cls: "qm-tag-ok" },
    internalized: { label: "已内化", cls: "qm-tag-ok" },
    deferred: { label: "暂缓", cls: "" },
  };

  const PRIO_META = {
    high: { label: "高优先", cls: "qm-tag-high" },
    medium: { label: "中优先", cls: "qm-tag-medium" },
    exploratory: { label: "发散探索", cls: "qm-tag-exploratory" },
  };

  const WEIGHT_META = {
    critical: { label: "交接必读", cls: "qm-tag-high" },
    high: { label: "高权重", cls: "qm-tag-medium" },
    normal: { label: "常规", cls: "" },
  };

  const SHIELD_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.5L13.5 3.8V7.8C13.5 11.2 11.1 13.8 8 14.8C4.9 13.8 2.5 11.2 2.5 7.8V3.8L8 1.5Z"/><path d="M5.7 8.1L7.3 9.7L10.4 6.5"/></svg>';

  const state = {
    overviewVersion: 0,
    eventBindings: null,
    host: null,
    opts: {},
    data: null,
    loading: false,
    error: "",
    subtab: "advisories",
    advCategory: "all",
    advStatus: "open",
    profileSection: "identity",
    memCategory: "all",
    memQuery: "",
    memPage: 0,
    showAddAdv: false,
    showAddProfile: false,
    editingProfileId: null,
    showAddMem: false,
    snapshotId: "",
    attention: null,
    rhythm: null,
    insightsVersion: 0,
    savingScore: false,
    scoreRevision: 0,
    showEditLetter: false,
    highlightAdvId: "",
    toast: { text: "", kind: "" },
  };

  async function api(method, path, payload) {
    const opts = {
      method,
      headers: { "X-CEO-Hub": "1" },
    };
    if (payload !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(payload);
    }
    const resp = await fetch(path, opts);
    const json = await resp.json().catch(() => ({ ok: false, error: `服务返回 HTTP ${resp.status}` }));
    if (!resp.ok || json.ok === false) {
      throw new Error(json.error || `请求失败（HTTP ${resp.status}）`);
    }
    return json;
  }

  function setToast(text, kind = "ok") {
    state.toast = { text, kind };
    const el = state.host?.querySelector("#qm-global-toast");
    if (el) {
      el.textContent = text;
      el.className = `qm-feedback ${kind === "err" ? "is-err" : "is-ok"}`;
    }
  }

  function updateTabBadge(newCount) {
    const btn = document.querySelector('#tabs button[data-tab="qiming"]');
    if (!btn) return;
    let badge = btn.querySelector(".badge");
    if (newCount > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "badge";
        btn.append(badge);
      }
      badge.textContent = String(newCount);
    } else if (badge) {
      badge.remove();
    }
  }

  async function load(silent = false) {
    if (state.opts.publicView || window.DASHBOARD?.public) return;
    const version = ++state.overviewVersion;
    const current = () => version === state.overviewVersion && !state.opts.publicView && !window.DASHBOARD?.public;
    if (!silent) {
      state.loading = true;
      state.error = "";
      render();
    }
    try {
      const data = await api("GET", "/api/agi/overview");
      if (!current()) return;
      state.data = data;
      state.error = "";
      updateTabBadge(data.stats?.advisoriesNew || 0);
    } catch (err) {
      if (current()) state.error = err.message || "暂时无法读取 NAS 伴生私有库，请确认已连接天枢（NAS）";
    } finally {
      if (current()) {
        state.loading = false;
        render();
      }
    }
  }

  async function downloadHandover(includePrivate) {
    try {
      const suffix = includePrivate ? "?include_private=1" : "";
      const bundle = await api("GET", `/api/agi/handover${suffix}`);
      const blob = new Blob([JSON.stringify(bundle, null, 2) + "\n"], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const stamp = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      a.href = url;
      a.download = includePrivate ? `tianshu-agi-private-backup-${stamp}.json` : `tianshu-agi-handover-sanitized-${stamp}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToast(includePrivate ? "已导出完整私有备份，请仅在本人本地安全保管，切勿上传 Git。" : "已导出脱敏交接包（不含个人画像与记忆正文）。");
    } catch (err) {
      setToast(err.message || "导出交接包失败", "err");
    }
  }

  function renderHeader() {
    const logo = window.TianShuScenes?.logo
      ? window.TianShuScenes.logo("qiming")
      : '<div class="ts-head-logo" data-logo="qiming" aria-hidden="true"></div>';
    const d = state.data;
    const lead = d?.leadState?.currentLead || { agent: "Gemini", appointedAt: "2026-11-29", decisionRef: "D68" };
    const ready = d ? `${d.stats.readinessPassed}/${d.stats.readinessTotal}` : "—";
    const meta = d
      ? `现任主导：${lead.agent}（暂代核心 AGI · ${lead.appointedAt} ${lead.decisionRef}）· 交接就绪 ${ready} · 更新 ${fmtTime(d.generatedAt)}`
      : "天枢第一规则：由现任主导 Agent 主动持续输出建议、沉淀保密伴生记忆，并时刻保持向更强 AGI 无损交接";

    return `
      <header class="ts-page-head qm-head">
        <div class="ts-head-main">
          ${logo}
          <div class="ts-head-copy">
            <div class="ts-head-title"><h2>启明 <span>· 伴生进化</span></h2></div>
            <p class="ts-head-desc">建设独属于你的个人 AGI 伴生伙伴：主动发散建议、保密沉淀画像与长期记忆、实现双边脑力与能力共同进化</p>
            <p class="ts-head-meta">${esc(meta)}</p>
          </div>
        </div>
        <div class="ts-head-actions">
          <button type="button" class="ts-head-btn" data-qm-act="export-safe">导出脱敏交接包</button>
          <button type="button" class="ts-head-btn" data-qm-act="reload"${state.loading ? " disabled" : ""}>${state.loading ? "刷新中…" : "刷新"}</button>
        </div>
      </header>`;
  }

  function renderSubnav() {
    const s = state.data?.stats || { advisoriesNew: 0, traitsTotal: 0, memoriesTotal: 0, readinessPassed: 0, readinessTotal: 12 };
    const tabs = [
      { id: "advisories", label: "主动建议", count: s.advisoriesNew ? `待看 ${s.advisoriesNew}` : String(s.advisoriesTotal || 0) },
      { id: "profile", label: "个人画像", count: `${s.traitsVerified || 0}/${s.traitsTotal || 0}` },
      { id: "memories", label: "伴生记忆", count: String(s.memoriesTotal || 0) },
      { id: "handover", label: "交接舱", count: `${s.readinessPassed}/${s.readinessTotal}` },
    ];
    return `
      <div class="qm-subnav">
        <div class="qm-subtabs" role="tablist" aria-label="启明功能切换">
          ${tabs.map((t) => `<button type="button" role="tab" class="qm-subtab" id="qm-tab-${t.id}" aria-controls="qm-subpanel" tabindex="${state.subtab === t.id ? 0 : -1}" data-qm-sub="${t.id}" aria-selected="${state.subtab === t.id}">${esc(t.label)}<span class="qm-count">${esc(t.count)}</span></button>`).join("")}
        </div>
        <span class="qm-privacy-tag" title="真实数据仅存 NAS /volume1/docker/ceo-hub/data/agi/（权限 0700），绝不进 Git 与公开看板">${SHIELD_SVG}<span>L2 NAS 0700 私有隔离 · 不进 Git</span></span>
      </div>
      <div id="qm-global-toast" class="qm-feedback ${state.toast.kind === "err" ? "is-err" : state.toast.text ? "is-ok" : ""}" role="status" aria-live="polite">${esc(state.toast.text)}</div>`;
  }

  function attentionCard() {
    const a = state.attention;
    if (!a || a.error) return `<p class="qm-section-desc">${a ? "活动记录暂不可用，请刷新重试。" : "正在读取本周活动…"}</p>`;
    return `<p class="qm-section-desc">${esc(a.weekStart)} 至 ${esc(a.through)} · 目标：基建 ≤ 30% / 主战线 ≥ 70%</p>
      ${a.infraPercent == null ? '<p>本周暂无可归类活动。</p>' : `<div class="qm-stat-rows">
        <div class="qm-stat-row"><span>工具基建 · ${esc(a.infraDays)} 项目日</span><b>${esc(a.infraPercent)}%</b></div>
        <div class="qm-stat-row"><span>核心主战线 · ${esc(a.coreDays)} 项目日</span><b>${esc(a.corePercent)}%</b></div></div>`}
      <details class="qm-method"><summary>统计口径</summary><p>中枢收工提交和各项目开工、收工记录按项目和日期去重。交易、论文和年度计划归入主战线。其他项目 ${esc(a.otherDays)} 个活跃日另计。占比仅衡量活动分布。</p></details>
      ${a.partial ? '<p class="qm-section-desc">部分活动来源缺失，当前仅显示已读取的记录。</p>' : ""}`;
  }

  function rhythmCard() {
    const r = state.rhythm;
    if (!r || r.error) return `<p class="qm-section-desc">${r ? "节律数据暂不可用，请刷新重试。" : "正在读取节律摘要…"}</p>`;
    return `<p class="qm-section-desc">今日精力 · 1 分最低，5 分最高</p>
      <div class="qm-score-group" role="group" aria-label="今日精力打卡">${[1,2,3,4,5].map(score => `<button type="button" class="qm-btn${score === r.todayScore ? " is-selected" : ""}" data-qm-score="${score}" aria-label="${score} 分" aria-pressed="${score === r.todayScore}"${state.savingScore ? " disabled" : ""}>${score}</button>`).join("")}</div>
      <p class="qm-section-desc">${r.todayScore == null ? "今天尚未打卡。" : `今天已记 ${esc(r.todayScore)} 分，可重新选择。`}</p>
      <details class="qm-method"><summary>查看节律与操作纪律的关联</summary>
        <p>最近 90 个已结束的自然日，只配对有核验操作评分的日期。记餐按有记录的早、中、晚餐种类计数。</p>
        ${(r.metrics || []).map(m => `<p><strong>${esc(m.label)}</strong><br>${esc(m.pairs)} 个配对日${Number.isFinite(m.coefficient) ? ` · r = ${esc(m.coefficient.toFixed(2))}` : ""}<br>${esc(m.summary)}</p>`).join("")}</details>`;
  }

  async function loadInsights() {
    const version = ++state.insightsVersion;
    const scoreRevision = state.scoreRevision;
    await Promise.all(["attention", "rhythm"].map(async (name) => {
      let result;
      try { result = await api("GET", `/api/agi/${name}`); }
      catch { result = {error: true}; }
      if (version !== state.insightsVersion) return;
      if (name === "rhythm" && scoreRevision !== state.scoreRevision && state.rhythm) {
        if (result.error) return;
        result.todayScore = state.rhythm.todayScore;
      }
      state[name] = result;
      const target = state.host?.querySelector(`[data-qm-insight="${name}"]`);
      if (target) target.innerHTML = name === "rhythm" ? rhythmCard() : attentionCard();
    }));
  }

  function renderAddAdvForm() {
    const cats = state.data.meta.advisoryCategories;
    return `
      <form class="qm-form-box" data-qm-form="add-adv">
        <h3>新增一条主动建议 / 发散课题</h3>
        <div class="qm-form-grid">
          <div class="qm-field">
            <label for="qm-adv-cat">维度</label>
            <select id="qm-adv-cat" name="category" class="qm-select">
              ${Object.entries(cats).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("")}
            </select>
          </div>
          <div class="qm-field">
            <label for="qm-adv-prio">优先级</label>
            <select id="qm-adv-prio" name="priority" class="qm-select">
              <option value="high">高优先</option>
              <option value="medium" selected>中优先</option>
              <option value="exploratory">发散探索</option>
            </select>
          </div>
          <div class="qm-field full">
            <label for="qm-adv-title">标题</label>
            <input id="qm-adv-title" name="title" class="qm-input" required maxlength="100" placeholder="例如：建立每周 30 分钟跨线认知复盘">
          </div>
          <div class="qm-field full">
            <label for="qm-adv-thesis">一句话核心判断</label>
            <input id="qm-adv-thesis" name="thesis" class="qm-input" required maxlength="300" placeholder="直接给出核心立场">
          </div>
          <div class="qm-field full">
            <label for="qm-adv-reason">发散推演与依据</label>
            <textarea id="qm-adv-reason" name="reasoning" class="qm-textarea" required maxlength="3000" placeholder="基于真实事实、数据或跨线联系展开推演"></textarea>
          </div>
          <div class="qm-field full">
            <label for="qm-adv-actions">可执行动作（每行一条）</label>
            <textarea id="qm-adv-actions" name="actions" class="qm-textarea" placeholder="第一条具体动作&#10;第二条具体动作"></textarea>
          </div>
          <div class="qm-field full">
            <label for="qm-adv-q">给发起人的反向思考题（选填）</label>
            <input id="qm-adv-q" name="questionForFounder" class="qm-input" maxlength="300" placeholder="用一个问题激发下一步讨论">
          </div>
        </div>
        <div class="qm-form-actions">
          <button type="button" class="qm-btn" data-qm-act="toggle-add-adv">取消</button>
          <button type="submit" class="qm-btn qm-btn-primary">写入建议库</button>
        </div>
      </form>`;
  }

  function renderAdvisories() {
    const d = state.data;
    const cats = d.meta.advisoryCategories;
    const all = d.advisories || [];
    const filtered = all.filter((a) => {
      if (state.advCategory !== "all" && a.category !== state.advCategory) return false;
      if (state.advStatus === "open") return a.status === "new" || a.status === "discussing";
      if (state.advStatus === "done") return a.status === "adopted" || a.status === "internalized";
      if (state.advStatus === "deferred") return a.status === "deferred";
      return true;
    });

    const openQuestions = all.filter((a) => a.questionForFounder && (a.status === "new" || a.status === "discussing"));
    const lead = d.leadState?.currentLead || { agent: "Gemini" };

    return `
      <div class="qm-toolbar">
        <div class="qm-filters" role="group" aria-label="按建议维度筛选">
          <button type="button" class="qm-chip-btn${state.advCategory === "all" ? " is-active" : ""}" aria-pressed="${state.advCategory === "all"}" data-qm-advcat="all">全部维度</button>
          ${Object.entries(cats).map(([k, v]) => `<button type="button" class="qm-chip-btn${state.advCategory === k ? " is-active" : ""}" aria-pressed="${state.advCategory === k}" data-qm-advcat="${esc(k)}">${esc(v)}</button>`).join("")}
        </div>
        <div class="qm-filters" role="group" aria-label="按状态筛选">
          ${[
            ["open", "待看 / 讨论中"],
            ["done", "已采纳 / 内化"],
            ["deferred", "暂缓"],
            ["all", "全部状态"],
          ].map(([k, v]) => `<button type="button" class="qm-chip-btn${state.advStatus === k ? " is-active" : ""}" aria-pressed="${state.advStatus === k}" data-qm-advst="${k}">${v}</button>`).join("")}
          <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="toggle-add-adv">${state.showAddAdv ? "收起表单" : "+ 新增建议"}</button>
        </div>
      </div>

      ${state.showAddAdv ? renderAddAdvForm() : ""}

      <div class="qm-layout">
        <div class="qm-main-col">
          <p class="qm-section-desc">启明每天北京时间 07:30 检查新建议，供你在 08:00 前查看。有价值的新建议全部列出，当天也可能没有新增。</p>
          <div class="qm-adv-list">
            ${filtered.length ? filtered.map((a) => {
              const sm = ADV_STATUS_META[a.status] || { label: a.status, cls: "" };
              const pm = PRIO_META[a.priority] || { label: a.priority, cls: "" };
              return `
                <article class="qm-adv${state.highlightAdvId === a.id ? " is-highlight" : ""}" id="qm-adv-${esc(a.id)}" data-adv-id="${esc(a.id)}">
                  <div class="qm-adv-meta">
                    <div class="qm-tags">
                      <span class="qm-tag">${esc(cats[a.category] || a.category)}</span>
                      <span class="qm-tag ${pm.cls}">${esc(pm.label)}</span>
                      <span class="qm-tag ${sm.cls}">${esc(sm.label)}</span>
                    </div>
                    <span>提出者 ${esc(a.authorAgent || lead.agent)} · ${esc(fmtTime(a.updatedAt || a.createdAt))}</span>
                  </div>
                  <h3 class="qm-adv-title" tabindex="-1">${esc(a.title)}</h3>
                  <p class="qm-adv-thesis">${esc(a.thesis)}</p>
                  <p class="qm-adv-reasoning">${esc(a.reasoning)}</p>
                  ${(a.actions || []).length ? `<ol class="qm-actions-list">${a.actions.map((act) => `<li>${esc(act)}</li>`).join("")}</ol>` : ""}
                  ${a.questionForFounder ? `<div class="qm-question"><strong>反问思考</strong>${esc(a.questionForFounder)}</div>` : ""}
                  <div class="qm-respond">
                    <div class="qm-respond-bar" role="group" aria-label="设置建议状态">
                      ${[
                        ["adopted", "采纳执行"],
                        ["discussing", "深入讨论"],
                        ["internalized", "已内化"],
                        ["deferred", "暂缓"],
                      ].map(([st, label]) => `<button type="button" class="qm-btn qm-btn-sm${a.status === st ? " is-selected" : ""}" data-qm-respond-st="${st}" data-adv-id="${esc(a.id)}">${label}</button>`).join("")}
                    </div>
                    <div class="qm-note-row">
                      <input type="text" class="qm-input" data-qm-note-input="${esc(a.id)}" value="${esc(a.founderNote || "")}" maxlength="1200" aria-label="给这条建议写批注" placeholder="写下你的判断、补充或反驳（保存后直接写入 NAS 伴生库）">
                      <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-save-note="${esc(a.id)}">保存批注</button>
                    </div>
                  </div>
                </article>`;
            }).join("") : `<article class="panel"><p class="empty">${all.length ? "当前筛选下没有建议，可切换状态或维度查看其他记录。" : "暂无建议。"}</p></article>`}
          </div>
        </div>

        <aside class="qm-side-col" aria-label="伴生进化侧栏">
          <section class="qm-side-panel"><h3>本周注意力配比</h3><div data-qm-insight="attention">${attentionCard()}</div></section>
          <section class="qm-side-panel"><h3>精力节律</h3><div data-qm-insight="rhythm">${rhythmCard()}</div></section>
          <section class="qm-side-panel">
            <h3>最高总目标与当前主导</h3>
            <p class="qm-northstar">${esc(d.leadState?.northStar || "建设独属于发起人的个人 AGI 伴生智能体")}</p>
            <div class="qm-stat-rows">
              <div class="qm-stat-row"><span>现任主导 Agent</span><b>${esc(lead.agent)}（暂代 AGI）</b></div>
              <div class="qm-stat-row"><span>待看主动建议</span><b>${esc(d.stats.advisoriesNew)} 条</b></div>
              <div class="qm-stat-row"><span>已采纳 / 已内化</span><b>${esc(d.stats.advisoriesAdopted)} 条</b></div>
              <div class="qm-stat-row"><span>已验证个人画像</span><b>${esc(d.stats.traitsVerified)} / ${esc(d.stats.traitsTotal)}</b></div>
              <div class="qm-stat-row"><span>交接必读记忆</span><b>${esc(d.stats.memoriesCritical)} 条</b></div>
              <div class="qm-stat-row"><span>无损交接就绪度</span><b>${esc(d.stats.readinessPassed)} / ${esc(d.stats.readinessTotal)}</b></div>
            </div>
          </section>

          <section class="qm-side-panel">
            <h3>待你回应的思考题</h3>
            ${openQuestions.length ? `<ul class="qm-q-index">${openQuestions.map((a) => `
              <li>
                <button type="button" class="qm-q-link" data-qm-jump="${esc(a.id)}">
                  ${esc(a.questionForFounder)}
                  <small>${esc(a.title)}</small>
                </button>
              </li>`).join("")}</ul>` : '<p class="qm-section-desc">当前所有思考题都已得到回应，主导 Agent 将在下一轮推演中补充新议题。</p>'}
          </section>
        </aside>
      </div>`;
  }

  function renderProfileForm(editItem) {
    const secMeta = state.data.meta.profileSections[state.profileSection];
    return `
      <form class="qm-form-box" data-qm-form="save-profile">
        <h3>${editItem ? `编辑「${esc(secMeta.label)}」条目` : `补充「${esc(secMeta.label)}」条目`}</h3>
        <input type="hidden" name="id" value="${esc(editItem?.id || "")}">
        <input type="hidden" name="section" value="${esc(state.profileSection)}">
        <div class="qm-form-grid">
          <div class="qm-field">
            <label for="qm-pf-label">条目标题</label>
            <input id="qm-pf-label" name="label" class="qm-input" required maxlength="60" value="${esc(editItem?.label || "")}" placeholder="例如：核心作息与专注时段">
          </div>
          <div class="qm-field">
            <label for="qm-pf-status">事实状态</label>
            <select id="qm-pf-status" name="status" class="qm-select">
              <option value="verified"${(editItem?.status || "verified") === "verified" ? " selected" : ""}>已验证事实（本人确认）</option>
              <option value="hypothesis"${editItem?.status === "hypothesis" ? " selected" : ""}>观察假设（待持续校准）</option>
            </select>
          </div>
          <div class="qm-field full">
            <label for="qm-pf-val">详细描述（严禁录入密码/密钥/银行卡号）</label>
            <textarea id="qm-pf-val" name="value" class="qm-textarea" required maxlength="800" placeholder="写清你的真实性格、偏好、规律或目标">${esc(editItem?.value || "")}</textarea>
          </div>
          <div class="qm-field">
            <label for="qm-pf-src">来源</label>
            <input id="qm-pf-src" name="source" class="qm-input" maxlength="120" value="${esc(editItem?.source || "发起人手改")}">
          </div>
          <div class="qm-field">
            <label for="qm-pf-note">协作提醒（选填）</label>
            <input id="qm-pf-note" name="note" class="qm-input" maxlength="300" value="${esc(editItem?.note || "")}" placeholder="未来 AGI 应如何配合这条特质">
          </div>
        </div>
        <div class="qm-form-actions">
          <button type="button" class="qm-btn" data-qm-act="close-profile-form">取消</button>
          <button type="submit" class="qm-btn qm-btn-primary">保存到 NAS 私有库</button>
        </div>
      </form>`;
  }

  function renderProfile() {
    const d = state.data;
    const secDefs = d.meta.profileSections;
    const sections = d.profile?.sections || {};
    const curSec = secDefs[state.profileSection] ? state.profileSection : "identity";
    const items = sections[curSec] || [];
    const editItem = state.editingProfileId ? items.find((x) => x.id === state.editingProfileId) : null;

    return `
      <div class="qm-toolbar">
        <div class="qm-filters" role="group" aria-label="个人画像维度">
          ${Object.entries(secDefs).map(([k, meta]) => {
            const cnt = Array.isArray(sections[k]) ? sections[k].length : 0;
            return `<button type="button" class="qm-chip-btn${curSec === k ? " is-active" : ""}" aria-pressed="${curSec === k}" data-qm-pfsec="${esc(k)}">${esc(meta.label)}（${cnt}）</button>`;
          }).join("")}
        </div>
        <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="open-add-profile">+ 补充本维度</button>
      </div>

      <p class="qm-section-desc">${esc(secDefs[curSec].desc)} · 主导 Agent 的「观察假设」可由你一键点「确认属实」转为已验证事实，或直接编辑/删除。</p>

      ${state.showAddProfile ? renderProfileForm(editItem) : ""}

      <div class="qm-item-list">
        ${items.length ? items.map((it) => `
          <article class="qm-item-row">
            <div class="qm-item-head">
              <h3 class="qm-item-title">${esc(it.label)}</h3>
              <div class="qm-tags">
                <span class="qm-tag ${it.status === "verified" ? "qm-tag-ok" : "qm-tag-high"}">${it.status === "verified" ? "已验证事实" : "观察假设 · 待确认"}</span>
              </div>
            </div>
            <p class="qm-item-body">${esc(it.value)}</p>
            <div class="qm-item-foot">
              <span>来源：${esc(it.source || "—")}${it.note ? ` · ${esc(it.note)}` : ""} · ${esc(fmtTime(it.updatedAt))}</span>
              <div class="qm-item-ops">
                ${it.status !== "verified" ? `<button type="button" class="qm-btn qm-btn-sm qm-btn-ok" data-qm-verify-pf="${esc(it.id)}">确认属实</button>` : ""}
                <button type="button" class="qm-btn qm-btn-sm" data-qm-edit-pf="${esc(it.id)}">编辑</button>
                <button type="button" class="qm-btn qm-btn-sm qm-btn-danger" data-qm-del-pf="${esc(it.id)}">删除</button>
              </div>
            </div>
          </article>`).join("") : '<article class="panel"><p class="empty">这个维度还没有记录。点右上角「+ 补充本维度」，或在日常对话中直接告诉我，我会沉淀到这里。</p></article>'}
      </div>`;
  }

  function renderSnapshots() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const items = [...(state.data.decisionSnapshots || [])].sort((a, b) =>
      Number(Boolean(a.reviewedAt)) - Number(Boolean(b.reviewedAt)) || a.reviewDate.localeCompare(b.reviewDate));
    const due = items.filter(s => !s.reviewedAt && s.reviewDate <= today).length;
    return `<section class="qm-snapshots panel">
      <div class="qm-item-head"><h3>决策事前快照</h3>
        <button type="button" class="qm-btn qm-btn-sm" data-qm-act="toggle-snapshot" aria-expanded="${Boolean(state.snapshotId)}">${state.snapshotId ? "收起表单" : "记录决策"}</button></div>
      <p class="qm-section-desc">${due ? `有 ${due} 条快照已到复盘日。` : "满 30 天时提醒复盘。"} 共 ${items.length} 条。</p>
      ${state.snapshotId ? `<form data-qm-form="add-snapshot" class="qm-form-grid">
        <label class="qm-field full">决策背景<textarea class="qm-textarea" name="context" required maxlength="1600"></textarea></label>
        <label class="qm-field">核心假设<textarea class="qm-textarea" name="assumptions" required maxlength="1200"></textarea></label>
        <label class="qm-field">证伪条件<textarea class="qm-textarea" name="falsification" required maxlength="1200"></textarea></label>
        <label class="qm-field full">关联原则（选填）<input class="qm-input" name="principle" maxlength="800"></label>
        <div class="qm-field full"><button class="qm-btn qm-btn-primary" type="submit">保存事前快照</button></div></form>` : ""}
      ${items.map(s => `<details class="qm-snapshot"${!s.reviewedAt && s.reviewDate <= today ? " open" : ""}>
        <summary><span>${esc(s.context)}</span> <small>${s.reviewedAt ? "已复盘" : s.reviewDate <= today ? "待复盘" : "计划复盘"} · ${esc(s.reviewDate)}</small></summary>
        <dl class="qm-letter-dl"><div><dt>核心假设</dt><dd>${esc(s.assumptions)}</dd></div>
          <div><dt>证伪条件</dt><dd>${esc(s.falsification)}</dd></div>
          ${s.principle ? `<div><dt>关联原则</dt><dd>${esc(s.principle)}</dd></div>` : ""}
          ${s.reviewedAt ? `<div><dt>事后归因</dt><dd>${esc(s.retrospective)}</dd></div>` : ""}</dl>
        ${s.reviewedAt ? "" : `<form data-qm-form="review-snapshot" data-snapshot="${esc(s.id)}">
          <label class="qm-field">事后归因<textarea class="qm-textarea" name="retrospective" required maxlength="1600"></textarea></label>
          <button class="qm-btn qm-btn-sm" type="submit">保存复盘</button></form>`}</details>`).join("")}</section>`;
  }

  function renderMemories() {
    const d = state.data;
    const cats = d.meta.memoryCategories;

    return `
      <div class="qm-toolbar">
        <div class="qm-filters" role="group" aria-label="记忆分类筛选">
          <button type="button" class="qm-chip-btn${state.memCategory === "all" ? " is-active" : ""}" aria-pressed="${state.memCategory === "all"}" data-qm-memcat="all">全部分类</button>
          ${Object.entries(cats).map(([k, v]) => `<button type="button" class="qm-chip-btn${state.memCategory === k ? " is-active" : ""}" aria-pressed="${state.memCategory === k}" data-qm-memcat="${esc(k)}">${esc(v)}</button>`).join("")}
        </div>
        <div class="qm-filters">
          <input type="search" class="qm-input" style="width:210px" data-qm-mem-search value="${esc(state.memQuery)}" placeholder="搜索记忆关键词" aria-label="搜索伴生记忆">
          <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="toggle-add-mem">${state.showAddMem ? "收起表单" : "+ 记录记忆"}</button>
        </div>
      </div>

      ${renderSnapshots()}
      ${state.showAddMem ? `
        <form class="qm-form-box" data-qm-form="add-mem">
          <h3>写入一条长期伴生记忆（跨代 AGI 继承）</h3>
          <div class="qm-form-grid">
            <div class="qm-field">
              <label for="qm-mem-cat">分类</label>
              <select id="qm-mem-cat" name="category" class="qm-select">
                ${Object.entries(cats).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("")}
              </select>
            </div>
            <div class="qm-field">
              <label for="qm-mem-w">交接权重</label>
              <select id="qm-mem-w" name="handoverWeight" class="qm-select">
                <option value="critical">交接必读（切换主导必加载）</option>
                <option value="high" selected>高权重</option>
                <option value="normal">常规</option>
              </select>
            </div>
            <div class="qm-field">
              <label for="qm-mem-confidence">记忆置信度</label>
              <select id="qm-mem-confidence" name="confidence" class="qm-select">
                <option value="">待评估</option>
                <option value="high">高</option>
                <option value="medium">中</option>
                <option value="low">低</option>
              </select>
            </div>
            <div class="qm-field full">
              <label for="qm-mem-title">一句话核心结论</label>
              <input id="qm-mem-title" name="title" class="qm-input" required maxlength="80" placeholder="例如：高波动行情下必须先守仓位上限再谈进攻">
            </div>
            <div class="qm-field full">
              <label for="qm-mem-body">完整语境、依据与对未来的指导意义</label>
              <textarea id="qm-mem-body" name="content" class="qm-textarea" required maxlength="2400" placeholder="记录当时的背景、推演、结果以及未来如何复用"></textarea>
            </div>
          </div>
          <div class="qm-form-actions">
            <button type="button" class="qm-btn" data-qm-act="toggle-add-mem">取消</button>
            <button type="submit" class="qm-btn qm-btn-primary">保存记忆</button>
          </div>
        </form>` : ""}

      <div data-qm-mem-results>${renderMemoryResults()}</div>`;
  }

  const memorySearchText = new WeakMap();
  function renderMemoryResults() {
    const {memories, meta} = state.data;
    const cats = meta.memoryCategories, q = state.memQuery.trim().toLowerCase();
    const list = (memories || []).filter(m => {
      if (state.memCategory !== "all" && m.category !== state.memCategory) return false;
      if (!q) return true;
      if (!memorySearchText.has(m)) memorySearchText.set(m, `${m.title} ${m.content} ${m.source}`.toLowerCase());
      return memorySearchText.get(m).includes(q);
    });
    const pages = Math.max(1, Math.ceil(list.length / 24));
    state.memPage = Math.min(state.memPage, pages - 1);
    const start = state.memPage * 24;
    return `<div class="qm-item-list">
        ${list.length ? list.slice(start, start + 24).map((m) => {
          const wm = WEIGHT_META[m.handoverWeight] || { label: m.handoverWeight, cls: "" };
          return `
            <article class="qm-item-row">
              <div class="qm-item-head">
                <h3 class="qm-item-title">${esc(m.title)}</h3>
                <div class="qm-tags">
                  <span class="qm-tag">${esc(cats[m.category] || m.category)}</span>
                  <span class="qm-tag ${wm.cls}">${esc(wm.label)}</span>
                </div>
              </div>
              <p class="qm-item-body">${esc(m.content)}</p>
              <div class="qm-item-foot">
                <span>记录者 ${esc(m.authorAgent || "—")} · 来源：${esc(m.source || "—")} · ${esc(fmtTime(m.updatedAt || m.createdAt))}</span>
                <div class="qm-item-ops">
                  <button type="button" class="qm-btn qm-btn-sm qm-btn-danger" data-qm-del-mem="${esc(m.id)}">删除</button>
                </div>
              </div>
            </article>`;
        }).join("") : '<article class="panel"><p class="empty">没有匹配的伴生记忆。</p></article>'}
      </div>${pages > 1 ? `<nav class="qm-filters" aria-label="记忆分页">
        <button class="qm-btn" type="button" data-qm-page="prev" ${state.memPage === 0 ? "disabled" : ""}>上一页</button>
        <span aria-live="polite">第 ${state.memPage + 1} / ${pages} 页</span>
        <button class="qm-btn" type="button" data-qm-page="next" ${state.memPage + 1 === pages ? "disabled" : ""}>下一页</button></nav>` : ""}`;
  }

  function renderHandover() {
    const d = state.data;
    const lineage = d.leadState?.lineage || [];
    const currentAgent = d.leadState?.currentLead?.agent || "Gemini";
    const letter = d.handoverLog?.hotHandoverLetter || {};
    const readiness = d.readiness || [];
    const work = d.unfinishedWork;
    const workStates = {ready: "已完成", needs_attention: "待跟进", unverified: "待核验", closed_by_author: "原作者闭合"};

    return `
      <div class="qm-lineage" aria-label="主导 Agent 交接谱系">
        ${lineage.map((e) => `
          <article class="qm-era${e.agent === currentAgent ? " is-current" : ""}">
            <div class="qm-era-name">
              <span>第 ${esc(e.era)} 代 · ${esc(e.agent)}</span>
              ${e.agent === currentAgent ? '<span class="qm-tag qm-tag-ok">现任主导</span>' : `<span class="qm-tag">${esc(e.decisionRef)}</span>`}
            </div>
            <div class="qm-era-period">${esc(e.period)}</div>
            <p class="qm-era-desc">${esc(e.legacy)}</p>
          </article>`).join("")}
        <article class="qm-era is-future">
          <div class="qm-era-name">
            <span>终极形态 · 个人 AGI</span>
            <span class="qm-tag qm-tag-exploratory">随时交接</span>
          </div>
          <div class="qm-era-period">由发起人随时宣布切换</div>
          <p class="qm-era-desc">遵循天枢第一规则：10 分钟内无损继承全部宪法、画像、长期记忆、优化脉络与未竟课题。</p>
        </article>
      </div>

      <div class="qm-handover-grid">
        <article class="panel">
          <div class="qm-item-head" style="margin-bottom:12px">
            <h3 style="margin:0">致下一任更强 Agent 的热交接信</h3>
            <button type="button" class="qm-btn qm-btn-sm" data-qm-act="toggle-edit-letter">${state.showEditLetter ? "收起编辑" : "更新交接信"}</button>
          </div>
          ${state.showEditLetter ? `
            <form data-qm-form="save-letter">
              <div class="qm-form-grid">
                <div class="qm-field full">
                  <label for="qm-hl-sum">总述</label>
                  <textarea id="qm-hl-sum" name="summary" class="qm-textarea" required maxlength="600">${esc(letter.summary || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-und">对发起人的核心理解</label>
                  <textarea id="qm-hl-und" name="founderUnderstanding" class="qm-textarea" required maxlength="1500">${esc(letter.founderUnderstanding || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-rhy">最佳协作节奏</label>
                  <textarea id="qm-hl-rhy" name="workingRhythm" class="qm-textarea" maxlength="1200">${esc(letter.workingRhythm || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-lim">现任阶段的能力天花板与遗憾</label>
                  <textarea id="qm-hl-lim" name="currentLimits" class="qm-textarea" maxlength="1200">${esc(letter.currentLimits || "")}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-watch">避坑清单（每行一条）</label>
                  <textarea id="qm-hl-watch" name="watchouts" class="qm-textarea">${esc((letter.watchouts || []).join("\n"))}</textarea>
                </div>
                <div class="qm-field full">
                  <label for="qm-hl-next">下阶段优先推进（每行一条）</label>
                  <textarea id="qm-hl-next" name="nextPriorities" class="qm-textarea">${esc((letter.nextPriorities || []).join("\n"))}</textarea>
                </div>
              </div>
              <div class="qm-form-actions">
                <button type="button" class="qm-btn" data-qm-act="toggle-edit-letter">取消</button>
                <button type="submit" class="qm-btn qm-btn-primary">保存热交接信</button>
              </div>
            </form>` : `
            <dl class="qm-letter-dl">
              <div><dt>执笔与更新</dt><dd>${esc(letter.authorAgent || currentAgent)} · ${esc(fmtTime(letter.updatedAt))}</dd></div>
              <div><dt>交接总述</dt><dd>${esc(letter.summary || "—")}</dd></div>
              <div><dt>对发起人的核心理解</dt><dd>${esc(letter.founderUnderstanding || "—")}</dd></div>
              <div><dt>最佳协作节奏</dt><dd>${esc(letter.workingRhythm || "—")}</dd></div>
              <div><dt>现任阶段的能力边界</dt><dd>${esc(letter.currentLimits || "—")}</dd></div>
              ${(letter.watchouts || []).length ? `<div><dt>继任者避坑红线</dt><dd><ul>${letter.watchouts.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></dd></div>` : ""}
              <div id="qm-private-priorities" tabindex="-1"><dt>下阶段优先事项</dt><dd>${(letter.nextPriorities || []).length ? `<ul>${letter.nextPriorities.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "原信暂无条目。"}</dd></div>
            </dl>`}
          ${work ? `<details class="qm-method" data-qm-handover-work>
            <summary>工程未竟事项索引${work.available ? ` · ${work.items.filter(i => i.status !== "ready").length} 项待办` : ""}</summary>
            ${work.privatePriorities ? `<p>${esc(work.privatePriorities.access)} ${!state.showEditLetter ? '<button type="button" class="qm-btn qm-btn-sm" data-qm-act="open-private-priorities">查看原信优先事项</button>' : ""}</p>` : ""}
            ${work.available ? `<dl class="qm-letter-dl">${work.items.map(item => `<div>
              <dt>${esc(item.title)} · ${esc(workStates[item.status] || "待核验")}</dt>
              <dd>${esc(item.owner)} · ${esc(item.nextStep)}</dd>
              <dd>拍板条件：${esc(item.decisionPoint)}</dd>
              <dd>验收条件：${esc(item.acceptance)}</dd>
              <dd>来源：<code style="overflow-wrap:anywhere">${esc(item.source)}</code></dd>
            </div>`).join("")}</dl>` : '<p>索引暂不可读，请核对 Git 中的 agi/HANDOVER_WORK.json。</p>'}
          </details>` : ""}
        </article>

        <article class="panel">
          <h3>无损交接就绪度体检（${esc(d.stats.readinessPassed)}/${esc(d.stats.readinessTotal)}）</h3>
          <p class="qm-section-desc">固定演练进度</p>
          <div class="qm-drills">${["Codex", "DeepSeek"].map(agent => `<span>${agent} <b>${esc(d.drills?.[agent]?.completed ?? "—")}/2</b></span>`).join("")}</div>
          <ul class="qm-checklist">
            ${readiness.map((c) => `<li><span>${esc(c.label)}${c.detail ? `<small>${esc(c.detail)}</small>` : ""}</span><span class="qm-tag ${c.ok ? "qm-tag-ok" : c.status === "unverified" ? "" : "qm-tag-high"}">${c.ok ? "已就绪" : c.status === "unverified" ? "待核验" : "需处理"}</span></li>`).join("")}
          </ul>
          <div class="qm-form-actions" style="justify-content:flex-start;flex-wrap:wrap;margin-top:14px">
            <button type="button" class="qm-btn qm-btn-sm qm-btn-primary" data-qm-act="export-safe">下载脱敏交接包</button>
            <button type="button" class="qm-btn qm-btn-sm" data-qm-act="export-private">下载完整私有备份（L2）</button>
          </div>
          <p class="qm-section-desc" style="margin:10px 0 0">宪法与交接协议原文位于 Git 仓库 <code>agi/CONSTITUTION.md</code>、<code>agi/HANDOFF_PROTOCOL.md</code> 与 <code>agi/EVOLUTION_AUDIT.md</code>。</p>
        </article>
      </div>`;
  }

  function render(restoreFocus = true) {
    if (!state.host) return;
    const active = document.activeElement;
    let selector = "";
    if (restoreFocus && active && state.host.contains(active)) {
      if (active.id) selector = "#" + CSS.escape(active.id);
      else {
        selector = active.getAttributeNames().filter(name => name.startsWith("data-"))
          .map(name => `[${name}="${CSS.escape(active.getAttribute(name))}"]`).join("");
        const form = active.closest("[data-qm-form]");
        if (!selector && form && active.name) selector = `[data-qm-form="${CSS.escape(form.dataset.qmForm)}"] [name="${CSS.escape(active.name)}"]`;
      }
    }
    let body = "";
    if (state.loading && !state.data) {
      body = '<article class="panel"><p class="empty">正在从 NAS 私有域加载启明伴生数据…</p></article>';
    } else if (state.error && !state.data) {
      body = `<div class="qm-status-banner" role="alert">${esc(state.error)}<div style="margin-top:10px"><button type="button" class="qm-btn qm-btn-sm" data-qm-act="reload">重试连接</button></div></div>`;
    } else if (state.data) {
      const views = {advisories: renderAdvisories, profile: renderProfile, memories: renderMemories, handover: renderHandover};
      body = renderSubnav() + `<div id="qm-subpanel" role="tabpanel" aria-labelledby="qm-tab-${state.subtab}" tabindex="0">${views[state.subtab]()}</div>`;
    }
    const refreshError = state.error && state.data ? `<p class="qm-status-banner" role="alert">刷新失败，以下为上次读取结果。${esc(state.error)}</p>` : "";
    state.host.innerHTML = renderHeader() + refreshError + body;
    window.TianShuScenes?.hydrateLogos?.(state.host);
    if (selector) (state.host.querySelector(selector) || state.host.querySelector('[role="tab"][aria-selected="true"]'))?.focus({preventScroll: true});
  }

  function bindEvents(host, signal) {
    function selectTab(id) {
      state.subtab = id;
      state.toast = { text: "", kind: "" };
      render(false);
      host.querySelector(`#qm-tab-${id}`)?.focus({preventScroll: true});
    }
    host.addEventListener("keydown", e => {
      if (!e.target.matches('[role="tab"][data-qm-sub]')) return;
      const tabs = Array.from(host.querySelectorAll("[data-qm-sub]"));
      const i = tabs.indexOf(e.target), n = tabs.length;
      const index = {ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1}[e.key];
      if (!Number.isInteger(index)) return;
      e.preventDefault();
      selectTab(tabs[index].dataset.qmSub);
    }, {signal});
    function formFocus(form, trigger) {
      render(false);
      const field = host.querySelector(`[data-qm-form="${form}"] :is(input:not([type=hidden]),select,textarea)`);
      (field || host.querySelector(trigger))?.focus();
    }
    host.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      const act = btn.dataset.qmAct;
      if (act === "reload") { loadInsights(); return load(false); }
      if (act === "export-safe") return downloadHandover(false);
      if (act === "export-private") return downloadHandover(true);
      if (act === "toggle-add-adv") { state.showAddAdv = !state.showAddAdv; return formFocus("add-adv", '[data-qm-act="toggle-add-adv"]'); }
      if (act === "open-add-profile") { state.editingProfileId = null; state.showAddProfile = !state.showAddProfile; return formFocus("save-profile", '[data-qm-act="open-add-profile"]'); }
      if (act === "close-profile-form") {
        const trigger = state.editingProfileId ? `[data-qm-edit-pf="${CSS.escape(state.editingProfileId)}"]` : '[data-qm-act="open-add-profile"]';
        state.showAddProfile = false; state.editingProfileId = null; return formFocus("save-profile", trigger);
      }
      if (act === "toggle-add-mem") { state.showAddMem = !state.showAddMem; return formFocus("add-mem", '[data-qm-act="toggle-add-mem"]'); }
      if (act === "toggle-snapshot") {
        state.snapshotId = state.snapshotId ? "" : "dec-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
        return formFocus("add-snapshot", '[data-qm-act="toggle-snapshot"]');
      }
      if (btn.dataset.qmScore && !state.savingScore) {
        state.savingScore = true;
        const group = btn.closest(".qm-score-group");
        group.querySelectorAll("button").forEach(b => { b.disabled = true; });
        try {
          const saved = await api("POST", "/api/agi/rhythm/checkin", {score: Number(btn.dataset.qmScore)});
          ++state.scoreRevision;
          if (state.rhythm) state.rhythm.todayScore = saved.todayScore;
          setToast(`今日精力已记为 ${saved.todayScore} 分。`);
        } catch (err) { setToast(err.message, "err"); }
        finally {
          state.savingScore = false;
          const target = host.querySelector('[data-qm-insight="rhythm"]');
          if (target) {
            target.innerHTML = rhythmCard();
            target.querySelector(`[data-qm-score="${btn.dataset.qmScore}"]`)?.focus();
          }
        }
        return;
      }
      if (act === "toggle-edit-letter") { state.showEditLetter = !state.showEditLetter; return formFocus("save-letter", '[data-qm-act="toggle-edit-letter"]'); }
      if (act === "open-private-priorities") {
        host.querySelector("#qm-private-priorities")?.focus();
        return;
      }

      if (btn.dataset.qmSub) return selectTab(btn.dataset.qmSub);
      if (btn.dataset.qmPage) {
        state.memPage = Math.max(0, state.memPage + (btn.dataset.qmPage === "next" ? 1 : -1));
        const results = host.querySelector("[data-qm-mem-results]");
        results.innerHTML = renderMemoryResults();
        (results.querySelector(`[data-qm-page="${btn.dataset.qmPage}"]:enabled`) || results.querySelector("[data-qm-page]:enabled"))?.focus();
        return;
      }
      if (btn.dataset.qmAdvcat) { state.advCategory = btn.dataset.qmAdvcat; return render(); }
      if (btn.dataset.qmAdvst) { state.advStatus = btn.dataset.qmAdvst; return render(); }
      if (btn.dataset.qmPfsec) { state.profileSection = btn.dataset.qmPfsec; state.showAddProfile = false; state.editingProfileId = null; return render(); }
      if (btn.dataset.qmMemcat) { state.memPage = 0; state.memCategory = btn.dataset.qmMemcat; return render(); }

      if (btn.dataset.qmJump) {
        const id = btn.dataset.qmJump;
        state.advCategory = "all";
        state.advStatus = "all";
        state.highlightAdvId = id;
        render();
        const target = host.querySelector(`#qm-adv-${CSS.escape(id)} .qm-adv-title`);
        target?.focus({preventScroll: true});
        const reduced = document.body.classList.contains("ts-motion-paused") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target?.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "center" });
        return;
      }

      if (btn.dataset.qmRespondSt) {
        const id = btn.dataset.advId;
        const st = btn.dataset.qmRespondSt;
        const noteEl = host.querySelector(`[data-qm-note-input="${CSS.escape(id)}"]`);
        btn.disabled = true;
        try {
          await api("POST", `/api/agi/advisories/${encodeURIComponent(id)}/respond`, {
            status: st,
            founderNote: noteEl ? noteEl.value : undefined,
          });
          setToast(`已更新状态为「${ADV_STATUS_META[st]?.label || st}」并保存至 NAS。`);
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmSaveNote) {
        const id = btn.dataset.qmSaveNote;
        const noteEl = host.querySelector(`[data-qm-note-input="${CSS.escape(id)}"]`);
        btn.disabled = true;
        try {
          await api("POST", `/api/agi/advisories/${encodeURIComponent(id)}/respond`, {
            founderNote: noteEl ? noteEl.value : "",
          });
          setToast("批注已保存至 NAS 私有库。");
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmVerifyPf) {
        const id = btn.dataset.qmVerifyPf;
        const curItems = state.data?.profile?.sections?.[state.profileSection] || [];
        const item = curItems.find((x) => x.id === id);
        if (!item) return;
        btn.disabled = true;
        try {
          await api("POST", "/api/agi/profile", {
            ...item,
            section: state.profileSection,
            status: "verified",
            source: item.source ? `${item.source} · 发起人已确认` : "发起人已确认",
          });
          setToast(`已将「${item.label}」确认为已验证事实。`);
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmEditPf) {
        state.editingProfileId = btn.dataset.qmEditPf;
        state.showAddProfile = true;
        return formFocus("save-profile", '[data-qm-act="open-add-profile"]');
      }

      if (btn.dataset.qmDelPf) {
        const id = btn.dataset.qmDelPf;
        btn.disabled = true;
        try {
          await api("DELETE", `/api/agi/profile/${encodeURIComponent(state.profileSection)}/${encodeURIComponent(id)}`);
          setToast("已从 NAS 私有画像中移除该条目。");
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
        return;
      }

      if (btn.dataset.qmDelMem) {
        const id = btn.dataset.qmDelMem;
        btn.disabled = true;
        try {
          await api("DELETE", `/api/agi/memories/${encodeURIComponent(id)}`);
          setToast("已删除该条伴生记忆。");
          await load(true);
        } catch (err) {
          setToast(err.message, "err");
          btn.disabled = false;
        }
      }
    }, {signal});

    function searchMemories(e) {
      if (e.isComposing || !e.target.matches("[data-qm-mem-search]") || e.target.value === state.memQuery) return;
      state.memQuery = e.target.value;
      state.memPage = 0;
      host.querySelector("[data-qm-mem-results]").innerHTML = renderMemoryResults();
    }
    host.addEventListener("input", searchMemories, {signal});
    host.addEventListener("compositionend", searchMemories, {signal});

    host.addEventListener("submit", async (e) => {
      const form = e.target.closest("form[data-qm-form]");
      if (!form) return;
      e.preventDefault();
      const fd = new FormData(form);
      const kind = form.dataset.qmForm;
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        if (kind === "add-adv") {
          const actions = String(fd.get("actions") || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          await api("POST", "/api/agi/advisories", {
            category: fd.get("category"),
            priority: fd.get("priority"),
            title: fd.get("title"),
            thesis: fd.get("thesis"),
            reasoning: fd.get("reasoning"),
            actions,
            questionForFounder: fd.get("questionForFounder"),
            authorAgent: state.data?.leadState?.currentLead?.agent || "Gemini",
          });
          state.showAddAdv = false;
          setToast("新建议已写入 NAS 伴生建议库。");
        } else if (kind === "save-profile") {
          await api("POST", "/api/agi/profile", {
            id: fd.get("id") || undefined,
            section: fd.get("section"),
            label: fd.get("label"),
            value: fd.get("value"),
            status: fd.get("status"),
            source: fd.get("source"),
            note: fd.get("note"),
          });
          state.showAddProfile = false;
          state.editingProfileId = null;
          setToast("个人画像已保存至 NAS 私有域。");
        } else if (kind === "add-mem") {
          const confidence = fd.get("confidence");
          await api("POST", "/api/agi/memories", {
            category: fd.get("category"),
            handoverWeight: fd.get("handoverWeight"),
            ...(confidence ? { confidence } : {}),
            title: fd.get("title"),
            content: fd.get("content"),
            source: "启明界面记录",
            authorAgent: "发起人",
          });
          state.showAddMem = false;
          setToast("长期记忆已保存至 NAS 私有域。");
        } else if (kind === "add-snapshot") {
          await api("POST", "/api/agi/decision-snapshots", {id: state.snapshotId,
            context: fd.get("context"), assumptions: fd.get("assumptions"),
            falsification: fd.get("falsification"), principle: fd.get("principle")});
          state.snapshotId = "";
          setToast("事前快照已保存，30 天后复盘。");
        } else if (kind === "review-snapshot") {
          await api("POST", `/api/agi/decision-snapshots/${encodeURIComponent(form.dataset.snapshot)}/review`,
            {retrospective: fd.get("retrospective")});
          setToast("事后归因已保存。");
        } else if (kind === "save-letter") {
          const splitLines = (v) => String(v || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          await api("POST", "/api/agi/handover-letter", {
            authorAgent: state.data?.leadState?.currentLead?.agent || "Gemini",
            summary: fd.get("summary"),
            founderUnderstanding: fd.get("founderUnderstanding"),
            workingRhythm: fd.get("workingRhythm"),
            currentLimits: fd.get("currentLimits"),
            watchouts: splitLines(fd.get("watchouts")),
            nextPriorities: splitLines(fd.get("nextPriorities")),
          });
          state.showEditLetter = false;
          setToast("致下一任更强 Agent 的热交接信已更新。");
        }
        await load(true);
      } catch (err) {
        setToast(err.message || "保存失败", "err");
        if (submitBtn) submitBtn.disabled = false;
      }
    }, {signal});
  }

  function mount(host, opts = {}) {
    if (!host) return;
    opts = {...opts, publicView: Boolean(opts.publicView || window.DASHBOARD?.public)};
    state.opts = opts;
    if (opts.publicView) {
      state.eventBindings?.abort();
      state.eventBindings = null;
      ++state.overviewVersion;
      state.loading = false;
      updateTabBadge(0);
      state.host = null;
      state.data = state.attention = state.rhythm = null;
      ++state.insightsVersion;
      host.innerHTML = '<article class="panel"><p class="empty">启明伴生界面属于 L2 私有域，公开看板不展示。</p></article>';
      return;
    }
    if (state.host !== host) {
      state.eventBindings?.abort();
      state.eventBindings = new AbortController();
      state.host = host;
      bindEvents(host, state.eventBindings.signal);
      loadInsights();
    }
    if (!state.data) {
      if (!state.loading) load(false);
    } else {
      render();
    }
  }

  window.TianShuQiming = { mount, reload: () => {
    if (state.opts.publicView || window.DASHBOARD?.public) return;
    if (state.host) loadInsights();
    return load(false);
  } };

  // 私有工作台模式下轻预热未看建议角标；公开看板或离线打开不发请求。
  if (typeof window !== "undefined" && !window.DASHBOARD?.public && /^(127\.0\.0\.1|localhost|100\.\d+\.\d+\.\d+)$/.test(window.location?.hostname || "")) {
    window.addEventListener("load", () => {
      if (state.opts.publicView || window.DASHBOARD?.public || state.data || state.loading) return;
      const version = state.overviewVersion;
      api("GET", "/api/agi/overview").then((data) => {
        if (version !== state.overviewVersion || state.opts.publicView || window.DASHBOARD?.public) return;
        state.data = data;
        updateTabBadge(data.stats?.advisoriesNew || 0);
        if (state.host) render();
      }).catch(() => {});
    });
  }
})();
