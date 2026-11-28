#!/usr/bin/env node
/** 驗證 public/data：題目 schema、ID 唯一、答案在選項內、素材存在、section 在賽季白名單、節點題量。 */
import { readFileSync, existsSync } from 'node:fs';
import { validateQuestion, nodeForSection } from '../src/data/validate.ts';
const season = JSON.parse(readFileSync('public/data/seasons/season-01.json', 'utf8'));
const world = JSON.parse(readFileSync('public/data/world.json', 'utf8'));
const errors = [], warns = [];
const ids = new Map();
const perNode = Object.fromEntries(season.nodes.map((n) => [n.id, { demo: 0, official: 0 }]));
for (const f of season.questionFiles) {
  const p = 'public/' + f;
  if (!existsSync(p)) { warns.push('題庫檔不存在：' + f); continue; }
  const d = JSON.parse(readFileSync(p, 'utf8'));
  if (d.schemaVersion !== 1) errors.push(f + '：schemaVersion 必須為 1');
  for (const q of d.questions) {
    for (const e of validateQuestion(q)) errors.push(`${f} ${q.id}：${e}`);
    if (ids.has(q.id)) errors.push(`ID 重複：${q.id}（${ids.get(q.id)}、${f}）`); else ids.set(q.id, f);
    const node = nodeForSection(season, q.section);
    if (!node) errors.push(`${q.id}：section ${q.section} 不在第一季白名單`);
    else perNode[node][q.mode === 'demo' ? 'demo' : 'official']++;
    for (const m of q.media ?? []) if (!existsSync('public/' + m.src)) errors.push(`${q.id}：素材不存在 ${m.src}`);
  }
}
const assetRefs = [world.worldMap.image, ...world.islands.map((i) => i.image), ...world.chapters.filter((c) => c.map).map((c) => c.map),
  ...season.regions.flatMap((r) => [r.battleBg, r.bossBg, ...r.enemies.map((e) => 'assets/' + e + '/idle.webp'), 'assets/' + r.guardian.enemy + '/defeated.webp'])];
for (const a of assetRefs) if (!existsSync('public/' + a)) errors.push('引用素材不存在：' + a);
for (const n of season.nodes) if (n.enemy && !existsSync(`public/assets/${n.enemy}/idle.webp`)) errors.push(`${n.id} 魔物素材不存在`);
// MVP-04：最終試煉、商店、劇情
const F = season.finalBoss;
if (F?.enabled) {
  for (const pose of ['idle', 'hurt', 'attack', 'defeated', 'portrait', 'restored']) if (!existsSync(`public/assets/${F.enemy}/${pose}.webp`)) errors.push(`最終魔王素材不存在：${F.enemy}/${pose}`);
  if (!existsSync('public/' + F.background)) errors.push('最終試煉背景不存在：' + F.background);
  if (F.perRegion * season.regions.length < F.questions) warns.push(`最終試煉：每區 ${F.perRegion} 題 × ${season.regions.length} 區 < ${F.questions} 題`);
  if (F.passScore > F.questions) errors.push('最終試煉通過門檻大於題數');
}
if (existsSync('public/data/config/shop.json')) {
  const shop = JSON.parse(readFileSync('public/data/config/shop.json', 'utf8'));
  const ids = new Set();
  for (const o of shop.offers) {
    if (ids.has(o.id)) errors.push('商品 ID 重複：' + o.id); ids.add(o.id);
    if (!Number.isInteger(o.price) || o.price < 0 || !Number.isInteger(o.qty) || o.qty < 1) errors.push('商品價格或數量錯誤：' + o.id);
    if (!existsSync('public/' + o.icon)) errors.push('商品圖示不存在：' + o.icon);
  }
}
if (existsSync('public/data/story/s01.json')) {
  const st = JSON.parse(readFileSync('public/data/story/s01.json', 'utf8'));
  const nodeIds = st.regions.flatMap((r) => r.nodes.map((n) => n.nodeId)).sort().join();
  if (nodeIds !== season.nodes.map((n) => n.id).sort().join()) errors.push('劇情節點與第一季節點不一致');
  if (st.status !== 'final') warns.push(`劇情文字狀態為 ${st.status}（待教師確認）`);
}
if (season.nodes.length !== 18) errors.push(`第一季節點應為 18，實際 ${season.nodes.length}`);
console.log('節點題量（official / demo）：');
for (const [k, v] of Object.entries(perNode)) console.log(`  ${k}: ${v.official} / ${v.demo}${v.official + v.demo < season.encounter.normalQuestions ? '  ← 不足 ' + season.encounter.normalQuestions + ' 題' : ''}`);
for (const w of warns) console.log('警告：' + w);
for (const e of errors) console.log('錯誤：' + e);
console.log(errors.length ? `驗證失敗（${errors.length}）` : '驗證通過');
process.exit(errors.length ? 1 : 0);
