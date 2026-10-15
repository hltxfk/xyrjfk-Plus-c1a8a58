# migrations/ — 自动建库 + 版本化迁移

> **全自动。** 首次部署自动跑 `schema.sql` 建库；以后更新按版本号自动跑增量迁移。
> 你不需要再去 D1 控制台手工执行 SQL（当然手工跑 `schema.sql` 依然可以，脚本是幂等的）。

---

## 三个文件的分工

| 文件 | 作用 | 什么时候跑 |
|---|---|---|
| `../schema.sql` | **全量建库**，永远维护到最新版本 | 每次补齐都先跑它 |
| `migrations/manifest.json` | 版本清单：`latest` + 增量文件映射 | worker 每次启动读它 |
| `migrations/vN_xxx.sql` | **增量**迁移 | 版本落后时自动跑 |

`manifest.json` 示例：

```json
{
  "latest": 3,
  "files": {
    "2": "migrations/v2_add_member_level.sql",
    "3": "migrations/v3_add_invoice.sql"
  }
}
```

---

## worker 启动时做什么

每个运行实例第一次处理请求时自动执行（挂在 `ctx.waitUntil` 里，**不阻塞任何请求**）：

1. 读 `migrations/manifest.json` 拿到 `latest`
2. 查 `site_config.schema_version`
3. **已是最新** → 打一行日志，结束（快路径，不写库）
4. **需要补齐** → 依次跑：
   - `schema.sql`（幂等全量：补缺表、缺索引、缺预设数据）
   - 所有 `migrations/vN.sql`（**容错模式**：已应用过的语句自动跳过）
   - 写入 `schema_version = latest`

全程 try/catch —— 失败只在 Cloudflare 日志里报错，**绝不影响线上业务**。

---

## ✅ 自动收敛：忘合并也不会漂移

这是设计里最关键的一点。

新库不是只跑 `schema.sql` 就完事 —— 它会**把增量也跑一遍**，已经存在的列/表自动跳过
（只容忍 `duplicate column name` / `already exists` 这类"已应用过"的报错，其他错误照旧抛出）。

所以：

| | 新装的库 | 从老版本升级上来的库 |
|---|---|---|
| 最终结构 | ✅ 一致 | ✅ 一致 |

**即使你忘了把增量合并进 `schema.sql`，新老库也不会出现"新库缺列、老库有列"的漂移。**

> 不过还是建议合并进 `schema.sql` —— 让它始终是可读的"当前结构全貌"，别人看一份文件就懂。
> 有自动收敛兜底，忘了也不会出事。

---

## ⚠ 一个绕不开的限制：SQLite 不会给已有表补列

`CREATE TABLE IF NOT EXISTS` 在**已存在的表**上是**空操作**。所以：

- **新增表 / 新增索引** → 写进 `schema.sql` 就行（新库老库都能补上）
- **给已有表加列** → 必须写 `migrations/vN_xxx.sql`，内容是 `ALTER TABLE ... ADD COLUMN ...`
  （新库会由自动收敛补上，老库由增量补上）

---

## 怎么写一个新的增量

1. 在 `migrations/` 下新建 `v<下一个序号>_<简短描述>.sql`

```sql
-- v2: 会员等级配置                                -- 2026-11-03
-- 适用：从 v1 升级

ALTER TABLE users ADD COLUMN nickname TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS member_levels (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    level    INTEGER UNIQUE NOT NULL,
    name     TEXT DEFAULT '',
    discount REAL DEFAULT 100
);
```

2. **同步合并进 `../schema.sql`**（推荐；忘了也不会漂移，但建议保持同步）
3. 更新 `manifest.json`：`latest` 加一，并在 `files` 里登记文件名
4. 新增了表/列的话，加进 `_worker.js` 的 `REQUIRED_SCHEMA`，否则启动自检不会提醒你

改完推 GitHub，重新部署 worker 即可 —— **不需要碰 D1 控制台**。

---

## 日志怎么看

**Cloudflare Dashboard** → Workers & Pages → 你的 worker → **Logs / 实时日志**
或本地 `npx wrangler tail`

```
[hltx] ✓ 全新库建库完成：schema.sql(34/34)，schema_version=1
[hltx] ✓ 数据库结构自检通过（schema 与代码一致）
```
```
[hltx] ✓ 旧库补齐完成：schema.sql(34/34) + v2(5/5)，schema_version=2
```
```
[hltx] ✓ 数据库已是最新版本 v2，无需迁移
```
```
[hltx] ⚠ 自动建库/迁移失败（不影响已可用功能，请检查日志）：...
[hltx] ⚠ 数据库结构落后于代码，共 1 处缺失，请执行 migrations/ 下对应的增量 SQL：
[hltx]   - 缺列 users.nickname
```

---

## 还有一道保险：只读自检

除自动迁移外，worker 还会做一次**纯只读**的结构自检（对照 `_worker.js` 的 `REQUIRED_SCHEMA`），
缺哪张表/哪个列直接列出来。它**绝不写库**，只是把问题暴露在日志里。

---

## 🔒 安全：这些文件不会被公网下载

`_worker.js` 已拦截公网对 `*.sql`、`*.md`、`/migrations/*` 的访问（返回 404）。
worker 内部通过 `X-Internal-Asset: 1` 头读取它们，不受影响。

**这点很重要**：`schema.sql` 里的支付网关配置含私钥，绝不能被人从 `https://你的域名/schema.sql` 下载到。
