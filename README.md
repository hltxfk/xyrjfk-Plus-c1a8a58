# hltx 发卡系统（Cloudflare Pages + D1 版）

基于 **Cloudflare Pages（Worker Advanced 模式）+ D1 数据库 + R2 对象存储** 的轻量级自动发卡系统。
前端为多页应用（MPA）静态页面，后端由 `_worker.js` 承载全部 API 与路由；支持两套前台主题（默认主题 / 仿淘宝 TBshop），PC 与移动端自适应，支付成功后自动发放卡密，支持 24 小时无人值守售卖。

---

## 目录

1. [功能特性](#1-功能特性)
2. [技术架构与目录结构](#2-技术架构与目录结构)
3. [部署教程（浏览器 + 可选 CLI）](#3-部署教程)
4. [首次登录与初始化](#4-首次登录与初始化)
5. [后台管理使用详解](#5-后台管理使用详解)
6. [前台使用说明](#6-前台使用说明)
7. [API 一览](#7-api-一览)
8. [常见问题（FAQ）](#8-常见问题faq)
9. [安全建议](#9-安全建议)

---

## 1. 功能特性

### 商城前台

- **商品系统**：多规格（SKU）商品、阶梯批发价、会员价、库存管理（自动/手动发货两种模式）
- **自选卡密 / 号码**：买家可指定购买某张卡密/号码，支持自定义加价
- **购物车**：多商品合并下单、一次结算
- **支付方式**：易支付类跳转支付（含扫码）、USDT 收款地址、余额支付、手动收款
- **自动发卡**：支付成功页直接展示卡密，支持一键复制单条/全部
- **订单查询**：订单号查询，或「联系方式 + 查单密码」查询
- **文章/公告系统**：分类、置顶、阅读量、封面图
- **自定义页面**：`/custom?alias=xxx` 映射后台自建页面（如服务条款、关于我们）
- **优惠券**：满减/折扣券、使用次数与每人限领、有效期
- **会员系统**：注册/登录、余额充值（在线支付）、余额支付、会员等级折扣、升级规则
- **SEO**：首页/商品页标题、描述自动注入

### 后台管理（浏览器操作）

- 数据仪表盘（订单/销售额/商品/会员概览）
- 商品 → 分类 / 规格 / 卡密库存管理（卡密批量导入导出）
- 图片管理（上传到 R2、图床分类、全站扫描收集、批量删除）
- 文章 / 文章分类 / 自定义页面管理
- 优惠券发放与使用记录
- 订单管理（改价、补发卡密、批量删除）
- 会员管理（余额调整、冻结、重置密码、设置等级）
- 支付网关配置
- 系统设置：基本设置（主题切换、公告、页脚 HTML、自定义 JS）、会员设置、图床设置、商家账号
- 数据备份 / 恢复（JSON 导入导出）

### 主题

| 主题 | 目录 | 风格 |
|---|---|---|
| `default` | `themes/default/` | 简洁默认风格 |
| `TBshop` | `themes/TBshop/` | 仿淘宝风格（移动端类 App 体验、底部导航、SKU 弹层） |

---

## 2. 技术架构与目录结构

```
├── _worker.js            # Cloudflare Worker（Advanced 模式入口）：全部 API + 路由重写
├── wrangler.toml         # Pages / Wrangler 配置（D1、R2 绑定）
├── config.js             # 前端全局配置（版本号、API 基础路径等）
├── schema.sql            # D1 建表 SQL（18 张表，部署时导入一次）
├── migrations/           # 数据库版本迁移清单
├── assets/               # 静态资源（jQuery、Bootstrap、编辑器等）
├── admin/                # 后台管理页面（浏览器访问 /admin/）
├── member/               # 会员中心（/member/login、/member/）
└── themes/               # 前台主题
    ├── default/          # 默认主题（index/product/cart/pay/orders/article...）
    └── TBshop/           # 仿淘宝主题
```

**关键约定（不要改名）**

- D1 绑定名必须是 **`xyfk`**（代码中写死，对应 `env.xyfk`）
- R2 绑定名必须是 **`r2`**（对应 `env.r2`，存放商品图/分类图/文章封面）
- `wrangler.toml` 的 `name` 必须与 Cloudflare 控制台中 **Pages 项目名完全一致**
- 主题由数据库 `site_config` 表的 `theme` 键决定（`default` / `TBshop`），Worker 会把 `/`、`/product`、`/cart` 等无后缀路径重写到 `themes/{theme}/...`，`/files/` 静态资源自动映射到当前主题目录

---

## 3. 部署教程

### 3.1 准备 Cloudflare 资源（浏览器操作）

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com)，左侧进入 **Workers & Pages**。
2. **创建 D1 数据库**：`Workers & Pages → D1 → Create database`，名字随意（如 `hltx-faka`），创建后记下 **Database ID**。
3. **导入建表 SQL**：进入该数据库 → `Console` 标签，把本仓库 `schema.sql` 的全部内容粘贴执行；或在本地用 Wrangler：
   ```bash
   wrangler d1 execute hltx-faka --remote --file=schema.sql
   ```
4. **创建 R2 存储桶**：`Workers & Pages → R2 → Create bucket`，名字随意（如 `hltx-faka-img`）。

### 3.2 部署方式 A：GitHub 自动部署（推荐，全程浏览器）

1. 将本仓库推送到你的 GitHub。
2. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**，选择该仓库。
3. 构建设置：
   - **Framework preset**：`None`
   - **Build command**：留空
   - **Build output directory**：`/`（仓库根目录，即 `_worker.js` 所在目录）
4. 部署完成后，在项目 **Settings → Bindings** 中添加：
   - **D1 database**：Variable name 填 `xyfk`，选择刚建的数据库
   - **R2 bucket**：Variable name 填 `r2`，选择刚建的存储桶
5. **Settings → Domains** 绑定自定义域名（或直接使用 `xxx.pages.dev`）。
6. 以后每次 `git push` 到主分支都会自动重新部署。

> ⚠️ 绑定名称 `xyfk` / `r2` 必须一字不差，否则页面会报数据库/存储错误。

### 3.3 部署方式 B：Wrangler CLI 上传

1. 安装并登录：
   ```bash
   npm i -g wrangler
   wrangler login
   ```
2. 修改 `wrangler.toml`：
   - `name` = 你的 Pages 项目名（与控制台一致）
   - `d1_databases.database_id` = 3.1 步创建的 D1 Database ID
   - `r2_buckets.bucket_name` = 你的 R2 桶名
3. 创建 Pages 项目并上传（Advanced 模式，`_worker.js` 会被识别为入口）：
   ```bash
   wrangler pages deploy . --project-name=你的项目名
   ```

### 3.4 验证部署

浏览器访问你的域名：

- `/` → 应显示商城首页
- `/admin/` → 应显示后台登录页
- `/member/login` → 会员登录页

若首页空白/500，多半是 D1 绑定名不对或 `schema.sql` 未导入，看 Pages 的 **Functions → Real-time Logs** 排错。

---

## 4. 首次登录与初始化

1. 浏览器打开 `https://你的域名/admin/`（或 `/admin/index.html`）。
2. 商家账号由 **数据库预设**提供（写在 `schema.sql` 的 `site_config` 表，代码里无任何硬编码凭据）：
   - 用户名：`admin`
   - 密码：`123456`（仅存 PBKDF2 哈希）
3. 登录后**立即修改密码**：后台 → **系统设置 → 商家账号**，可查看/修改登录用户名和密码（保存后自动写入 D1）。登录令牌（`admin_token`）不在后台页面管理，更换方式见「安全建议」第 1 条。
4. 后台登录支持**图形验证码**（可选开启 Cloudflare Turnstile 人机验证，见系统设置）。

---

## 5. 后台管理使用详解

登录后进入 `/admin/dashboard.html`，左侧为功能菜单。

### 5.1 仪表盘

今日/累计订单数、销售额、商品数、会员数概览，快速入口。

### 5.2 商品管理（`商品 → 商品列表`）

1. **先建分类**：`商品 → 商品分类`，设置名称、排序、分类图。
2. **添加商品**：填写商品名、分类、描述（富文本）、标签（如 `热销`，支持 `b1#颜色`/`b2#颜色`/`#颜色` 自定义徽章颜色）、封面图。
3. **添加规格（SKU）**：每个商品下可多个规格，字段包括：
   - 规格名、售价、排序、颜色标记、规格图
   - **发货模式**：`自动`（按卡密库库存自动发卡）/ `手动`（后台人工发货）
   - 随机模式文案（如"默认随机"）、自选标签（如"自选卡密/号码"）、自选加价
   - 批发配置（如 `5=3,10=2` 表示买 5 个单价 3 元、买 10 个单价 2 元）
   - 会员价开关（开启后按会员等级折扣计算会员价）
4. **卡密库存**：`卡密管理` 里给"自动发货"规格导入卡密（一行一条，支持 `规格名:卡密` 分组格式批量导入），可导出、删除、查看售卖状态。

### 5.3 图片管理

- 上传图片（自动压缩、生成缩略图，存入 R2），支持分类、搜索、批量删除、复制链接
- **扫描全站**：把文章/商品描述里引用的外部图片收集入库
- 在商品/文章编辑器中点图片按钮即可从图库选择

### 5.4 文章与页面

- **文章**：分类、标题、富文本内容、封面、置顶、显示/隐藏；用于教程、公告
- **自定义页面**：`页面管理` 创建内容后得到 `/custom?alias=别名` 链接，可挂到页脚导航（如服务条款、关于我们）

### 5.5 优惠券

- 类型：满减（`subtract`）/ 折扣（`percent`）
- 可设最低消费、总发行量、每人限用次数、生效/失效时间、启用开关
- 前台结算页输入券码抵扣；后台可查看每张券的使用记录

### 5.6 订单管理

- 按订单号/联系方式/状态筛选，查看卡密发放详情
- 改价、手动补发卡密、删除订单、批量清理

### 5.7 会员管理

- 会员列表、余额调整、冻结/解冻、重置密码、设置会员等级
- **会员设置**（系统设置内）：会员功能开关、会员等级（名称+折扣）、升级规则（累计充值满 X 元自动升到某等级）

### 5.8 支付网关（`支付管理`）

可配置多个支付方式，前台结算页展示：

- **跳转类支付**（易支付/epay 类）：填网关 ID、名称、商户参数、支付跳转地址，支持扫码/跳转
- **USDT 收款**：填钱包地址，前台展示地址+复制按钮，买家转账后轮询到账状态
- **余额支付**：会员登录后自动出现（无需配置）
- 未配置在线支付时走"手动收款"流程

### 5.9 系统设置

| 标签 | 内容 |
|---|---|
| **基本设置** | 站点名称/Logo/Favicon、公告、联系方式、**主题切换（default / TBshop）**、页脚 HTML、自定义 JS、Turnstile/验证码开关、SEO 描述 |
| **会员设置** | 会员功能开关、会员等级（名称+折扣）、升级规则（累计充值满 X 元自动升到某等级） |
| **图床设置** | 图片上传/压缩参数 |
| **商家账号** | 后台登录用户名/密码（存 D1，可查看明文、随时修改）；登录令牌 `admin_token` 只存 D1，登录时下发 |

### 5.10 数据备份

`备份管理` 可将全站数据（商品/卡密/订单/配置）导出为 JSON，或从 JSON 恢复，迁移新部署时先导入备份即可。

---

## 6. 前台使用说明

### 购物流程

1. 首页/分类页浏览商品 → 进入商品详情
2. 选择规格（SKU）→ 选择购买方式（**默认随机** 自动发卡 / **自选卡密/号码** 指定购买，需加价时会显示差价）
3. 加入购物车（多商品可合并）或立即购买
4. 购物车填写联系方式、查单密码 → 选择支付方式 → 可用优惠券
5. 支付成功页直接显示卡密（一键复制单条/全部）；手动发货商品显示"等待发货"提示
6. 之后随时可通过 **订单查询**（订单号 或 联系方式+查单密码）找回卡密

### 会员中心（`/member/login`）

- 注册/登录会员，绑定邮箱
- 余额充值（在线支付）→ 用余额支付订单
- 查看我的订单、余额流水、修改密码
- 会员等级享受对应折扣（下单时自动显示会员价/折后价）

### 文章/教程

`/articles` 列表页按分类浏览，支持搜索、置顶公告。

---

## 7. API 一览

<details>
<summary>点击展开（前后端同域，前缀 <code>/api</code>）</summary>

**商城（无需登录）**
`GET /api/shop/config` · `GET /api/shop/products` · `GET /api/shop/product` · `GET /api/shop/categories` · `GET /api/shop/gateways` · `GET /api/shop/articles/list` · `GET /api/shop/article/get` · `GET /api/shop/article/categories` · `GET /api/shop/page/get` · `GET /api/shop/cards/notes` · `POST /api/shop/order/create` · `GET /api/shop/order/status` · `GET /api/shop/orders/query` · `POST /api/shop/pay` · `POST /api/shop/cart/checkout` · `POST /api/shop/coupon/validate`

**会员（Bearer Token）**
`POST /api/member/register` · `POST /api/member/login` · `GET /api/member/profile` · `POST /api/member/change_password` · `GET /api/member/orders` · `POST /api/member/recharge` · `POST /api/member/balance_pay` · `GET /api/member/transactions` · `GET /api/member/captcha`

**后台（Bearer ADMIN_TOKEN）**
`/api/admin/login`、dashboard、products/categories/cards、images、articles/pages、coupons、orders、members、gateways、account、backup/export|import、captcha 等。

</details>

---

## 8. 常见问题（FAQ）

**Q：部署后打开首页报 500 / "Database error"？**
A：检查 Pages → Settings → Bindings 里 D1 绑定名是否为 `xyfk`；并确认 `schema.sql` 已完整执行（D1 控制台应能看到 18 张表）。

**Q：图片上传失败？**
A：检查 R2 绑定名是否为 `r2`；桶名与 `wrangler.toml` 中 `bucket_name` 是否一致。

**Q：怎么换主题？**
A：后台 → 系统设置 → 基本设置 → 主题选择（`default` / `TBshop`），保存后刷新前台即可，无需重新部署。

**Q：忘记后台密码怎么办？**
A：后台账号存在 D1 的 `site_config` 表（`admin_user` / `admin_pass_hash` 等键），可在 D1 控制台查看/修改；或删除对应键后重新执行 `schema.sql`，会重新写入预设 `admin / 123456`。

**Q：支付后没发卡？**
A：检查该规格是否为"自动发货"且卡密库存充足；"手动发货"商品需在后台订单管理中人工补发。订单查询页也可随时找回已发卡密。

**Q：本地开发怎么跑？**
A：`wrangler pages dev .`（需先在 `wrangler.toml` 配好 D1/R2，或用 `--d1`/`--r2` 参数本地模拟）。

---

## 9. 安全建议

1. **部署后第一件事**：修改数据库预设的默认后台密码（`admin/123456`，预设在 `schema.sql`）。商家登录令牌 `admin_token` 在首次运行时随机生成并存入 D1，**从零部署无需更换**；需要作废旧令牌的场景只有两种：① 导入过「系统设置」备份（登录令牌一律丢弃并重新生成，且商家凭据/密钥默认不导入，迁移自己的店铺需在导入弹窗中显式选择）；② 怀疑令牌泄露时在 D1 执行 `DELETE FROM site_config WHERE key='admin_token'` 手动轮换（所有后台会话需重新登录，最长约 60 秒全部生效）。
2. 后台 `系统设置` 里开启**图形验证码 / Cloudflare Turnstile**，防暴力破解。
3. 自定义页脚 HTML / 自定义 JS 是给站长的自由注入能力，请勿把后台权限交给不可信的人。
4. 生产环境务必使用 HTTPS（Cloudflare 默认提供）。
5. 定期用 `备份管理` 导出数据备份；升级前先备份 D1。

---

## 开源许可

自用项目，按需修改。有问题提 Issue。
