/* [新增] 优惠券输入组件（商品页 / 购物车页通用）
 * 使用方式：用户输入券码点「使用」→ 调 /api/shop/coupon/validate 校验 → 成功后 window._couponCode 随下单请求携带
 * 叠加规则：优惠券在会员折扣/批发价“取低者”之后的应付金额上抵扣（服务端结算为准）
 */
(function () {
    'use strict';
    if (window._couponJsLoaded) return;
    window._couponJsLoaded = true;
    window._couponCode = '';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function ruleText(info) {
        if (!info) return '';
        var t = info.type === 'percent' ? ('折扣券 ' + info.value + ' 折') : ('立减 ' + info.value + ' 元');
        if (info.min_amount > 0) t += '，满 ' + info.min_amount + ' 元可用';
        return t;
    }

    function currentAmount(isCart) {
        try {
            if (isCart) {
                var el = document.getElementById('total-price-pc') || document.getElementById('total-price-mobile');
                return el ? (parseFloat(el.textContent) || 0) : 0;
            }
            var p = document.getElementById('p-display-price');
            var q = document.getElementById('buy-qty');
            var price = p ? (parseFloat(p.textContent) || 0) : 0;
            var qty = q ? (parseInt(q.value) || 1) : 1;
            return price * qty;
        } catch (e) { return 0; }
    }

    function syncAll(from) {
        document.querySelectorAll('.coupon-code-input').forEach(function (i2) {
            if (i2 !== from) i2.value = from.value;
        });
    }

    function buildBox(isCart) {
        var wrap = document.createElement('div');
        wrap.className = 'mb-3 coupon-entry-box';
        wrap.innerHTML =
            '<div class="fw-bold mb-1 small text-muted">优惠券 <span class="fw-normal" style="font-size:11px;">(可与会员折扣/批发价叠加)</span></div>' +
            '<div class="input-group input-group-sm" style="max-width:320px;">' +
            '<input type="text" class="form-control coupon-code-input" placeholder="输入优惠券码（可选）" style="font-size:13px;">' +
            '<button class="btn btn-outline-primary coupon-apply-btn" type="button" style="font-size:13px;">使用</button>' +
            '</div>' +
            '<div class="coupon-msg small mt-1"></div>';
        var input = wrap.querySelector('.coupon-code-input');
        var btn = wrap.querySelector('.coupon-apply-btn');
        var msg = wrap.querySelector('.coupon-msg');

        function clearCoupon() { window._couponCode = ''; msg.textContent = ''; msg.style.color = ''; }

        input.addEventListener('input', function () { syncAll(input); if (!input.value.trim()) clearCoupon(); });
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); btn.click(); }
        });

        btn.addEventListener('click', async function () {
            var code = input.value.trim();
            if (!code) { clearCoupon(); return; }
            btn.disabled = true; btn.textContent = '...';
            try {
                var res = await fetch('/api/shop/coupon/validate', {
                    method: 'POST',
                    headers: Object.assign({ 'Content-Type': 'application/json' },
                        localStorage.getItem('member_token') ? { 'Authorization': 'Bearer ' + localStorage.getItem('member_token') } : {}),
                    body: JSON.stringify({ code: code, amount: currentAmount(isCart) })
                });
                var data = await res.json();
                if (data && data.valid) {
                    window._couponCode = data.code;
                    var txt = '✓ 已启用：' + esc(data.name || data.code) + '（' + esc(ruleText(data)) + '）';
                    if (data.discount > 0) txt += '，本单可抵扣 ¥' + Number(data.discount).toFixed(2);
                    msg.textContent = txt; msg.style.color = '#198754';
                } else {
                    clearCoupon();
                    msg.textContent = '✗ ' + ((data && data.error) || '优惠券不可用');
                    msg.style.color = '#dc3545';
                }
            } catch (e) {
                clearCoupon();
                msg.textContent = '✗ 校验失败，请重试';
                msg.style.color = '#dc3545';
            } finally {
                btn.disabled = false; btn.textContent = '使用';
            }
        });
        return wrap;
    }

    function insertBeforeEl(el, id, isCart) {
        if (!el || document.getElementById(id)) return;
        var box = buildBox(isCart);
        box.id = id;
        var target = el.closest('.mb-2') || el.parentElement || el;
        target.parentElement.insertBefore(box, target);
    }

    function inject() {
        // 商品页：插入到支付方式区块前（右侧栏异步渲染，轮询注入）
        insertBeforeEl(document.getElementById('payment-method-list'), 'product-coupon-box', false);
        insertBeforeEl(document.getElementById('payment-method-list-mobile'), 'product-coupon-box-mobile', false);
        // 购物车页：PC / 移动端各插一份（输入实时联动）
        insertBeforeEl(document.getElementById('cart-payment-list-pc'), 'cart-coupon-box-pc', true);
        insertBeforeEl(document.getElementById('cart-payment-list-mobile'), 'cart-coupon-box-mobile', true);
    }

    // [总开关] 后台关闭优惠券模块 → 两个前台主题都不渲染优惠券输入框
    // 未配置/获取失败时按开启处理，最终以服务端 resolveCoupon 强制校验为准
    async function bootInject() {
        var enabled = true;
        try {
            var res = await fetch('/api/shop/config');
            var cfg = await res.json();
            if (cfg && cfg.coupon_module_enabled === '0') enabled = false;
        } catch (e) { /* 配置拉取失败，按开启处理 */ }
        if (!enabled) {
            window._couponCode = '';
            return;
        }
        var tries = 0;
        var timer = setInterval(function () {
            tries++;
            inject();
            var done = document.getElementById('product-coupon-box') || document.getElementById('cart-coupon-box-pc') || document.getElementById('cart-coupon-box-mobile');
            if (done || tries >= 60) clearInterval(timer);
        }, 400);
    }
    bootInject();
})();
