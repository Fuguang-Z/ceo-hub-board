(() => {
  'use strict';

  const DAY_MS = 86_400_000;
  const AUTO_POLL_MS = 30_000;
  const FOCUS_REFRESH_GAP_MS = 5_000;
  const RING_RADIUS = 7.2;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const HEADERS = { 'X-CEO-Hub': '1', Accept: 'application/json' };

  const AGENTS = {
    codex: { title: 'Codex', icon: 'chatgpt' },
    gemini: { title: 'Gemini', icon: 'antigravity' },
    deepseek: { title: 'DeepSeek', icon: 'deepseek' },
    claude: { title: 'Claude', icon: 'claude' },
  };

  const CODEX_PLANS = {
    free: 'Free',
    go: 'Go',
    plus: 'Plus',
    pro: 'Pro',
    team: 'Team',
    business: 'Business',
    enterprise: 'Enterprise',
    edu: 'Edu',
  };

  const UNITS = { 分钟: 60_000, 小时: 3_600_000, 天: DAY_MS };
  const COLUMNS = ['Agent 名称', '账号信息', '套餐', '套餐起止时间', '五小时额度', '周额度'];

  const isMetered = row => row.agent === 'deepseek' && row.account === '天枢 API';
  const isFreePlan = row => {
    if (!hasValue(row.plan)) return false;
    const raw = String(row.plan.value).trim().toLowerCase().replace(/\s+/g, ' ');
    return raw === 'free' || raw === 'free-tier' || raw === 'google ai free'
      || raw === 'antigravity starter quota' || raw === 'starter quota';
  };
  const isEmailText = text => typeof text === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
  const rowIdentityKey = row => `${row.agent || ''}:${row.account || row.placeholder || ''}`;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const pad = n => String(n).padStart(2, '0');

  const asDate = input => {
    const date = input ? new Date(input) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
  };

  const formatDateTime = date => (
    date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  );

  const formatClock = date => (
    pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
  );

  const formatCountdown = diffMs => {
    if (!Number.isFinite(diffMs)) return '重置未知';
    if (diffMs <= 0) return '即将重置';
    const totalMin = Math.floor(diffMs / 60_000);
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return `${days}天${hours}小时`;
    if (hours > 0) return `${hours}小时${mins}分`;
    if (totalMin >= 1) return `${totalMin}分钟`;
    return `${Math.max(1, Math.ceil(diffMs / 1000))}秒`;
  };

  const hasValue = metric => metric?.value != null && String(metric.value).trim() !== '';

  const normalizeWindowName = raw => {
    const supplied = typeof raw === 'string' && raw ? raw : '';
    return supplied.replace(/（已过期）$/, '').trim()
      .replace(/^(Claude\s+)?(\d+)\s*(小时|分钟|天)$/, (_, prefix, num, unit) => `${prefix ? 'Claude ' : ''}${num} ${unit}`);
  };

  const parseWindow = (quota, nowMs, { isCockpit = false } = {}) => {
    const supplied = typeof quota.name === 'string' && quota.name ? quota.name : '额度';
    const name = normalizeWindowName(supplied);
    const size = /^(?:Claude\s+)?(\d+) (分钟|小时|天)$/.exec(name);
    const duration = size ? Number(size[1]) * UNITS[size[2]] : null;
    const reset = asDate(quota.reset);
    const observed = asDate(quota.at);
    const used = typeof quota.used === 'number' && Number.isFinite(quota.used)
      ? Math.min(100, Math.max(0, quota.used))
      : null;
    const remaining = used === null ? null : Math.round(Math.min(100, Math.max(0, 100 - used)));
    const readyIdle = Boolean(isCockpit) && used === 0 && !reset && !supplied.endsWith('（已过期）');
    const expired = readyIdle
      ? false
      : reset
        ? nowMs >= reset.getTime()
        : supplied.endsWith('（已过期）') || Boolean(observed && duration && nowMs - observed.getTime() >= duration);
    return { name, duration, reset, observed, expired, readyIdle, used, remaining };
  };

  const resolveAccountDisplay = row => {
    const saved = (row.profile?.accountLabel || '').trim();
    const detected = (row.detectedEmail || '').trim();
    const valid = row.channel === '浏览器'
      ? email => /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,128}\.[A-Za-z]{2,24}$/.test(email) && email.length <= 96
      : isEmailText;
    if (valid(saved)) return { text: saved, isEmail: true, editValue: saved };
    if (valid(detected)) return { text: detected, isEmail: true, editValue: detected };
    if (saved) return { text: saved, isEmail: false, editValue: saved };
    const fallback = row.account || row.placeholder || '待填写邮箱';
    return { text: fallback, isEmail: false, editValue: '' };
  };

  const formatPlan = row => {
    if (row.pendingActivation) return { main: 'Pro 待开通', sub: '' };
    if (isMetered(row)) {
      let balanceText = '';
      if (hasValue(row.balance)) {
        const symbol = row.balance.currency === 'CNY' ? '¥' : row.balance.currency === 'USD' ? '$' : (row.balance.currency + ' ');
        balanceText = `余额 ${symbol}${Number(row.balance.value).toFixed(2)}`;
      }
      return { main: 'API 按量', sub: balanceText };
    }
    if (!hasValue(row.plan)) return { main: '待采集', sub: '' };
    const raw = String(row.plan.value).trim();
    if (row.agent === 'codex') {
      const lower = raw.toLowerCase();
      return { main: Object.hasOwn(CODEX_PLANS, lower) ? CODEX_PLANS[lower] : raw, sub: '', tier: lower };
    }
    if (/^google ai ultra 5x$/i.test(raw)) {
      return { main: 'Ultra 5x', sub: 'Google AI', tier: 'ultra' };
    }
    if (/^google ai ultra$/i.test(raw)) {
      return { main: 'Ultra', sub: 'Google AI', tier: 'ultra' };
    }
    if (isFreePlan(row)) {
      return { main: 'Free', sub: '', tier: 'free' };
    }
    const match = /^(.+?)[（(]([^()（）]+)[）)]$/.exec(raw);
    if (match) return { main: match[1].trim(), sub: match[2].trim(), tier: '' };
    return { main: raw, sub: '', tier: raw.toLowerCase() === 'free' ? 'free' : '' };
  };

  const browserUsageUrl = row => {
    const account = resolveAccountDisplay(row);
    if (row.channel !== '浏览器' || !row.browserUsage?.linked || !account.isEmail ||
        account.text.toLowerCase() !== row.browserUsage.linkedEmail) return null;
    const link = new URL('https://accounts.google.com/AccountChooser');
    const match = /^([^@]+)@gmail\.com$/i.exec(account.text);
    link.searchParams.set('Email', match ? match[1].replaceAll('.', '') + '@gmail.com' : account.text);
    link.searchParams.set('continue', 'https://gemini.google.com/usage');
    return link.href;
  };

  const daysUntilDate = isoDate => {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
    const [y, m, d] = isoDate.split('-').map(Number);
    // 统一按东八区（北京时间 UTC+08:00）自然日计算，与后端 BJT 口径严格一致。
    const cnNow = new Date(Date.now() + 8 * 3_600_000);
    const startToday = Date.UTC(cnNow.getUTCFullYear(), cnNow.getUTCMonth(), cnNow.getUTCDate());
    const target = Date.UTC(y, m - 1, d);
    return Math.round((target - startToday) / DAY_MS);
  };

  const createAgentLogo = (agent, channel) => {
    if (!Object.hasOwn(AGENTS, agent)) return null;
    const avatar = el('span', 'usage-avatar');
    avatar.setAttribute('aria-hidden', 'true');
    const img = el('img');
    const icon = agent === 'gemini' && channel === '浏览器' ? 'gemini' : AGENTS[agent].icon;
    img.src = `usage-icons/${icon}.png`;
    img.alt = '';
    img.width = 19;
    img.height = 19;
    avatar.append(img);
    return avatar;
  };

  const createSvgRing = (fraction, prevFraction) => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'usage-quota-ring');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');

    const track = document.createElementNS(SVG_NS, 'circle');
    track.setAttribute('class', 'usage-ring-track');
    track.setAttribute('cx', '10');
    track.setAttribute('cy', '10');
    track.setAttribute('r', String(RING_RADIUS));
    svg.append(track);

    const arc = document.createElementNS(SVG_NS, 'circle');
    arc.setAttribute('class', 'usage-ring-arc');
    arc.setAttribute('cx', '10');
    arc.setAttribute('cy', '10');
    arc.setAttribute('r', String(RING_RADIUS));
    arc.setAttribute('stroke-dasharray', RING_CIRCUMFERENCE.toFixed(2));

    const targetClamped = fraction === null ? 0 : Math.min(1, Math.max(0, fraction));
    const targetOffset = RING_CIRCUMFERENCE * (1 - targetClamped);

    const paused = document.body?.classList.contains('ts-motion-paused') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!paused && prevFraction !== null && prevFraction !== targetClamped) {
      const startOffset = RING_CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, prevFraction)));
      arc.setAttribute('stroke-dashoffset', startOffset.toFixed(2));
      requestAnimationFrame(() => {
        arc.setAttribute('stroke-dashoffset', targetOffset.toFixed(2));
      });
    } else {
      arc.setAttribute('stroke-dashoffset', targetOffset.toFixed(2));
    }
    svg.append(arc);
    return svg;
  };

  const init = () => {
    const panel = document.getElementById('agent-usage-panel');
    if (!panel || !/^(localhost|127\.0\.0\.1|100\.\d+\.\d+\.\d+)$/.test(location.hostname)) return;

    const existingHeading = panel.querySelector('h3');
    const head = el('div', 'usage-head');
    const titleGroup = el('div', 'usage-title-group');
    if (existingHeading) titleGroup.append(existingHeading);
    else titleGroup.append(el('h3', null, 'Agent 套餐与额度'));
    const cockpitBadge = el('span', 'usage-cockpit-badge');
    cockpitBadge.hidden = true;
    titleGroup.append(cockpitBadge);
    head.append(titleGroup);

    const metaGroup = el('div', 'usage-meta-group');
    const asOf = el('p', 'usage-asof');
    const feedback = el('p', 'usage-feedback');
    feedback.setAttribute('role', 'status');
    const refreshBtn = el('button', 'usage-refresh', '刷新');
    refreshBtn.type = 'button';
    metaGroup.append(asOf, feedback, refreshBtn);
    head.append(metaGroup);

    const table = el('table', 'usage-table');
    table.setAttribute('role', 'table');
    table.setAttribute('aria-label', 'Agent 套餐与额度');

    const thead = document.createElement('thead');
    const tbody = document.createElement('tbody');
    thead.setAttribute('role', 'rowgroup');
    tbody.setAttribute('role', 'rowgroup');

    const headRow = document.createElement('tr');
    headRow.setAttribute('role', 'row');
    for (const label of COLUMNS) {
      const th = el('th', null, label);
      th.scope = 'col';
      th.setAttribute('role', 'columnheader');
      headRow.append(th);
    }
    thead.append(headRow);
    table.append(thead, tbody);

    const wrap = el('div', 'usage-table-wrap');
    wrap.append(table);
    panel.replaceChildren(head, wrap);

    let loading = false;
    let hasData = false;
    let canEdit = true;
    let saveVersion = 0;
    let lastFetchAt = 0;
    let activeEditorKey = null;
    let currentData = null;
    let zeroCrossingRefreshScheduled = false;
    let previousRemaining = new Map();
    let countdownTimer = null, pollTimer = null;
    const view = panel.closest('.view');
    const viewVisible = () => !document.hidden && !view?.hidden;
    const visible = () => viewVisible() && !panel.hidden;

    const report = (target, text, failed = false) => {
      target.textContent = text;
      target.classList.toggle('is-error', failed);
    };

    const setBusy = busy => {
      loading = busy;
      refreshBtn.disabled = busy;
      refreshBtn.setAttribute('aria-busy', String(busy));
      refreshBtn.textContent = busy ? '刷新中…' : '刷新';
    };

    const isEditorOpen = () => Boolean(activeEditorKey || panel.querySelector('.usage-editor-form[aria-busy="true"]'));

    const tdFor = label => {
      const td = document.createElement('td');
      td.dataset.label = label;
      td.setAttribute('role', 'cell');
      return td;
    };

    const buildSingleQuotaPill = (windowName, windowData, row, nowMs, { modelTag = '', weeklyExhaustedFallback = false, weeklyBlocksHourly = false, nextRemaining = null } = {}) => {
      const key = JSON.stringify([row.agent, row.account, windowName]);
      const isCockpit = Boolean(row.cockpit);
      const rawSource = row.quotaSources?.[windowName] || (row.channel === '浏览器' ? '网页快照' : '');
      const sourceLabel = isCockpit ? `Cockpit${rawSource ? ' · ' + rawSource : ''}` : rawSource;

      if (!windowData && weeklyExhaustedFallback) {
        previousRemaining.delete(key);
        const pill = el('div', 'usage-quota-pill is-exhausted');
        pill.dataset.level = 'danger';
        if (modelTag) pill.append(el('span', 'usage-model-tag', modelTag));
        pill.append(el('span', 'usage-quota-pct', '—'), createSvgRing(0, null), el('span', 'usage-quota-reset', '周额度用尽'));
        pill.title = `${modelTag ? modelTag + ' ' : ''}周额度已用尽，待周窗口重置后恢复`;
        return pill;
      }

      const observedStr = windowData.observed ? formatDateTime(windowData.observed) : '时间未知';
      const resetStr = windowData.reset
        ? formatDateTime(windowData.reset)
        : (weeklyBlocksHourly ? '待周额度重置' : (windowData.readyIdle ? '已重置' : '未知'));

      if (windowData.expired || windowData.remaining === null) {
        const pill = el('div', 'usage-quota-pill is-expired');
        if (modelTag) pill.append(el('span', 'usage-model-tag', modelTag));
        const pct = el('span', 'usage-quota-pct', '—');
        const ring = createSvgRing(0, null);
        const label = el('span', 'usage-quota-reset', windowData.expired ? '已过期' : '用量未知');
        const tipLines = [];
        if (windowData.remaining !== null) tipLines.push(`上次记录剩余 ${windowData.remaining}%（已用 ${Math.round(windowData.used)}%）`);
        if (windowData.reset) tipLines.push(`重置时间：${resetStr}（已过期）`);
        tipLines.push(`${sourceLabel ? sourceLabel + ' ' : ''}采集：${observedStr}`);
        pill.title = tipLines.join('\n');
        pill.append(pct, ring, label);
        return pill;
      }

      const rawRemaining = windowData.remaining;
      const remaining = weeklyBlocksHourly ? 0 : rawRemaining;
      const frac = remaining / 100;
      const prevFrac = previousRemaining.has(key) ? previousRemaining.get(key) : null;
      if (nextRemaining) nextRemaining.set(key, frac);
      else previousRemaining.set(key, frac);

      const pill = el('div', 'usage-quota-pill');
      pill.dataset.level = remaining <= 10 ? 'danger' : remaining <= 25 ? 'warn' : 'ok';
      if (modelTag) pill.append(el('span', 'usage-model-tag', modelTag));

      const pct = el('span', 'usage-quota-pct', `${remaining}%`);
      const ring = createSvgRing(frac, prevFrac);
      const resetNode = el('span', 'usage-quota-reset');
      if (windowData.readyIdle && !weeklyBlocksHourly) {
        resetNode.textContent = '已重置';
        resetNode.classList.add('is-idle');
      } else if (windowData.reset) {
        const resetMs = windowData.reset.getTime();
        resetNode.dataset.resetMs = String(resetMs);
        resetNode.textContent = formatCountdown(resetMs - nowMs);
      } else {
        resetNode.textContent = weeklyBlocksHourly ? '周额度用尽' : '重置未知';
      }

      const sr = el('span', 'usage-sr-only', weeklyBlocksHourly
        ? `${modelTag ? modelTag + ' ' : ''}，周额度已用尽，当前可用 0%`
        : `${modelTag ? modelTag + ' ' : ''}，剩余 ${remaining}%`);
      const tipLines = [
        weeklyBlocksHourly
          ? `${modelTag ? modelTag + ' ' : ''}周额度已用尽，当前可用 0%（原始剩余 ${rawRemaining}%）`
          : `${modelTag ? modelTag + ' ' : ''}剩余 ${remaining}%（已用 ${Math.round(windowData.used)}%）`,
        `重置时间：${resetStr}`,
        `${sourceLabel ? sourceLabel + ' ' : ''}采集：${observedStr}`,
      ];
      pill.title = tipLines.join('\n');
      pill.append(pct, ring, resetNode, sr);
      return pill;
    };

    const buildQuotaCell = (td, windowName, windows, row, nowMs, nextRemaining) => {
      const windowData = windows.get(windowName);
      if (isMetered(row)) {
        const dash = el('span', 'usage-muted', '—');
        dash.title = 'API 按量计费，无固定额度窗口';
        td.append(dash);
        return;
      }
      const weekly = windows.get('7 天');
      const weeklyOnlyPlus = row.agent === 'codex' && row.plan?.value?.toLowerCase() === 'plus'
        && windowName === '5 小时' && !row.placeholder && windows.size === 1
        && weekly?.remaining != null && weekly.observed && weekly.observed.getTime() <= nowMs
        && row.quotaSources?.['7 天'];
      const weeklyOnlyAntigravity = row.agent === 'gemini' && row.cockpit?.platform === 'antigravity'
        && windowName === '5 小时' && !windowData && weekly?.remaining != null;
      if (weeklyOnlyPlus || weeklyOnlyAntigravity || (Array.isArray(row.quotaWindowNames) && !row.quotaWindowNames.includes(windowName))) {
        const dash = el('span', 'usage-muted', '—');
        dash.title = '当前账号无此额度窗口';
        td.append(dash);
        return;
      }
      if (!windowData) {
        const statusText = row.pendingActivation ? '待开通' : row.placeholder ? '待连接' : '待采集';
        td.append(el('span', 'usage-muted', statusText));
        return;
      }

      const weeklyBlocksHourly = row.agent === 'codex'
        && windowName === '5 小时'
        && !windowData.expired && windowData.remaining !== null
        && Boolean(weekly) && !weekly.expired && weekly.remaining === 0;

      td.append(buildSingleQuotaPill(windowName, windowData, row, nowMs, { nextRemaining, weeklyBlocksHourly }));
    };

    const buildEditorRow = (row, closeEditor) => {
      const tr = document.createElement('tr');
      tr.className = 'usage-editor-row';
      tr.setAttribute('role', 'row');
      const td = document.createElement('td');
      td.colSpan = COLUMNS.length;
      td.setAttribute('role', 'cell');

      const aliasOnly = isMetered(row) || row.pendingActivation
        || (isFreePlan(row) && !row.profile?.startsOn && !row.profile?.endsOn);
      const form = el('form', 'usage-editor-form');
      const accountInfo = resolveAccountDisplay(row);

      const emailField = el('label', 'usage-editor-field is-email');
      emailField.append(el('span', null, '邮箱号（或账号标识）'));
      const emailInput = document.createElement('input');
      emailInput.name = 'accountLabel';
      emailInput.type = 'text';
      emailInput.maxLength = 96;
      emailInput.placeholder = '例如 name@example.com';
      emailInput.value = accountInfo.editValue;
      emailField.append(emailInput);
      form.append(emailField);

      if (!aliasOnly) {
        for (const [name, label] of [['startsOn', '套餐开始'], ['endsOn', '套餐结束']]) {
          const field = el('label', 'usage-editor-field');
          field.append(el('span', null, label));
          const input = document.createElement('input');
          input.name = name;
          input.type = 'date';
          input.value = row.profile?.[name] || '';
          field.append(input);
          form.append(field);
        }
      }

      const actions = el('div', 'usage-editor-actions');
      const saveBtn = el('button', 'usage-btn usage-btn-primary', '保存');
      saveBtn.type = 'submit';
      const cancelBtn = el('button', 'usage-btn', '取消');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', () => closeEditor(true));
      const status = el('p', 'usage-editor-status');
      status.setAttribute('role', 'status');
      actions.append(saveBtn, cancelBtn, status);
      form.append(actions);

      const billingUrl = row.agent === 'codex'
        ? 'https://chatgpt.com/#settings/Subscription'
        : row.agent === 'gemini' ? 'https://one.google.com/settings' : null;
      const links = [];
      if (billingUrl) links.push([billingUrl, '查看官方账单']);
      const usageUrl = browserUsageUrl(row);
      if (usageUrl) links.push([usageUrl, '查看额度']);
      if (links.length) {
        const linkBar = el('div', 'usage-editor-links');
        for (const [href, text] of links) {
          const anchor = el('a', 'usage-billing-link', text);
          anchor.href = href;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          linkBar.append(anchor);
        }
        form.append(linkBar);
      }

      form.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeEditor(true);
        }
      });

      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (saveBtn.disabled) return;
        const fields = Object.fromEntries(new FormData(form));
        const inputs = form.querySelectorAll('input');
        inputs.forEach(input => { input.readOnly = true; });
        saveBtn.disabled = true;
        cancelBtn.disabled = true;
        form.setAttribute('aria-busy', 'true');
        report(status, '正在保存…');
        try {
          const response = await fetch('/api/agent-usage/profile', {
            method: 'POST',
            cache: 'no-store',
            headers: { ...HEADERS, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              agent: row.agent,
              account: row.account,
              scope: 'account',
              revision: row.profile?.revision ?? null,
              planValue: row.plan?.value ?? null,
              ...fields,
            }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !Object.hasOwn(result, 'profile')) {
            throw new Error(result.error || '保存失败，请重试');
          }
          row.profile = result.profile;
          delete row.profileConflict;
          saveVersion += 1;
          activeEditorKey = null;
          if (currentData) render(currentData);
          report(feedback, aliasOnly ? '账号信息已保存' : '账号与账期已保存');
        } catch (error) {
          report(status, error.message, true);
        } finally {
          inputs.forEach(input => { input.readOnly = false; });
          saveBtn.disabled = false;
          cancelBtn.disabled = false;
          form.removeAttribute('aria-busy');
        }
      });

      td.append(form);
      tr.append(td);
      return { tr, emailInput };
    };

    const buildRow = (row, title, nowMs, nextRemaining) => {
      const tr = document.createElement('tr');
      const isCockpitActive = Boolean(row.cockpit?.active);
      tr.className = row.paused
        ? 'usage-data-row usage-paused-row'
        : isCockpitActive
          ? 'usage-data-row is-cockpit-active'
          : 'usage-data-row';
      tr.setAttribute('role', 'row');
      tr.dataset.agent = row.agent || '';

      const [colAgent, colAccount, colPlan, colDates, col5h, col7d] = COLUMNS.map(tdFor);

      // 1. Agent 名称（Logo + 名称）
      const identity = el('div', 'usage-identity');
      const logo = createAgentLogo(row.agent, row.channel);
      if (logo) identity.append(logo);
      const idText = el('div', 'usage-identity-text');
      const nameLine = el('div', 'usage-agent-line');
      nameLine.append(el('span', 'usage-agent-name', title));
      if (isCockpitActive) {
        const activeTag = el('span', 'usage-active-tag', '当前');
        activeTag.title = 'Cockpit Tools 当前激活账号';
        nameLine.append(activeTag);
      }
      idText.append(nameLine);
      if (row.agent === 'gemini' && row.channel) {
        idText.append(el('span', 'usage-channel', row.clientPending ? '网页（待接客户端）' : row.channel));
      }
      identity.append(idText);
      colAgent.append(identity);

      if (row.paused) {
        colAccount.colSpan = COLUMNS.length - 1;
        colAccount.className = 'usage-paused-cell';
        colAccount.textContent = '暂不使用';
        tr.append(colAgent, colAccount);
        return [tr];
      }

      // 2. 账号信息（邮箱号 + 内联编辑入口）
      const key = rowIdentityKey(row);
      tr.dataset.rowKey = key;
      const accountDisplay = resolveAccountDisplay(row);
      const accountWrap = el('div', 'usage-account-cell');
      const accountMain = el('div', 'usage-account-main');
      accountMain.append(el('span', accountDisplay.isEmail ? 'usage-email' : 'usage-account-fallback', accountDisplay.text));
      if (row.channel === '浏览器' && row.browserUsage) {
        const linkUrl = browserUsageUrl(row);
        if (linkUrl) {
          const link = el('a', 'usage-billing-link usage-browser-link', '查看额度');
          link.href = linkUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.setAttribute('aria-label', '查看额度（' + accountDisplay.text + '）');
          accountMain.append(link);
        }
        const state = row.browserUsage;
        const heartbeat = asDate(state.heartbeatAt);
        const last = heartbeat && formatDateTime(heartbeat);
        const statusText = state.unavailable ? '连接状态暂不可用' : state.online ? (state.quotaAt ? '在线' : '已连接，待读取额度')
          : last ? '最后连接 ' + last : state.linked ? '等待连接' : '请核对账号邮箱';
        const status = el('span', 'usage-account-hint', statusText);
        if (last) status.title = '最后连接 ' + last;
        accountMain.append(status);
      }
      if (!accountDisplay.isEmail && !isMetered(row)) {
        accountMain.append(el('span', 'usage-account-hint', '待补邮箱号'));
      } else if (row.cockpit) {
        const hintParts = [];
        if (typeof row.cockpit.credits === 'number' && row.cockpit.credits > 0) {
          hintParts.push(`AI 积分 ${row.cockpit.credits}`);
        }
        const cockpitAt = asDate(row.cockpit.updatedAt);
        if (cockpitAt) {
          accountMain.title = `Cockpit Tools${row.cockpit.source ? ' · ' + row.cockpit.source : ''} 刷新于 ${formatDateTime(cockpitAt)}`
            + (typeof row.cockpit.credits === 'number' ? `\n可用 AI 积分：${row.cockpit.credits}` : '');
        }
        if (hintParts.length) {
          accountMain.append(el('span', 'usage-account-hint', hintParts.join(' · ')));
        }
      }
      accountWrap.append(accountMain);

      let editBtn = null;
      if (canEdit && row.agent && row.account) {
        editBtn = el('button', 'usage-edit-trigger', accountDisplay.isEmail ? '编辑' : '填写');
        editBtn.type = 'button';
        editBtn.dataset.rowKey = key;
        if (!accountDisplay.isEmail) editBtn.classList.add('is-needed');
        editBtn.setAttribute('aria-expanded', String(activeEditorKey === key));
        editBtn.addEventListener('click', () => {
          activeEditorKey = activeEditorKey === key ? null : key;
          if (currentData) {
            render(currentData);
            if (activeEditorKey === key) {
              panel.querySelector('.usage-editor-form input')?.focus({ preventScroll: true });
            }
          }
        });
        accountWrap.append(editBtn);
      }
      colAccount.append(accountWrap);

      // 3. 套餐
      const planInfo = formatPlan(row);
      const planMain = el('span', 'usage-plan-main', planInfo.main);
      if (planInfo.tier) planMain.dataset.tier = planInfo.tier;
      colPlan.append(planMain);
      if (planInfo.sub) colPlan.append(el('span', 'usage-plan-sub', planInfo.sub));
      if (row.plan?.at) {
        const planTime = asDate(row.plan.at);
        const sourcePrefix = row.planChannel ? `${row.planChannel} ` : '采集 ';
        if (planTime) colPlan.title = `${sourcePrefix}${formatDateTime(planTime)}`;
      } else if (isMetered(row) && row.balance?.at) {
        const balTime = asDate(row.balance.at);
        if (balTime) colPlan.title = `余额实时采集：${formatDateTime(balTime)}`;
      }

      // 4. 套餐起止时间
      if (isMetered(row)) {
        colDates.append(el('span', 'usage-muted', '无固定账期'));
      } else {
        const startsOn = row.profile?.startsOn || '';
        const endsOn = row.profile?.endsOn || '';
        if (startsOn && endsOn) {
          const range = el('span', 'usage-dates-range');
          const tStart = el('time', null, startsOn);
          tStart.dateTime = startsOn;
          const tEnd = el('time', null, endsOn);
          tEnd.dateTime = endsOn;
          range.append(tStart, el('span', 'usage-date-sep', '~'), tEnd);
          colDates.append(range);
        } else if (startsOn) {
          colDates.append(el('span', 'usage-dates-range', `${startsOn} 起`));
        } else if (endsOn) {
          colDates.append(el('span', 'usage-dates-range', `至 ${endsOn}`));
        } else if (isFreePlan(row)) {
          const noCycle = el('span', 'usage-muted', '无固定账期');
          noCycle.title = '免费套餐，无固定账期';
          colDates.append(noCycle);
        } else {
          colDates.append(el('span', 'usage-muted', '待补充'));
        }

        if (row.profileConflict) {
          colDates.append(el('span', 'usage-date-note is-warn', '旧账期有差异，请核对'));
        } else if (row.profile?.planChanged) {
          colDates.append(el('span', 'usage-date-note is-warn', '套餐已变更，请核对账期'));
        } else if (endsOn) {
          const leftDays = daysUntilDate(endsOn);
          if (leftDays !== null && leftDays < 0) {
            colDates.append(el('span', 'usage-date-note is-danger', `已到期 ${Math.abs(leftDays)} 天`));
          } else if (leftDays === 0) {
            colDates.append(el('span', 'usage-date-note is-danger', '今日到期'));
          } else if (leftDays === 1) {
            colDates.append(el('span', 'usage-date-note is-warn', '明日到期'));
          } else if (leftDays !== null && leftDays <= 7) {
            colDates.append(el('span', 'usage-date-note is-warn', `剩 ${leftDays} 天`));
          }
        }
      }

      // 5 & 6. 五小时额度 & 周额度
      const isCockpitRow = Boolean(row.cockpit);
      const parsedWindows = new Map(
        (Array.isArray(row.quotas) ? row.quotas : [])
          .filter(q => q && typeof q === 'object')
          .map(q => parseWindow(q, nowMs, { isCockpit: isCockpitRow }))
          .map(win => [win.name, win]),
      );
      buildQuotaCell(col5h, '5 小时', parsedWindows, row, nowMs, nextRemaining);
      buildQuotaCell(col7d, '7 天', parsedWindows, row, nowMs, nextRemaining);

      tr.append(colAgent, colAccount, colPlan, colDates, col5h, col7d);

      if (activeEditorKey === key && canEdit && row.agent && row.account) {
        const { tr: editorTr } = buildEditorRow(row, refocus => {
          activeEditorKey = null;
          if (currentData) render(currentData);
          if (refocus) {
            const btn = Array.from(tbody.querySelectorAll('.usage-edit-trigger')).find(b => b.dataset.rowKey === key);
            btn?.focus({ preventScroll: true });
          }
        });
        return [tr, editorTr];
      }
      return [tr];
    };

    const render = data => {
      currentData = data;
      canEdit = !data.profilesUnavailable;
      const nowMs = Date.now();
      const groups = new Map(Object.keys(AGENTS).map(key => [key, []]));
      const extras = [];
      for (const row of data.rows) {
        if (row && typeof row === 'object') (groups.get(row.agent) || extras).push(row);
      }

      const focused = document.activeElement;
      const focusRow = focused && tbody.contains(focused) ? focused.closest('tr[data-row-key]') : null;
      const nextRemaining = new Map();
      tbody.replaceChildren();
      for (const [key, entry] of Object.entries(AGENTS)) {
        const rows = groups.get(key);
        if (!rows.length) rows.push({ agent: key });
        for (const row of rows) {
          for (const tr of buildRow(row, entry.title, nowMs, nextRemaining)) tbody.append(tr);
        }
      }
      for (const row of extras) {
        for (const tr of buildRow(row, String(row.agent || '未知'), nowMs, nextRemaining)) tbody.append(tr);
      }

      previousRemaining = nextRemaining;
      if (focusRow) {
        const row = Array.from(tbody.querySelectorAll('tr[data-row-key]')).find(tr => tr.dataset.rowKey === focusRow.dataset.rowKey);
        const next = focused.matches('a') ? Array.from(row?.querySelectorAll('a') || []).find(link => link.href === focused.href)
          : row?.querySelector('.usage-edit-trigger');
        // 刷新按钮在请求完成后重新启用。
        if (next) next.focus({preventScroll: true});
        else queueMicrotask(() => refreshBtn.focus({preventScroll: true}));
      }

      if (data.cockpit?.connected) {
        const sourceText = data.cockpit.source ? ` · ${data.cockpit.source}` : '';
        cockpitBadge.textContent = `Cockpit 已同步${sourceText}`;
        const updatedDate = asDate(data.cockpit.updatedAt);
        const tipLines = ['数据源：Cockpit Tools 官方本地 CLI'];
        if (typeof data.cockpit.antigravityCount === 'number' && data.cockpit.antigravityCount > 0) {
          tipLines.push(`已接入 ${data.cockpit.antigravityCount} 个 Antigravity 账号`);
        }
        if (updatedDate) tipLines.push(`同步时间：${formatDateTime(updatedDate)}`);
        cockpitBadge.title = tipLines.join('\n');
        cockpitBadge.hidden = false;
      } else {
        cockpitBadge.hidden = true;
      }

      asOf.replaceChildren();
      const asOfDate = asDate(data.asOf);
      if (asOfDate) {
        asOf.append('数据截至 ');
        const timeEl = el('time', null, formatDateTime(asOfDate));
        timeEl.dateTime = asOfDate.toISOString();
        asOf.append(timeEl);
      }
      hasData = true;
    };

    const tickCountdowns = () => {
      if (!hasData || !visible()) return;
      const nowMs = Date.now();
      let crossedZero = false;
      for (const node of tbody.querySelectorAll('.usage-quota-reset[data-reset-ms]')) {
        const resetMs = Number(node.dataset.resetMs);
        if (!Number.isFinite(resetMs)) continue;
        const diff = resetMs - nowMs;
        if (diff <= 0) {
          if (node.textContent !== '待刷新') node.textContent = '待刷新';
          node.closest('.usage-quota-pill')?.classList.add('is-resetting');
          delete node.dataset.resetMs;
          crossedZero = true;
        } else {
          const nextText = formatCountdown(diff);
          if (node.textContent !== nextText) node.textContent = nextText;
        }
      }
      if (crossedZero && !zeroCrossingRefreshScheduled && !isEditorOpen()) {
        zeroCrossingRefreshScheduled = true;
        window.setTimeout(() => {
          zeroCrossingRefreshScheduled = false;
          if (!isEditorOpen() && visible()) load(false);
        }, 1500);
      }
    };

    const load = async (forceRefresh = false) => {
      if (loading || !viewVisible()) return;
      if (isEditorOpen()) {
        report(feedback, '请先保存或取消当前编辑后再刷新');
        return;
      }
      const requestedVersion = saveVersion;
      setBusy(true);
      if (!hasData) report(feedback, '正在读取实时额度…');
      else if (forceRefresh) report(feedback, '正在刷新…');
      try {
        const pingReq = window.__tsPingPromise || (window.__tsPingPromise = fetch('/api/ping', { cache: 'no-store', headers: HEADERS })
          .then((r) => { if (!r.ok) throw new Error('ping'); return r.json(); })
          .catch((err) => { window.__tsPingPromise = null; throw err; }));
        const url = forceRefresh ? '/api/agent-usage?view=accounts&refresh=1' : '/api/agent-usage?view=accounts';
        const onNasHost = typeof location !== 'undefined' && /^100\.\d+\.\d+\.\d+$/.test(location.hostname || '');
        const prefetchedUsage = onNasHost ? fetch(url, { cache: 'no-store', headers: HEADERS }) : null;
        const pingData = await pingReq;
        if (pingData.mode !== 'nas') {
          panel.hidden = true;
          syncTimers();
          return;
        }
        panel.hidden = false;
        syncTimers();
        if (!viewVisible()) return;
        const response = await (prefetchedUsage || fetch(url, { cache: 'no-store', headers: HEADERS }));
        if (!response.ok) throw new Error('usage');
        const data = await response.json();
        if (!Array.isArray(data?.rows)) throw new Error('shape');
        if (requestedVersion !== saveVersion || isEditorOpen() || !visible()) return;
        render(data);
        lastFetchAt = Date.now();
        if (canEdit) report(feedback, `每 30 秒自动刷新，同步于 ${formatClock(new Date())}`);
        else report(feedback, '额度已更新，账号资料暂时不可用', true);
      } catch {
        if (requestedVersion !== saveVersion) return;
        if (hasData) report(feedback, '刷新失败，保留上次实时视图', true);
        else if (!panel.hidden) report(feedback, '加载失败，请稍后重试', true);
      } finally {
        setBusy(false);
      }
    };

    function syncTimers() {
      if (!visible()) {
        if (countdownTimer !== null) window.clearInterval(countdownTimer);
        if (pollTimer !== null) window.clearInterval(pollTimer);
        countdownTimer = pollTimer = null;
        return;
      }
      if (countdownTimer === null) countdownTimer = window.setInterval(tickCountdowns, 1000);
      if (pollTimer === null) pollTimer = window.setInterval(() => {
        if (visible() && !isEditorOpen()) load(false);
      }, AUTO_POLL_MS);
    }
    function visibility() {
      syncTimers();
      if (!viewVisible() || isEditorOpen()) return;
      tickCountdowns();
      if (Date.now() - lastFetchAt >= FOCUS_REFRESH_GAP_MS) load(false);
    }
    refreshBtn.addEventListener('click', () => load(true));
    document.addEventListener('visibilitychange', visibility);
    if (view) new MutationObserver(visibility).observe(view, {attributes: true, attributeFilter: ['hidden']});
    window.addEventListener('online', () => {
      if (visible() && !isEditorOpen()) load(false);
    });

    visibility();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
