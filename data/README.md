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

> `export_done` 只能说明打印对话框关闭了，浏览器不会告诉前端用户是“保存为 PDF”还是取消；它用于衡量导出流程的完成率，不等同于成功生成文件。

## 解读注意

- 这个文件的作用是**长期留存**：Cloudflare 的边缘统计有留存上限，过期就查不到了。
- `pageviews` 不含只抓 HTML 的机器人（它们不执行 JS），但仍可能包含无头浏览器。
- **2026-10-18 与 2026-10-21 的 `editor_open` / `export` 包含开发期的自测请求**，不是真实用户；从 10-22 起才是干净数据。
- 新增的 `export_done` / `ai_use` / `ai_error` / `landing_error` 从 2026-12-10 起才有数据，旧行默认为 0。
- 每次运行会回看最近 7 天并覆盖合并，所以晚到的数据会自动补齐。
