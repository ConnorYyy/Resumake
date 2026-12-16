#!/usr/bin/env node
/**
 * Google Search Console「效果」导出摘要。
 *
 * 用法：
 *   1. 在 GSC 导出过去 28 天的 CSV 压缩包，解压到某个目录；
 *   2. node scripts/gsc-summary.mjs <目录>
 *
 * 脚本按表头识别 查询数.csv / 网页.csv / 图表.csv / 设备.csv / 国家_地区.csv，
 * 打印总量、Top 查询和 Top 页面，方便每周对比。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('用法：node scripts/gsc-summary.mjs <GSC 导出目录>');
  process.exit(1);
}
if (!statSync(dir).isDirectory()) {
  console.error('请传入解压后的目录');
  process.exit(1);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      field = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
    } else if (c !== '\r') field += c;
  }
  row.push(field);
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}

const num = (v) => Number(String(v ?? '').replace(/,/g, '').replace('%', '')) || 0;
const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.csv'));
const tables = {};
for (const file of files) {
  const rows = parseCsv(readFileSync(join(dir, file), 'utf8'));
  if (rows.length < 2) continue;
  const head = rows[0].join(',');
  if (head.includes('热门查询')) tables.queries = rows;
  else if (head.includes('排名靠前的网页')) tables.pages = rows;
  else if (head.includes('日期')) tables.dates = rows;
  else if (head.includes('设备')) tables.devices = rows;
  else if (head.includes('国家/地区')) tables.countries = rows;
}

if (tables.dates) {
  const body = tables.dates.slice(1);
  const clicks = body.reduce((a, r) => a + num(r[1]), 0);
  const impr = body.reduce((a, r) => a + num(r[2]), 0);
  console.log('日期范围:', body[0]?.[0], '→', body[body.length - 1]?.[0]);
  console.log(`总计: ${clicks} clicks / ${impr} impressions / CTR ${((clicks / Math.max(1, impr)) * 100).toFixed(2)}%`);
}

function top(name, table, n = 15) {
  if (!table) return;
  console.log(`\nTop ${n} ${name}:`);
  table
    .slice(1)
    .sort((a, b) => num(b[2]) - num(a[2]))
    .slice(0, n)
    .forEach((r) => console.log(`  ${r[1].padStart(4)} clicks  ${r[2].padStart(5)} impr  CTR ${r[3].padStart(6)}  pos ${r[4].padStart(6)}  ${r[0].replace(/\s+/g, ' ')}`));
}

top('queries', tables.queries);
top('pages', tables.pages);

if (tables.devices) {
  console.log('\nDevices:');
  tables.devices.slice(1).forEach((r) => console.log(`  ${r[0]}: ${r[1]} clicks / ${r[2]} impr / CTR ${r[3]} / pos ${r[4]}`));
}
if (tables.countries) {
  console.log('\nTop countries by impressions:');
  tables.countries
    .slice(1)
    .sort((a, b) => num(b[2]) - num(a[2]))
    .slice(0, 8)
    .forEach((r) => console.log(`  ${r[0]}: ${r[1]} clicks / ${r[2]} impr / CTR ${r[3]} / pos ${r[4]}`));
}
