/** 顯示名稱集中管理：資料來源 public/data/lexicon.json（WORLD_LORE_AND_NAMING.md V1.0）。
 *  程式中不得另外寫死角色、區域、NPC、道具或系統用語名稱。 */
export interface NamedThing { zh: string; en?: string; confirmed?: boolean }
/** trait／blurb：角色專屬特質（世界觀背景設定，不代表任何遊戲能力；完整設定見 docs/ECONORIA_CHARACTER_LORE.md） */
export interface CharacterName { zh: string; en: string; title: string; fur: string; personality: string; line: string; trait?: { zh: string; en: string }; blurb?: string }
export interface Lexicon {
  schemaVersion: 1;
  game: { zh: string; en: string; season: string; tagline: string };
  world: { continent: { zh: string; en: string }; islands: Record<string, { zh: string; en: string; textbook: string }> };
  regions: Record<string, { zh: string; en: string; battleBg: string; bossBg: string }>;
  lockedRegionLabel: string;
  characters: Record<string, CharacterName>;
  characterOrder: string[];
  npc: { mentor: { assetId: string; zh: string; en: string; title: string; line: string }; companion: { assetId: string; zh: string; en: string; title: string; description: string } };
  terms: Record<'player' | 'mainQuest' | 'trial' | 'monster' | 'guardian' | 'currency' | 'heart' | 'exp' | 'expShort' | 'level' | 'levelShort' | 'repair' | 'journal' | 'backpack' | 'codex' | 'housing' | 'challenge' | 'map' | 'settings' | 'fog' | 'finalTrial' | 'shop' | 'trialComplete' | 'seasonClear', string> & { finalBoss: string | null };
  nav: Record<'map' | 'journal' | 'backpack' | 'repair' | 'settings', string>;
  items: Record<string, string>;
  events: Record<'encounter' | 'trialStart' | 'correct' | 'wrong' | 'heal' | 'rescue' | 'regionClear' | 'shard' | 'levelUp' | 'guidance' | 'finalPass' | 'finalFail' | 'shardGet' | 'seasonClear', string>;
  outcomes: Record<'full' | 'partial' | 'pending', string>;
  enemies: Record<string, NamedThing>;
  trials: Record<string, NamedThing>;
  rewardLabels: Record<string, string>;
  finalBoss: { enemyId: string; zh: string; en: string; title: string };
  narrator: string;
  shards: Record<string, string>;
  system: string;
}

export let L: Lexicon;
export function setLexicon(x: Lexicon) { L = x; }

export const islandName = (id: string) => L.world.islands[id] ?? { zh: id, en: id, textbook: '' };
/** 區域名：第一季已定案區域顯示正式名；其他章節顯示「未開放區域」，不顯示未定案提案名 */
export const regionName = (chapter: string) => L.regions[chapter]?.zh ?? L.lockedRegionLabel;
export const regionEn = (chapter: string) => L.regions[chapter]?.en ?? '';
export const characterName = (id: string): CharacterName => L.characters[id] ?? { zh: id, en: id, title: '', fur: '', personality: '', line: '' };
export const enemyName = (idOrPath: string) => L.enemies[idOrPath.split('/').pop() ?? '']?.zh ?? L.terms.monster;
export const trialName = (nodeId: string) => L.trials[nodeId]?.zh ?? nodeId;
export const itemName = (id: string) => L.items[id] ?? id;
/** 獎勵事件名稱：依事件 ID 前綴取用（舊存檔內的文字標籤作為後備） */
export const rewardLabel = (eventId: string, fallback: string) => L.rewardLabels[eventId.split(':')[0]] ?? fallback;
export const shardName = (chapter: string) => L.shards?.[chapter] ?? L.items['memory-shard'];
