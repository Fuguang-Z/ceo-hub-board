'use strict';
(() => {
  const hasSource = (url) => {
    try { return new URL(url).protocol === 'https:'; } catch { return false; }
  };
  const number = (value) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
  const signal = (label, hit) => ({ label, status: hit === null ? '待核验' : hit ? '命中' : '未命中' });

  function narrativeRisk(input) {
    const deviation = number(input.deviation);
    const price = hasSource(input.priceUrl) && (deviation !== null || ['yes', 'no'].includes(input.abnormal))
      ? input.abnormal === 'yes' || (deviation !== null && deviation > 20) : null;
    const event = hasSource(input.disclosureUrl) && ['yes', 'no'].includes(input.narrative) ? input.narrative === 'yes' : null;
    const mediaCount = number(input.mediaCount);
    const media = hasSource(input.mediaUrl) && Number.isInteger(mediaCount) && mediaCount >= 0 ? mediaCount >= 3 : null;
    const label = price === null ? '行情证据待核验' : !price ? '未见急拉触发' : event || media ? '叙事风险复核' : '急拉观察';
    return { label, signals: [signal('短期急拉', price), signal('近期叙事公告', event), signal('集中媒体曝光', media)] };
  }

  function shellRisk(input) {
    const warning = hasSource(input.warningUrl) && ['st', 'star', 'none'].includes(input.warning) ? input.warning !== 'none' : null;
    const amount = number(input.amount);
    const days = number(input.days);
    const liquidity = hasSource(input.amountUrl) && Number.isInteger(days) && days === 20 && amount !== null && amount >= 0
      ? amount < 3000 : null;
    const controller = hasSource(input.controllerUrl) && ['local', 'other'].includes(input.controller) ? input.controller : null;
    const label = warning || liquidity ? '壳资源风险复核' : warning === null || liquidity === null ? '风险证据待核验' : '已核指标未触发';
    return { label, signals: [signal('交易所风险警示', warning), signal('低流动性', liquidity), {
      label: controller === 'local' ? '地方国资实控（背景）' : '实控人背景', status: controller ? '已核' : '待核验',
    }] };
  }

  const observations = {
    policy: [
      ['event', '事件或政策动作'], ['industry', '受影响产业'], ['cost', '融资或成本'],
      ['flow', '资金流向'], ['mapping', 'A 股映射'], ['uncertainty', '不确定性和待验证信号'],
    ],
    space: [
      ['event', '事件或采购动作'], ['subject', '受影响海外主体'], ['mapping', 'A 股相关板块'], ['direction', '潜在情绪方向'],
    ],
  };
  const directionOptions = ['偏多', '偏空', '中性', '待核验'];
  const escape = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const validDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
  };

  function observation(type, input) {
    const fields = observations[type];
    if (!fields) throw new Error('无法识别记录类别。');
    const { date, eventDate } = input;
    if (!validDate(date) || !validDate(eventDate) || eventDate > date) throw new Error('填写有效日期，公告日期应早于或等于观察日期。');
    const source = String(input.source || '').trim();
    if (!hasSource(source) || source.length > 1000) throw new Error('填写可打开的 HTTPS 来源。');
    const record = { date, eventDate, source };
    for (const [key, label] of fields) {
      const value = String(input[key] || '').trim();
      if (!value || value.length > 600) throw new Error(`检查「${label}」是否填写完整。`);
      record[key] = value;
    }
    if (type === 'space' && !directionOptions.includes(record.direction)) throw new Error('选择潜在情绪方向。');
    return record;
  }

  const storageKey = (type) => `tianshu.lingxi.market.${type}.v1`;
  function readObservations(storage, type) {
    const rows = JSON.parse(storage.getItem(storageKey(type)) || '[]');
    if (!Array.isArray(rows)) throw new Error('此浏览器的记录暂时无法读取。');
    return rows.map((row) => observation(type, row));
  }

  function removeObservation(storage, type, date, event) {
    const rows = readObservations(storage, type).filter((row) => row.date !== date || row.event !== event);
    storage.setItem(storageKey(type), JSON.stringify(rows));
    return rows;
  }

  function saveObservation(storage, type, input) {
    const row = observation(type, input);
    const rows = readObservations(storage, type).filter((old) => old.date !== row.date || old.event !== row.event);
    rows.unshift(row);
    rows.sort((a, b) => b.date.localeCompare(a.date));
    storage.setItem(storageKey(type), JSON.stringify(rows));
    return rows;
  }

  function observationList(type, rows) {
    if (!rows.length) return '<p>此浏览器暂无人工记录。</p>';
    return rows.map((row) => `<details><summary>${escape(row.date)} · ${escape(row.event)} · 人工记录</summary>
      <p>公告日期 ${escape(row.eventDate)}</p>
      <dl>${observations[type].slice(1).map(([key, label]) => `<dt>${label}</dt><dd>${escape(row[key])}</dd>`).join('')}</dl>
      <p><a href="${escape(row.source)}" target="_blank" rel="noopener noreferrer">人工填写的来源</a></p>
      <button type="button" data-remove-date="${escape(row.date)}" data-remove-event="${escape(row.event)}">移除此条本机记录</button>
    </details>`).join('');
  }

  function renderObservation(type, storage) {
    let rows;
    try { rows = observationList(type, readObservations(storage ?? window.localStorage, type)); }
    catch { rows = '<p>此浏览器的人工记录暂时无法读取。</p>'; }
    const inputs = observations[type].map(([key, label]) => key === 'direction'
      ? `<label>${label} <select name="${key}" required>${directionOptions.map((direction) => `<option>${direction}</option>`).join('')}</select></label>`
      : `<label>${label} <textarea name="${key}" rows="2" maxlength="600" required></textarea></label>`);
    return `<details><summary>录入及查看人工记录</summary>
      <p>人工记录只保存在此浏览器。观察交易日和事件标题相同时，重新录入会更新该条记录。</p>
      <form data-lingxi-observation="${type}">
        <p><label>观察交易日 <input name="date" type="date" required></label></p>
        <p><label>事件公告日 <input name="eventDate" type="date" required></label></p>
        ${inputs.map((input) => `<p>${input}</p>`).join('')}
        <p><label>公开来源 <input name="source" type="url" maxlength="1000" placeholder="https://…" required></label></p>
        <button type="submit">保存人工记录</button>
        <p><output aria-live="polite"></output></p>
        <div data-lingxi-observations>${rows}</div>
      </form>
    </details>`;
  }

  const url = (name, label) => `<label>${label} <input name="${name}" type="url" placeholder="https://…"></label>`;
  const numeric = (name, label) => `<label>${label} <input name="${name}" type="number" step="any"></label>`;
  const select = (name, label, options) => `<label>${label} <select name="${name}"><option value="">待核验</option>${options.map(([value, text]) => `<option value="${value}">${text}</option>`).join('')}</select></label>`;
  const yesNo = [['yes', '是'], ['no', '否']];

  function render(id, storage) {
    if (id === 'S1108-01') return renderObservation('policy', storage);
    if (id === 'S1108-09') return renderObservation('space', storage);
    let type, inputs;
    if (id === 'S1108-10') {
      type = 'narrative';
      inputs = [select('abnormal', '交易所已公告异常波动', yesNo), numeric('deviation', '两交易日收盘涨幅偏离累计（%）'),
        url('priceUrl', '行情或异常波动公告'), select('narrative', '前 5 个交易日出现可核验的新叙事公告', yesNo), url('disclosureUrl', '公告核对出处'),
        numeric('mediaCount', '前 2 个交易日独立报道数（去重）'), url('mediaUrl', '媒体检索或汇总出处')];
    } else if (id === 'S1108-16') {
      type = 'shell';
      inputs = [select('warning', '交易所风险警示', [['st', 'ST'], ['star', '*ST'], ['none', '无']]), url('warningUrl', '风险警示核对出处'),
        numeric('days', '成交额样本交易日数'), numeric('amount', '20 日日均成交额（万元）'), url('amountUrl', '成交额出处'),
        select('controller', '最新披露实控人', [['local', '地方国资'], ['other', '其他或无实控人']]), url('controllerUrl', '实控人披露出处')];
    } else return '';
    return `<details><summary>录入一组证据并复核</summary><form data-lingxi-market="${type}">
      <label>标的名称或代码 <input name="stock" maxlength="30" required></label>
      <label>观察交易日 <input name="date" type="date" required></label>
      ${inputs.map((input) => `<p>${input}</p>`).join('')}
      <button type="submit">复核信号</button>
      <p><output aria-live="polite"></output></p>
    </form></details>`;
  }

  const api = { render, narrativeRisk, shellRisk, saveObservation, readObservations, removeObservation };
  if (typeof module !== 'undefined') module.exports = api;
  if (typeof window === 'undefined') return;
  window.TianShuLingxiMarket = api;
  document.addEventListener('submit', (event) => {
    const form = event.target;
    const type = form.dataset?.lingxiMarket;
    const observationType = form.dataset?.lingxiObservation;
    if (!type && !observationType) return;
    event.preventDefault();
    if (observationType) {
      try {
        const rows = saveObservation(window.localStorage, observationType, Object.fromEntries(new FormData(form)));
        form.querySelector('[data-lingxi-observations]').innerHTML = observationList(observationType, rows);
        form.reset();
        form.querySelector('output').textContent = '已保存人工记录。';
      } catch (err) { form.querySelector('output').textContent = err.message; }
      return;
    }
    const input = Object.fromEntries(new FormData(form));
    const result = (type === 'narrative' ? narrativeRisk : shellRisk)(input);
    form.querySelector('output').textContent = `${input.stock} · ${input.date} · ${result.label}。${result.signals.map((s) => `${s.label}：${s.status}`).join('，')}。仅为风险提示，不构成投资建议。`;
  });
  document.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-remove-date][data-remove-event]');
    const form = button?.closest('[data-lingxi-observation]');
    if (!form) return;
    const type = form.dataset.lingxiObservation;
    try {
      const rows = removeObservation(window.localStorage, type, button.dataset.removeDate, button.dataset.removeEvent);
      form.querySelector('[data-lingxi-observations]').innerHTML = observationList(type, rows);
      form.querySelector('output').textContent = '已移除该条本机人工记录。';
    } catch (err) { form.querySelector('output').textContent = err.message; }
  });
})();
