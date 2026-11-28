import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const lex = JSON.parse(readFileSync(new URL('../../public/data/lexicon.json', import.meta.url), 'utf8'));
const season = JSON.parse(readFileSync(new URL('../../public/data/seasons/season-01.json', import.meta.url), 'utf8'));
const items = JSON.parse(readFileSync(new URL('../../public/data/config/items.json', import.meta.url), 'utf8'));

test('正式命名（WORLD_LORE_AND_NAMING V1.0）', () => {
  assert.equal(lex.world.islands.microria.zh, '米克羅亞島');
  assert.equal(lex.world.islands.macroria.zh, '馬克羅亞島');
  assert.deepEqual(Object.fromEntries(Object.entries(lex.characters).map(([id, c]: any) => [id, `${c.zh}/${c.en}/${c.title}`])), {
    'orange-tabby': '莫卡/Moka/逐光探險家', tortoiseshell: '琥珀/Amber/暮光遊俠', 'black-white': '諾克斯/Nox/星語法師',
    calico: '米露/Milu/博識學者', 'gray-tabby': '洛恩/Roun/銀盾騎士',
  });
  assert.equal(lex.npc.companion.en, 'bubu', 'bubu 小寫');
  assert.equal(lex.npc.mentor.zh, '啾啾菇');
  assert.deepEqual(Object.fromEntries(Object.entries(lex.regions).map(([k, v]: any) => [k, v.zh])), { CH03: '星願市集', CH04: '齒輪工坊', CH05: '紫晶礦山', CH06: '迷霧商都遺跡', CH07: '銀衡公會' });
  assert.equal(lex.terms.currency, '喵幣'); assert.equal(lex.terms.heart, '愛心'); assert.equal(lex.terms.repair, '記憶修復');
  assert.deepEqual(lex.nav, { map: '地圖', journal: '日誌', backpack: '背包', repair: '修復', settings: '設定' });
});

test('命名涵蓋所有角色、魔物、節點與道具 ID', () => {
  for (const id of lex.characterOrder) assert.ok(lex.characters[id], id);
  for (const n of season.nodes) assert.ok(lex.trials[n.id], n.id);
  for (const r of season.regions) for (const e of [...r.enemies, r.guardian.enemy]) assert.ok(lex.enemies[e.split('/').pop()], e);
  for (const it of items.items) assert.ok(lex.items[it.id], it.id);
});

test('程式與公開資料不再出現教材化地名、舊名稱或寫死的舊用語', () => {
  const bad = /上冊島|下冊島|Pupu Gu|金幣|橘貓探險家|玳瑁遊俠|黑白貓法師|三花學者|灰虎斑騎士|喵險日誌|錯題修復/;
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = [...walk('src'), 'public/data/world.json', 'public/data/seasons/season-01.json', 'public/data/config/items.json', 'public/data/lexicon.json', 'public/data/config/shop.json', 'public/data/story/s01.json'].filter((f) => /\.(ts|json)$/.test(f));
  const hits = files.filter((f) => bad.test(readFileSync(f, 'utf8').replace(/金幣小精靈/g, '')));
  assert.deepEqual(hits, []);
});

test('命名 V1.1：18 個知識試煉、15 種魔物與最終魔王已定案', () => {
  assert.equal(Object.keys(lex.trials).length, 18);
  for (const [id, t] of Object.entries<any>(lex.trials)) assert.equal(t.confirmed, true, id);
  assert.equal(lex.trials['CH04-04'].zh, '產量齒輪'); assert.equal(lex.trials['CH07-01-02'].zh, '三色利潤水晶');
  assert.equal(lex.enemies['supply-demand-slime'].zh, '供需波波怪');
  assert.equal(lex.enemies['coin-spirit'].zh, '金幣小精靈', '魔物名；貨幣仍為喵幣');
  assert.equal(lex.terms.currency, '喵幣');
  assert.equal(lex.enemies['lost-memory-guardian-boss'].zh, '艾爾・記憶守護者');
  assert.deepEqual(lex.finalBoss, { enemyId: 'novis', zh: '諾維斯', en: 'Novis', title: '失憶迷霧之主' });
  assert.ok(season.finalBoss.enemy.endsWith('/novis'), '最終魔王使用自己的素材，不以區域守護者代替');
  assert.equal(lex.events.guidance, '導師的提點'); assert.equal(lex.events.rescue, '導師的守護');
  assert.equal(lex.items['kibble-pack'], '貓乾乾補給包');
});
