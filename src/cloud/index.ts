/** 依設定與網址決定雲端模式。教師測試模式（?teacher=1）與題庫審閱模式（?review=1）一律不連雲端，避免混入正式學生資料。 */
import type { SeasonData } from '../types.ts';
import type { CloudBackend, CloudConfig } from './types.ts';
import { CloudSession } from './session.ts';
import { FirebaseBackend } from './firebase.ts';
import { MockBackend } from './mock.ts';

export type CloudMode = 'off' | 'firebase' | 'emulator' | 'mock';
export interface CloudSetup { mode: CloudMode; session: CloudSession | null; cfg: CloudConfig | null; reason: string }

export function chooseCloudMode(cfg: CloudConfig | null, params: URLSearchParams, season: SeasonData, teacherMode: boolean, reviewMode: boolean): { mode: CloudMode; reason: string } {
  // 教師測試版（season.allowDemoQuestions = teacher-only）才接受 ?cloud=mock／emulator；公開版建置會把這個設定清成 false
  const teacherBuild = season.allowDemoQuestions === 'teacher-only';
  const want = params.get('cloud');
  if (teacherMode || reviewMode) return { mode: 'off', reason: '教師測試／審閱模式不連雲端' };
  if (want === 'mock' && teacherBuild) return { mode: 'mock', reason: '模擬雲端（本機測試，非 Firebase）' };
  if (want === 'emulator' && teacherBuild) return { mode: 'emulator', reason: 'Firebase Emulator（本機）' };
  if (cfg?.enabled && cfg.firebase.apiKey && cfg.firebase.projectId && cfg.firebase.appId) return { mode: 'firebase', reason: '' };
  return { mode: 'off', reason: cfg?.enabled ? '雲端設定不完整' : '雲端尚未啟用' };
}

export async function setupCloud(cfg: CloudConfig | null, mode: CloudMode, appVersion: string, seasonId: string): Promise<CloudSetup> {
  if (mode === 'off' || !cfg && mode === 'firebase') return { mode: 'off', session: null, cfg, reason: '' };
  const base: CloudConfig = cfg ?? { enabled: true, provider: 'firebase', sdkVersion: '10.14.1', firebase: { apiKey: '', authDomain: '', projectId: '', appId: '' }, emulator: null, allowGuest: false, allowPlayWhilePending: false, allowGuestImport: false, syncDebounceMs: 8000, battleSyncDebounceMs: 120000 };
  let effective = base;
  let backend: CloudBackend;
  if (mode === 'mock') { effective = { ...base, syncDebounceMs: 800, battleSyncDebounceMs: 3000 }; backend = new MockBackend(); }
  else if (mode === 'emulator') {
    effective = { ...base, firebase: { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-econoria', appId: 'demo-app' }, emulator: { authUrl: 'http://127.0.0.1:9099', firestoreHost: '127.0.0.1', firestorePort: 8080 } };
    backend = new FirebaseBackend(effective);
  } else backend = new FirebaseBackend(base);
  await backend.init();
  return { mode, session: new CloudSession(backend, effective, appVersion, seasonId), cfg: effective, reason: '' };
}
