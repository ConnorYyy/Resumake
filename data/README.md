# Usage snapshots

`usage-daily.csv` 由 `scripts/snapshot-usage.mjs` 每天自动生成，并通过
`.github/workflows/usage-snapshot.yml` 提交。

| 列 | 含义 | 来源 |
| --- | --- | --- |
| `date` | UTC 日期 | — |
| `pageviews` | 页面浏览数 | Cloudflare Web Analytics（真实执行 JS 的浏览器） |
| `visits` | 会话数 | 同上 |
| `editor_open` | 编辑器被打开的次数 | 站点自己的匿名计数（`/api/event/editor_open`） |
| `export` | 点击导出 PDF 的次数（确认打印前） | 同上 |
| `export_done` | 打印对话框关闭的次数（`afterprint`） | 同上 |
| `ai_use` | 点击 AI 改写的次数 | 同上 |
| `ai_error` | AI 改写失败的次数 | 同上 |
| `landing_error` | 落地页发生过 JS 错误的次数（每页最多 1 次） | 同上 |
| `export_sessions` | 当天发生过导出的去重会话数 | 导出事件路径里的匿名会话 ID |

> `export_done` 只能说明打印对话框关闭了，浏览器不会告诉前端用户是“保存为 PDF”还是取消；它用于衡量导出流程的完成率，不等同于成功生成文件。
>
> `export_sessions` 需要 2026-12-11 之后的客户端才会上报；旧客户端只有导出次数、没有会话 ID，所以早期该列为 0，不等于没人导出。

## 渠道与用户归因

事件请求有多种路径（旧路径继续兼容）：

| 路径 | 含义 |
| --- | --- |
| `/api/event/<事件名>` | 旧客户端，没有渠道信息 |
| `/api/event/<事件名>/<渠道>` | 有渠道，渠道由前端从 `document.referrer` 归类 |
| `/api/event/<事件名>/<渠道>/<会话 ID>` | 导出事件额外带匿名会话 ID |
| `/api/event/<事件名>/<渠道>/s-<来源>` | 外部来源标签（来自 `?src=reddit` 等分享链接，只保留小写字母数字下划线连字符，最长 24 位） |
| `/api/event/<事件名>/<渠道>/<会话 ID>/s-<来源>` | 导出事件同时带会话 ID 和来源标签 |

渠道是固定标签（`chatgpt`、`google`、`bing`、`wechat`、`direct`、`internal`、`other` 等），完整来源地址不会离开浏览器。会话 ID 是 12 位随机十六进制串，只存在当前标签页的 `sessionStorage`，关闭标签页即失效；不含姓名、邮箱或简历内容，只用于把同一次访问里的多次导出归到一起。来源标签用于把社群/目录等 `?src=` 分享流量归因；不带 `?src=` 的访问不会带来源段。渠道、来源和会话 ID 都存在当前标签页的 `sessionStorage`（`resumake.channel`、`resumake.src`、`resumake.session`），关闭标签页即清除。

`usage-daily.csv` 保存按事件名的总量；`usage-channels.csv` 保存 `date,event,channel,source,count` 的明细（`source` 为空表示没有 `?src=`），用于回答「哪个入口和哪个分享来源带来了编辑和导出」；旧的四列行在读取时会按空来源兼容。`preview_view`、`download_html`、`ai_success`、`feedback_sent`、`draft_stage`、`draft_stage_error` 等新事件记录在 `usage-channels.csv`。渠道白名单在 `worker/index.ts` 与 `src/services/usage.ts` 中各有一份，改动时需要同步。

## 解读注意

- 这个文件的作用是**长期留存**：Cloudflare 的边缘统计有留存上限，过期就查不到了。
- `pageviews` 不含只抓 HTML 的机器人（它们不执行 JS），但仍可能包含无头浏览器。
- **2026-10-18 与 2026-10-21 的 `editor_open` / `export` 包含开发期的自测请求**，不是真实用户；从 10-22 起才是干净数据。
- 新增的 `export_done` / `ai_use` / `ai_error` / `landing_error` 从 2026-12-10 起才有数据，旧行默认为 0。
- 每次运行会回看最近 7 天并覆盖合并，所以晚到的数据会自动补齐。
