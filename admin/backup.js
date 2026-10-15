/* ============================================================================
 * 备份/还原（导出/导入）· 方案A：按主键 upsert，回环一致
 * 用法：在后台页面 </body> 前引入
 *   <script src="/admin/backup.js" data-module="orders" data-label="订单管理"></script>
 * 说明：
 *   - 零第三方依赖（不引 xlsx/ExcelJS 等重型库），弹窗与逻辑按需构建，不影响页面打开速度。
 *   - 导出：GET  /api/admin/backup/export?module=xxx  -> 下载 JSON（保留主键与全部字段）
 *   - 导入：POST /api/admin/backup/import { module, data } -> 按主键 upsert（有则更新、无则新增）
 *   - 导出文件可能含敏感数据（会员密码哈希、支付网关私钥、系统配置等），请妥善保管。
 * ========================================================================== */
(function () {
    'use strict';

    // 取模块标识：优先当前脚本的 data-*，退回查找 backup.js 标签
    function attrs() {
        var s = document.currentScript;
        if (!s) s = document.querySelector('script[src*="backup.js"]');
        return {
            module: s && s.getAttribute('data-module'),
            label: (s && s.getAttribute('data-label')) || (s && s.getAttribute('data-module')) || '数据'
        };
    }

    function token() { return localStorage.getItem('ADMIN_TOKEN'); }

    function download(blob, name) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click();
        URL.revokeObjectURL(url); a.remove();
    }

    // 极简样式，避免依赖 bootstrap
    var CSS = [
        '#bkFab{position:fixed;right:18px;bottom:18px;z-index:1079;box-shadow:0 4px 12px rgba(0,0,0,.18);opacity:.92}',
        '#bkMask{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2000;display:none}',
        '#bkBox{position:fixed;z-index:2001;left:50%;top:50%;transform:translate(-50%,-50%);width:min(520px,92vw);background:#fff;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.25);display:none;font-family:inherit}',
        '#bkBox .hd{padding:16px 20px;border-bottom:1px solid #eee;font-weight:600;font-size:16px}',
        '#bkBox .bd{padding:18px 20px;font-size:13px;color:#444;line-height:1.7}',
        '#bkBox .ft{padding:14px 20px;border-top:1px solid #eee;display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}',
        '#bkBox .warn{background:#fff7e6;border:1px solid #ffe2a8;color:#8a5a00;padding:10px 12px;border-radius:8px;margin-bottom:12px}',
        '#bkRes{margin-top:12px;white-space:pre-wrap;word-break:break-all;font-size:12px;color:#2a6}',
        '#bkAskMask{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2002}',
        '#bkAskBox{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2003;width:min(460px,92vw);background:#fff;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.25);font-family:inherit;color:#444}',
        '#bkAskBox .bd{padding:18px 20px;font-size:13px;color:#444;line-height:1.8;white-space:pre-wrap}',
        '#bkAskBox .ft{padding:12px 20px;border-top:1px solid #eee;display:flex;gap:10px;justify-content:flex-end}',
        '.bkBtn{cursor:pointer}'
    ].join('');

    function ensureStyle() {
        if (document.getElementById('bkStyle')) return;
        var st = document.createElement('style');
        st.id = 'bkStyle'; st.textContent = CSS;
        document.head.appendChild(st);
    }

    // 自绘「是 / 否」确认框：原生 confirm() 的按钮固定是「确定/取消」改不了，
    // 而这里的「取消」会被误解成中止整个导入，故用自定义弹窗把按钮明确为「是 / 否」
    function askYesNo(msg, defaultYes) {
        return new Promise(function (resolve) {
            ensureStyle();
            var mask = document.createElement('div'); mask.id = 'bkAskMask';
            var box = document.createElement('div'); box.id = 'bkAskBox';
            box.innerHTML =
                '<div class="bd"></div>' +
                '<div class="ft">' +
                  '<button class="btn btn-outline-secondary btn-sm bkBtn" data-v="0">否</button>' +
                  '<button class="btn btn-primary btn-sm bkBtn" data-v="1">是</button>' +
                '</div>';
            box.querySelector('.bd').textContent = msg;
            function done(v) { mask.remove(); box.remove(); resolve(v); }
            Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) {
                b.addEventListener('click', function () { done(b.getAttribute('data-v') === '1'); });
            });
            mask.addEventListener('click', function () { done(false); });
            document.body.appendChild(mask);
            document.body.appendChild(box);
            box.querySelector('button[data-v="' + (defaultYes === false ? '0' : '1') + '"]').focus();
        });
    }

    function buildModal(meta) {
        if (document.getElementById('bkBox')) return;
        var mask = document.createElement('div'); mask.id = 'bkMask';
        var box = document.createElement('div'); box.id = 'bkBox';
        box.innerHTML =
            '<div class="hd">备份 / 还原 —— ' + meta.label + '</div>' +
            '<div class="bd">' +
              '<div class="warn">⚠ 导出文件可能包含敏感数据（会员密码哈希、支付网关私钥、系统配置等），请妥善保管，勿外泄。</div>' +
              '<div>① <b>导出</b>：把当前「' + meta.label + '」全部数据导出为 JSON 文件（保留主键，可用于备份/迁移）。</div>' +
              '<div style="margin:8px 0 4px"><button id="bkExport" class="btn btn-primary btn-sm bkBtn">⬇ 导出 JSON</button></div>' +
              '<div style="margin-top:14px">② <b>导入</b>：选择本系统导出的 JSON 文件，按主键<b>有则更新、无则新增</b>（回环一致，可反复导入）。</div>' +
              '<div style="margin:8px 0 0"><input id="bkFile" type="file" accept=".json,application/json"></div>' +
              '<div id="bkRes"></div>' +
            '</div>' +
            '<div class="ft">' +
              '<button id="bkClose" class="btn btn-outline-secondary btn-sm bkBtn">关闭</button>' +
              '<button id="bkImport" class="btn btn-success btn-sm bkBtn">⬆ 导入所选文件</button>' +
            '</div>';
        document.body.appendChild(mask);
        document.body.appendChild(box);

        function close() { mask.style.display = 'none'; box.style.display = 'none'; }
        function open() { mask.style.display = 'block'; box.style.display = 'block'; }

        mask.addEventListener('click', close);
        box.querySelector('#bkClose').addEventListener('click', close);

        box.querySelector('#bkExport').addEventListener('click', async function () {
            var b = this; var t = b.innerText; b.disabled = true; b.innerText = '导出中...';
            try {
                var res = await fetch('/api/admin/backup/export?module=' + encodeURIComponent(meta.module),
                    { headers: { 'Authorization': 'Bearer ' + token() } });
                if (res.status === 401) { localStorage.removeItem('ADMIN_TOKEN'); return location.replace('/admin/index.html'); }
                if (!res.ok) { var j = await res.json().catch(function(){return{};}); throw new Error(j.error || ('导出失败 ' + res.status)); }
                var blob = await res.blob();
                download(blob, meta.module + '_backup_' + new Date().toISOString().slice(0, 10) + '.json');
                box.querySelector('#bkRes').textContent = '✅ 导出成功，已开始下载。';
            } catch (e) {
                box.querySelector('#bkRes').textContent = '❌ ' + (e && e.message ? e.message : e);
            }
            b.disabled = false; b.innerText = t;
        });

        box.querySelector('#bkImport').addEventListener('click', async function () {
            var file = box.querySelector('#bkFile').files[0];
            if (!file) return alert('请先选择要导入的 JSON 文件');
            if (!(await askYesNo('要导入「' + meta.label + '」吗？\n将按主键“有则更新、无则新增”，覆盖同 id 的记录。\n\n【是】= 开始导入\n【否】= 不导入，关闭本提示'))) return;
            var includeSecrets = false;
            if (meta.module === 'settings') {
                includeSecrets = await askYesNo('是否同时导入备份里的【商家账号 / 密码哈希 / 加密密钥】？\n\n【是】= 同时导入（仅用于迁移你自己的店铺；已导入会员的明文回显依赖备份里的加密密钥）\n【否】= 不导入，保留本店凭据（推荐：防止他人备份的密码哈希/加密密钥进入本店）\n\n无论选是还是否，本次都会导入其余设置。', false);
            }
            var b = this; var t = b.innerText; b.disabled = true; b.innerText = '导入中...';
            try {
                var text = await file.text();
                var json = JSON.parse(text);
                var res = await fetch('/api/admin/backup/import', {
                    method: 'POST',
                    headers: { 'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json' },
                    body: JSON.stringify({ module: meta.module, data: json, include_secrets: includeSecrets })
                });
                if (res.status === 401) { localStorage.removeItem('ADMIN_TOKEN'); return location.replace('/admin/index.html'); }
                var out = await res.json().catch(function(){return {};});
                if (!res.ok) throw new Error(out.error || ('导入失败 ' + res.status));
                box.querySelector('#bkRes').textContent =
                    '✅ 导入成功：' + (out.imported != null ? out.imported : '?') + ' 条' +
                    (out.skipped ? '（跳过 ' + out.skipped + ' 条无效行）' : '') + '。' +
                    (out.message ? ' ' + out.message : '');
            } catch (e) {
                box.querySelector('#bkRes').textContent = '❌ ' + (e && e.message ? e.message : e);
            }
            b.disabled = false; b.innerText = t;
        });

        box._open = open;
    }

    function init() {
        var meta = attrs();
        if (!meta.module) return; // 没声明模块就不注入
        ensureStyle();
        buildModal(meta);

        var fab = document.createElement('button');
        fab.id = 'bkFab';
        fab.className = 'btn btn-primary btn-sm bkBtn';
        fab.innerHTML = '🗂 备份/还原';
        fab.title = '导出 / 导入「' + meta.label + '」数据';
        fab.addEventListener('click', function () {
            document.getElementById('bkMask').style.display = 'block';
            document.getElementById('bkBox').style.display = 'block';
        });
        document.body.appendChild(fab);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
