#!/usr/bin/env node
/**
 * 每日用量快照。
 *
 * Cloudflare 的边缘统计与 Web Analytics 都有留存上限，跑久了早期数据就查不到了。
 * 这个脚本把「页面浏览 / 访问 / 编辑器打开 / 导出 PDF」按天落成 CSV 提交进仓库，
 * 让趋势可以长期保留。由 .github/workflows/usage-snapshot.yml 每天跑一次。
 * 事件路径里的渠道/来源后缀（/api/event/<事件>/<渠道>[/s-<来源>]）会另行写入
 * usage-channels.csv，用来回答「哪个入口和哪个分享来源带来了编辑和导出」。
 *
 * 每次都回看最近 7 天并与已有 CSV 合并，这样晚到的数据也能被补齐。
 * 注意：这里的日期是 UTC。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ACCOUNT_ID = process.env.CF_ACCOUNT_ID || '0df835e862cfdbfc4d554afb1c55455f';
const ZONE_ID = process.env.CF_ZONE_ID || '48189e83172bc5d94ca2ac3b13e6401b';
const RUM_SITE_TAG = process.env.CF_RUM_SITE_TAG || '0ec0bfb36d02422696b9eacdb751fdb1';

const OUT = 'data/usage-daily.csv';
const CHANNELS_OUT = 'data/usage-channels.csv';
const LOOKBACK_DAYS = 7;
const HEADER =
  'date,pageviews,visits,editor_open,export,export_done,ai_use,ai_error,landing_error,export_sessions';
const CHANNEL_HEADER = 'date,event,channel,source,count';
/**
 * 事件路径有这些形态（旧路径保持兼容）：
 *   /api/event/export                          —— 旧客户端，没有渠道
 *   /api/event/export/chatgpt                  —— 有渠道，没有会话 ID
 *   /api/event/export/chatgpt/0123456789ab     —— 导出事件额外带匿名会话 ID
 *   /api/event/editor_open/direct/s-reddit     —— 带 ?src= 来源标签
 *   /api/event/export/chatgpt/0123456789ab/s-producthunt —— 同时带会话 ID 和来源
 * 汇总时都按事件名计入 usage-daily.csv；渠道明细另存 usage-channels.csv；
 * 导出会话 ID 去重后写入 export_sessions 列，用来区分「导出次数」和「导出用户数」。
 */
const EVENT_NAMES = new Set([
  'editor_open',
  'export',
  'export_done',
  'ai_use',
  'ai_error',
  'landing_error',
  'preview_view',
  'download_html',
  'ai_success',
  'feedback_sent',
  'draft_stage',
  'draft_stage_error',
]);

if (!TOKEN) {
  console.error('缺少 CLOUDFLARE_API_TOKEN 环境变量');
  process.exit(1);
}

const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');

async function gql(query) {
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const json = await res.json();
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join('; '));
  return json.data.viewer;
}

const QUERY = `query {
  viewer {
    zones(filter: {zoneTag: "${ZONE_ID}"}) {
      events: httpRequestsAdaptiveGroups(
        limit: 5000
        filter: {
          datetime_geq: "${since}"
          clientRequestPath_like: "/api/event/%"
          edgeResponseStatus: 204
        }
      ) {
        count
        dimensions { date clientRequestPath }
      }
    }
    accounts(filter: {accountTag: "${ACCOUNT_ID}"}) {
      rum: rumPageloadEventsAdaptiveGroups(
        limit: 500
        filter: { siteTag: "${RUM_SITE_TAG}", datetime_geq: "${since}" }
      ) {
        count
        sum { visits }
        dimensions { date }
      }
    }
  }
}`;

function readExisting() {
  if (!existsSync(OUT)) return new Map();
  const lines = readFileSync(OUT, 'utf8').trim().split(/\r?\n/);
  const out = new Map();
  for (const line of lines.slice(1)) {
    const [date, pv, uv, open, exp, done, ai, aiErr, landing, sessions] = line.split(',');
    if (!date) continue;
    out.set(date, {
      pageviews: Number(pv) || 0,
      visits: Number(uv) || 0,
      editor_open: Number(open) || 0,
      export: Number(exp) || 0,
      export_done: Number(done) || 0,
      ai_use: Number(ai) || 0,
      ai_error: Number(aiErr) || 0,
      landing_error: Number(landing) || 0,
      export_sessions: Number(sessions) || 0,
    });
  }
  return out;
}

function readExistingChannels() {
  if (!existsSync(CHANNELS_OUT)) return new Map();
  const lines = readFileSync(CHANNELS_OUT, 'utf8').trim().split(/\r?\n/);
  const out = new Map();
  for (const line of lines.slice(1)) {
    const parts = line.split(',');
    let date;
    let event;
    let channel;
    let source;
    let count;
    if (parts.length >= 5) {
      [date, event, channel, source, count] = parts;
    } else {
      [date, event, channel, count] = parts;
      source = '';
    }
    if (!date) continue;
    out.set(`${date},${event},${channel},${source}`, Number(count) || 0);
  }
  return out;
}

function parseEventPath(clientRequestPath) {
  const [name = '', channel = '', ...tail] = clientRequestPath.replace('/api/event/', '').split('/');
  let source = '';
  let session = '';
  if (tail.length > 0) {
    const last = tail[tail.length - 1];
    if (last.startsWith('s-')) {
      source = last.slice(2);
      tail.pop();
    }
    if (tail.length === 1) session = tail[0];
  }
  return { name, channel: channel || 'unknown', session, source };
}

const data = await gql(QUERY);
const zone = data.zones[0];
const account = data.accounts[0];

const rows = readExisting();
const channelRows = readExistingChannels();
const blank = () => ({
  pageviews: 0,
  visits: 0,
  editor_open: 0,
  export: 0,
  export_done: 0,
  ai_use: 0,
  ai_error: 0,
  landing_error: 0,
  export_sessions: 0,
});

for (const row of account.rum ?? []) {
  const date = row.dimensions.date;
  const entry = rows.get(date) ?? blank();
  entry.pageviews = row.count;
  entry.visits = row.sum?.visits ?? 0;
  rows.set(date, entry);
}

const fresh = new Map();
const freshChannels = new Map();
const exportSessionSets = new Map();

for (const row of zone.events ?? []) {
  const date = row.dimensions.date;
  const { name, channel, session, source } = parseEventPath(row.dimensions.clientRequestPath);
  if (!EVENT_NAMES.has(name)) continue;

  // 总量按事件名累加，旧客户端（无渠道）也和带渠道的请求合并
  const counts = fresh.get(date) ?? {};
  counts[name] = (counts[name] ?? 0) + row.count;
  fresh.set(date, counts);

  // 渠道/来源明细：同一渠道和来源可能有多个会话 ID，这里必须累加而不是覆盖
  const key = `${date},${name},${channel},${source}`;
  freshChannels.set(key, (freshChannels.get(key) ?? 0) + row.count);

  // 导出会话去重：21 次导出可能只来自 4 个会话
  if (name === 'export' && session) {
    const sessions = exportSessionSets.get(date) ?? new Set();
    sessions.add(session);
    exportSessionSets.set(date, sessions);
  }
}

// 用本次查询结果覆盖回看窗口内的数据，重复运行不会累加
for (const [date, counts] of fresh) {
  const entry = rows.get(date) ?? blank();
  Object.assign(entry, counts);
  entry.export_sessions = exportSessionSets.get(date)?.size ?? 0;
  rows.set(date, entry);
}

for (const [key, count] of freshChannels) {
  channelRows.set(key, count);
}

const dates = [...rows.keys()].sort();
const body = dates
  .map((d) => {
    const r = rows.get(d);
    return `${d},${r.pageviews},${r.visits},${r.editor_open},${r.export},${r.export_done},${r.ai_use},${r.ai_error},${r.landing_error},${r.export_sessions}`;
  })
  .join('\n');

const channelBody = [...channelRows.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, count]) => `${key},${count}`)
  .join('\n');

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${HEADER}\n${body}\n`, 'utf8');
writeFileSync(CHANNELS_OUT, `${CHANNEL_HEADER}\n${channelBody}\n`, 'utf8');

console.log(`已写入 ${OUT}（${dates.length} 天）与 ${CHANNELS_OUT}（${channelRows.size} 行）`);
for (const d of dates.slice(-LOOKBACK_DAYS)) {
  const r = rows.get(d);
  console.log(
    `  ${d}  pv=${r.pageviews} uv=${r.visits} open=${r.editor_open} export=${r.export} exporters=${r.export_sessions} done=${r.export_done} ai=${r.ai_use}/${r.ai_error} landingErr=${r.landing_error}`,
  );
}
