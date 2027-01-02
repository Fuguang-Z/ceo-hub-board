/* 同步体检渲染 + 天枢（本机）对接（D36）。
   在 hub/workbench.py 提供的天枢（本机）（http://127.0.0.1:8770）里打开时，文件引用旁出现「打开 / 定位」按钮；
   在公开看板或双击 index.html 打开时，只显示文件位置文字。 */
(() => {
  const D = window.DASHBOARD;
  if (!D) return;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const O = D.outputs || { projects: [], audit: [] };
  $("#o-audit").innerHTML = O.audit && O.audit.length ? `<div class="audit-scroll" role="region" aria-label="同步体检表" tabindex="0"><table class="audit"><tr><th>项目</th><th>进度</th><th>记忆</th><th>成果</th></tr>${O.audit.map((a) =>
    `<tr><td>${esc(a.name)}</td><td>${esc(a.progress)}</td><td>${esc(a.memory)}</td><td>${esc(a.outputs)}</td></tr>`).join("")}</table></div>
    <p class="hint">成果同步区：<code>${esc(O.syncDir)}</code>${O.nasTask ? "（已建绿联云任务）" : "（⚠ 还没建绿联云同步任务，见 docs/成果同步区_建任务.md）"}</p>`
    : '<p class="empty">公开版不显示同步体检。</p>';

  // ── 天枢对接 ──
  const hint = $("#wb-hint");
  const api = (path) => fetch(path, { headers: { "X-CEO-Hub": "1" } }).then((r) => r.json());
  // 只在天枢（本机 127.0.0.1 / 经 Tailscale 打开的 NAS 100.x）探测接口；公开看板上不发请求，避免控制台 404
  const local = /^(127\.0\.0\.1|localhost|100\.\d+\.\d+\.\d+)$/.test(location.hostname);
  const pingOnce = () => {
    if (!local) return Promise.reject();
    if (!window.__tsPingPromise) {
      window.__tsPingPromise = api("/api/ping").catch((err) => {
        window.__tsPingPromise = null;
        throw err;
      });
    }
    return window.__tsPingPromise;
  };
  let nasMode = false;
  pingOnce().then((r) => {
    if (!r.ok) throw 0;
    nasMode = r.mode === "nas";
    document.body.classList.add("wb-on");
    if (nasMode) document.body.classList.add("wb-nas");
    hint.innerHTML = nasMode
      ? `天枢（NAS）已连接：点「打开」在浏览器里查看或下载文件（含接续卡与成果同步区文件）。`
      : `天枢（本机）已连接（${esc(r.label)}）：点「打开」用默认程序打开文件，点「定位」在资源管理器里选中。`;
    const runCheck = (root = document) => {
      const nodes = [...root.querySelectorAll(".fref")];
      const refs = [...new Set(nodes.map(e => e.dataset.ref))];
      // 按编码后的请求长度拆批，避免历史卡的中文路径超出代理请求行上限。
      let batch = [], size = 0;
      const check = (items) => {
        api(`/api/check?refs=${encodeURIComponent(JSON.stringify(items))}`).then(c => {
          if (!c?.found) return;
          for (const e of nodes) {
            const ref = e.dataset.ref;
            if (!e.isConnected || !Object.hasOwn(c.found, ref)) continue;
            const ok = c.found[ref];
            e.classList.toggle("missing", !ok);
            e.title = ok ? "" : "找不到文件，可能尚未同步";
            if (ok && c.paths?.[ref] && !e.querySelector(".path")) {
              e.insertAdjacentHTML("beforeend", `<small class="path">${esc(c.paths[ref])}</small>`);
            }
          }
        }).catch(() => {});
      };
      for (const ref of refs) {
        const length = encodeURIComponent(JSON.stringify(ref)).length + 3;
        if (size + length > 6000 && batch.length) {
          check(batch);
          batch = [];
          size = 0;
        }
        batch.push(ref);
        size += length;
      }
      if (batch.length) check(batch);
    };
    let timer;
    document.addEventListener("handoffs-rendered", e => {
      const root = e.target;
      clearTimeout(timer);
      timer = setTimeout(() => runCheck(root), 150);
    });
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => runCheck(), { timeout: 1200 });
    else setTimeout(runCheck, 400);
  }).catch(() => {
    hint.innerHTML = "要一键打开文件：双击项目目录里的 <code>打开天枢.cmd</code>（只在本机运行，公开看板不能打开本地文件）。";
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".fbtn");
    if (!b) return;
    if (nasMode) { window.open(`/api/file?ref=${encodeURIComponent(b.dataset.ref)}`, "_blank", "noopener"); return; }
    api(`/api/${b.dataset.act}?ref=${encodeURIComponent(b.dataset.ref)}`).then((r) => {
      if (!r.ok) alert(r.error || "打不开");
    });
  });
})();
