type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown> & { class?: string; on?: Record<string, (e: any) => void> };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v as Record<string, any>)) el.addEventListener(ev, fn);
    else if (k === 'class') el.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && typeof v !== 'string') (el as any)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}
function append(el: Node, children: Child[]) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
}

/** 素材 URL：相對於部署根目錄（GitHub Pages /econoria/ 亦適用） */
export const asset = (p: string) => (p.startsWith('assets/') || p.startsWith('data/') ? './' + p : p);

/** 圖片：載入失敗時顯示「素材缺失」占位，不中斷遊戲 */
export function img(src: string, alt: string, cls = '', extra: Attrs = {}): HTMLElement {
  const el = h('img', { src: asset(src), alt, class: cls, decoding: 'async', ...extra });
  el.addEventListener('error', () => {
    const ph = h('div', { class: cls + ' missing-asset', role: 'img', 'aria-label': alt + '（素材缺失）' }, '素材缺失', h('small', null, src));
    el.replaceWith(ph);
  }, { once: true });
  return el;
}

const RICH_ALLOWED: Record<string, string[]> = { sub: [], sup: [], p: [], br: [], span: ['blank'], table: ['q'], tbody: [], thead: [], tr: [], td: [], th: [], div: ['tblwrap'] };
/** 白名單 HTML 轉 DOM（上下標、表格、填空）；其餘一律以純文字呈現 */
export function rich(text: string, format: 'plain' | 'html-subset' | undefined): DocumentFragment {
  const frag = document.createDocumentFragment();
  if (format !== 'html-subset') { frag.append(document.createTextNode(text)); return frag; }
  const doc = new DOMParser().parseFromString(`<body>${text}</body>`, 'text/html');
  const walk = (src: Node, dst: Node) => {
    for (const n of Array.from(src.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE) dst.appendChild(document.createTextNode(n.textContent ?? ''));
      else if (n.nodeType === Node.ELEMENT_NODE) {
        const tag = (n as Element).tagName.toLowerCase();
        if (!(tag in RICH_ALLOWED)) { walk(n, dst); continue; }
        const el = document.createElement(tag);
        const cls = ((n as Element).getAttribute('class') ?? '').split(/\s+/).filter((c) => RICH_ALLOWED[tag].includes(c));
        if (cls.length) el.className = cls.join(' ');
        if (tag === 'span' && cls.includes('blank')) { el.setAttribute('aria-label', '空格'); el.textContent = '　　　'; }
        else walk(n, el);
        if (tag === 'table') { const wrap = document.createElement('div'); wrap.className = 'table-scroll'; wrap.tabIndex = 0; wrap.appendChild(el); dst.appendChild(wrap); }
        else dst.appendChild(el);
      }
    }
  };
  walk(doc.body, frag);
  return frag;
}

export function confirmDialog(message: string, okText = '確定', cancelText = '取消'): Promise<boolean> {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog', 'aria-label': '確認' },
      h('p', null, message),
      h('div', { class: 'row end' },
        h('button', { class: 'btn ghost', on: { click: () => { dlg.close(); resolve(false); } } }, cancelText),
        h('button', { class: 'btn primary', 'data-testid': 'confirm-ok', on: { click: () => { dlg.close(); resolve(true); } } }, okText)));
    dlg.addEventListener('cancel', () => resolve(false));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.appendChild(dlg);
    dlg.showModal();
  });
}

/** 圖形放大檢視：按鈕縮放、可捲動；Esc 關閉 */
export function openZoom(src: string, alt: string) {
  let scale = 1;
  const pic = img(src, alt, 'zoom-img');
  const box = h('div', { class: 'zoom-box', tabIndex: 0 }, pic);
  const apply = () => { (pic as HTMLElement).style.width = `${scale * 100}%`; label.textContent = `${Math.round(scale * 100)}%`; };
  const label = h('span', { class: 'zoom-label', 'aria-live': 'polite' }, '100%');
  const dlg = h('dialog', { class: 'dialog zoom', 'aria-label': '圖形放大：' + alt },
    h('div', { class: 'row between' },
      h('div', { class: 'row' },
        h('button', { class: 'btn small', 'aria-label': '縮小', on: { click: () => { scale = Math.max(1, scale - 0.5); apply(); } } }, '－'),
        label,
        h('button', { class: 'btn small', 'aria-label': '放大', on: { click: () => { scale = Math.min(4, scale + 0.5); apply(); } } }, '＋'),
        h('button', { class: 'btn small ghost', on: { click: () => { scale = 1; apply(); } } }, '重設')),
      h('button', { class: 'btn small', 'data-testid': 'zoom-close', on: { click: () => dlg.close() } }, h('img', { src: asset('assets/ui/icons/icon-close.webp'), alt: '', class: 'ic sm', 'aria-hidden': 'true' }), '關閉')),
    box,
    h('p', { class: 'muted small' }, alt));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.appendChild(dlg);
  dlg.showModal();
}

export function toast(msg: string) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
