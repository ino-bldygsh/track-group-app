'use strict';
const CFG = window.APP_CONFIG || {};
const SHARED = Boolean(CFG.SUPABASE_URL && CFG.SUPABASE_KEY && CFG.TEAM_EMAIL);
const range = (a, b) => Array.from({ length: (b - a) / 2 + 1 }, (_, i) => a + i * 2);
const BLOCKS = {
  middle: { name: '中距離', paces: range(56, 78), example: '例：400m × 8本（r=200m jog）' },
  long: { name: '長距離', paces: range(68, 98), example: '例：1000m × 5本（r=200m jog）' }
};
// 各テーブルで行を特定する列
const KEYS = { members: ['id'], block_settings: ['block'], practices: ['day', 'block'], assignments: ['day', 'block', 'member_id'], member_notes: ['day', 'member_id'] };
const DEFAULT_NAMES = ['佐藤','鈴木','高橋','田中','伊藤','渡辺','山本','中村','小林','加藤','吉田','山田'];

const $ = id => document.getElementById(id);
const keyOf = (table, row) => KEYS[table].map(k => row[k]).join('|');
const emptyData = () => ({ members: {}, block_settings: {}, practices: {}, assignments: {}, member_notes: {} });

// ---- 端末内の保存 ----
const PREFIX = SHARED ? 'tg:shared:' : 'tg:local:';
function load(name, fallback) {
  try { return JSON.parse(localStorage.getItem(PREFIX + name)) ?? fallback; } catch { return fallback; }
}
let storageOk = true;
function save(name, value) {
  try { localStorage.setItem(PREFIX + name, JSON.stringify(value)); storageOk = true; }
  catch { storageOk = false; }
}

let cache = load('data', emptyData());   // 保存が確定したデータ
cache.member_notes ||= {};
let queue = load('queue', {});           // 未送信の変更（再読み込みしても残る）
const today = () => new Date().toLocaleDateString('sv-SE');
const view = load('view', {});
let poolCollapsed = Boolean(view.poolCollapsed);
let block = BLOCKS[view.block] ? view.block : 'middle';
// 同じ日のうちは再読み込みしても見ていた日付を保つ
let day = view.savedOn === today() && view.day ? view.day : today();

let db = null, signedIn = false, channel = null, live = false;
let loadedDays = new Set(), syncError = '';

// ---- 表示するデータ = 確定データ + 未送信の変更 ----
function rows(table) {
  const out = { ...cache[table] };
  for (const op of Object.values(queue)) {
    if (op.table !== table) continue;
    const k = keyOf(table, op.row);
    out[k] = { ...out[k], ...op.row };
  }
  return out;
}

// ---- 変更の書き込み ----
function write(table, row) {
  const k = keyOf(table, row);
  if (!SHARED) {
    cache = load('data', cache);
    cache[table][k] = { ...cache[table][k], ...row };
    save('data', cache);
    return;
  }
  const id = table + ':' + k;
  if (storageOk) queue = load('queue', queue);
  queue[id] = { table, row: { ...queue[id]?.row, ...row }, rev: Date.now() + ':' + Math.random() };
  save('queue', queue);
  scheduleFlush();
}

let flushTimer, flushing = false, writeCount = 0;
function scheduleFlush(ms = 300) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms); }
async function flush() {
  if (!db || !signedIn || flushing || !navigator.onLine) return renderStatus();
  flushing = true;
  let sent = false;
  try {
    while (Object.keys(queue).length) {
      const [id, op] = Object.entries(queue)[0];
      const { error } = await db.from(op.table).upsert(op.row, { onConflict: KEYS[op.table].join(',') });
      if (error) throw error;
      const k = keyOf(op.table, op.row);
      cache[op.table][k] = { ...cache[op.table][k], ...op.row };
      writeCount++;
      if (storageOk) queue = load('queue', queue);
      if (queue[id]?.rev === op.rev) delete queue[id];  // 送信中に再変更された分は残す
      save('data', cache); save('queue', queue);
      sent = true;
    }
    syncError = '';
  } catch (e) {
    syncError = e.message || '通信エラー';
    scheduleFlush(5000);
  }
  flushing = false;
  renderStatus();
  if (sent) scheduleRefresh();
}

// ---- 最新データの取得 ----
let refreshTimer, refreshSeq = 0;
function scheduleRefresh(ms = 200) { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, ms); }
async function fetchAll(table, filter) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select('*');
    if (filter) q = q.eq('day', filter);
    for (const col of KEYS[table]) q = q.order(col);
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    all.push(...data);
    if (data.length < 1000) return all;
  }
}
async function refresh() {
  if (!db || !signedIn) return;
  const seq = ++refreshSeq, target = day, writes = writeCount;
  try {
    const tables = Object.keys(KEYS);
    const results = await Promise.all(tables.map(t => fetchAll(t, KEYS[t].includes('day') ? target : null)));
    if (seq !== refreshSeq) return;
    if (writes !== writeCount) return scheduleRefresh();  // 取得中に送信があったら取り直す
    tables.forEach((t, i) => {
      if (KEYS[t].includes('day')) {
        for (const [k, r] of Object.entries(cache[t])) if (r.day === target) delete cache[t][k];
      } else cache[t] = {};
      for (const r of results[i]) cache[t][keyOf(t, r)] = r;
    });
    loadedDays.add(target);
    save('data', cache);
    syncError = '';
    render();
  } catch (e) {
    syncError = e.message || '通信エラー';
    renderStatus();
    scheduleRefresh(5000);
  }
}

// ---- 画面用の読み出し ----
const members = () => Object.values(rows('members'))
  .map(m => ({ ...m, note: rows('member_notes')[day + '|' + m.id]?.note || '' }))
  .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ja'));
const practice = (b = block) => rows('practices')[day + '|' + b] || {};
const slotOf = (id, b = block) => rows('assignments')[[day, b, id].join('|')]?.slot || '';
const basePaces = () => practice().paces || rows('block_settings')[block]?.paces || BLOCKS[block].paces;
function shownPaces() {
  // 選手がいる枠は、ペース設定がずれても必ず表示する
  const used = Object.values(rows('assignments'))
    .filter(a => a.day === day && a.block === block && a.slot && a.slot !== 'other').map(a => Number(a.slot));
  return [...new Set([...basePaces(), ...used])].sort((a, b) => a - b);
}

// この日のペース枠を固定し、後で標準を変えても過去の表が変わらないようにする
function pinPaces() {
  if (!practice().paces && (!SHARED || loadedDays.has(day))) write('practices', { day, block, paces: basePaces() });
}
function move(id, slot) {
  if (slotOf(id) === slot) return;
  pinPaces();
  write('assignments', { day, block, member_id: id, slot });
}

// ---- 描画 ----
let selected = null, dragging = null, renderPending = false, lastTap = null;
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function chip(m) {
  const hasNote = Boolean((m.note || '').trim());
  const c = el('button', {
    type: 'button',
    className: 'chip' + (hasNote ? ' has-note' : ''),
    title: hasNote ? 'メモあり・長押しまたはダブルタップで編集' : '長押しまたはダブルタップでメモを編集',
    'aria-label': m.name + (hasNote ? '（メモあり）' : '（メモなし）')
  }, m.name);
  c.dataset.id = m.id;
  const other = block === 'middle' ? 'long' : 'middle';
  const s = slotOf(m.id, other);
  if (s) c.append(el('span', { className: 'tag', title: BLOCKS[other].name + 'で選択済み' }, BLOCKS[other].name[0] + (s === 'other' ? ' 別' : ' ' + s)));
  c.addEventListener('pointerdown', startDrag);
  c.addEventListener('click', e => { if (e.detail === 0) { e.stopPropagation(); openMemo(m); } }); // キーボード操作
  return c;
}
function zone(slot, title, list, collapsible = false) {
  const label = el('div', { className: 'label' }, el('b', {}, title), el('small', {}, list.length + '人'));
  if (collapsible) {
    const count = label.querySelector('small');
    label.replaceChildren(el('button', {
      type: 'button',
      className: 'pool-toggle',
      textContent: `${poolCollapsed ? '▶' : '▼'} ${title}`,
      ariaLabel: poolCollapsed ? '名前置き場を表示' : '名前置き場を隠す',
      ariaExpanded: String(!poolCollapsed),
      onclick: e => {
        e.stopPropagation();
        poolCollapsed = !poolCollapsed;
        saveView();
        render();
      }
    }), count);
  }
  const z = el('div', { className: 'zone' + (collapsible && poolCollapsed ? ' pool-collapsed' : '') },
    label,
    el('div', { className: 'chips' }, ...list.map(chip)));
  z.dataset.slot = slot;
  return z;
}
function render() {
  if (dragging) { renderPending = true; return; }
  document.body.dataset.block = block;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.block === block));
  $('day').value = day;
  for (const f of ['place', 'menu']) if (document.activeElement !== $(f)) $(f).value = practice()[f] || '';
  $('menu').placeholder = BLOCKS[block].example;

  const all = members();
  const bySlot = {};
  let total = 0, chosen = 0;
  for (const m of all) {
    const s = slotOf(m.id);
    if (!s && !m.active) continue;
    total++; if (s) chosen++;
    (bySlot[s] ||= []).push(m);
  }
  $('count').textContent = `${BLOCKS[block].name}：選択済み ${chosen}人 / 名簿 ${total}人`;
  const paces = shownPaces();
  $('board').style.gridTemplateRows = `repeat(${Math.ceil(paces.length / 2) || 1}, auto)`;
  const makomanai = (practice().place || '').trim() === '真駒内';
  $('board').replaceChildren(...paces.map(p => {
    const convertedPace = (p * 307 / 400).toFixed(1);
  const title = makomanai ? `${p}秒（${convertedPace}秒）` : `${p}秒`;
    return zone(String(p), title, bySlot[p] || []);
  }));
  $('other').replaceChildren(zone('other', '別メニュー', bySlot.other || []));
  $('pool').replaceChildren(zone('', '名前置き場', bySlot[''] || [], true));
  renderStatus();
}
function renderStatus() {
  const pending = Object.keys(queue).length;
  let text, warn = true;
  if (!storageOk) text = '⚠ この端末に保存できません（プライベートブラウズ等を解除してください）';
  else if (!SHARED) text = 'お試しモード：この端末だけに保存（他の端末と共有されません）';
  else if (!navigator.onLine) text = `オフライン：未送信 ${pending}件（電波が戻ると送信します）`;
  else if (!db) text = `接続できません。再読み込みしてください（未送信 ${pending}件）`;
  else if (!signedIn) text = 'ログインが必要です';
  else if (syncError) text = `同期できません：${syncError}（未送信 ${pending}件・再試行中）`;
  else if (pending) text = `送信中… ${pending}件`;
  else if (!live || !loadedDays.has(day)) text = '接続中…';
  else { text = '✓ 保存済み・リアルタイム共有中'; warn = false; }
  $('status').textContent = text;
  $('status').classList.toggle('warn', warn);
  $('logoutBtn').hidden = !(SHARED && signedIn);
}

// ---- ドラッグ移動 ----
function toggleSelect(id) {
  selected = selected === id ? null : id;
  document.body.classList.toggle('picking', !!selected);
  render();
}
const zoneAt = (x, y) => document.elementFromPoint(x, y)?.closest('.zone');
function startDrag(e) {
  if (e.button !== 0 || dragging) return;
  const source = e.currentTarget, id = source.dataset.id;
  const x0 = e.clientX, y0 = e.clientY, startDay = day, startBlock = block;
  let ghost = null, longPressed = false;
  const longPressTimer = setTimeout(() => {
    longPressed = true;
    openMemo(members().find(m => m.id === id));
  }, 650);
  dragging = id;
  const onMove = ev => {
    if (ev.pointerId !== e.pointerId) return;
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) return;
      clearTimeout(longPressTimer);
      ghost = source.cloneNode(true);
      ghost.classList.add('ghost');
      document.body.append(ghost);
    }
    ghost.style.left = ev.clientX - 30 + 'px';
    ghost.style.top = ev.clientY - 40 + 'px';
    document.querySelectorAll('.zone.over').forEach(z => z.classList.remove('over'));
    zoneAt(ev.clientX, ev.clientY)?.classList.add('over');
    // 画面の端に近づいたら自動スクロール
    if (ev.clientY < 60) scrollBy(0, -14);
    else if (ev.clientY > innerHeight - 30) scrollBy(0, 14);
  };
  const onEnd = ev => {
    if (ev.pointerId !== e.pointerId) return;
    clearTimeout(longPressTimer);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onEnd);
    removeEventListener('pointercancel', onEnd);
    const target = ghost && zoneAt(ev.clientX, ev.clientY);
    const wasDrag = !!ghost;
    ghost?.remove();
    document.querySelectorAll('.zone.over').forEach(z => z.classList.remove('over'));
    dragging = null;
    if (ev.type === 'pointerup' && day === startDay && block === startBlock) {
      if (target) { move(id, target.dataset.slot); selected = null; document.body.classList.remove('picking'); render(); }
      else if (!wasDrag && !longPressed) {
        const now = Date.now();
        if (lastTap?.id === id && now - lastTap.time < 450) {
          selected = null; document.body.classList.remove('picking'); lastTap = null;
          openMemo(members().find(m => m.id === id));
        } else {
          lastTap = { id, time: now };
          toggleSelect(id);
        }
      }
      else render();
    } else render();
    renderPending = false;
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onEnd);
  addEventListener('pointercancel', onEnd);
}
document.querySelector('main').addEventListener('click', e => {
  const zone = e.target.closest('.zone');
  if (!selected || !zone || e.target.closest('.chip')) return;
  move(selected, zone.dataset.slot);
  toggleSelect(selected);
});
// ---- 入力・ボタン ----
function saveView() { save('view', { block, day, savedOn: today(), poolCollapsed }); }
function switchView() {
  selected = null; document.body.classList.remove('picking'); lastTap = null;
  document.activeElement?.blur();
  saveView(); render(); scheduleRefresh(0);
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { block = b.dataset.block; switchView(); });
$('day').onchange = () => { day = $('day').value || today(); switchView(); };
for (const f of ['place', 'menu']) {
  $(f).oninput = () => { write('practices', { day, block, [f]: $(f).value }); renderStatus(); };
  $(f).onblur = () => render();
}
$('resetBtn').onclick = () => {
  if (!confirm(`${day} の${BLOCKS[block].name}の全員を名前置き場に戻します。${SHARED ? '他の端末にも反映されます。' : ''}よろしいですか？`)) return;
  for (const m of members()) if (slotOf(m.id)) move(m.id, '');
  render();
};

let rosterAtOpen = [];
$('rosterBtn').onclick = () => {
  if (SHARED && !Object.keys(rows('members')).length && !loadedDays.size) return alert('名簿を読み込んでから編集してください。');
  rosterAtOpen = members().filter(m => m.active);
  $('rosterText').value = rosterAtOpen.map(m => m.name).join('\n');
  $('rosterError').textContent = '';
  $('rosterDlg').returnValue = '';
  $('rosterDlg').showModal();
};
$('rosterDlg').querySelector('[value=ok]').onclick = e => {
  e.preventDefault();
  const names = $('rosterText').value.split(/\r?\n/).map(s => s.split('\t')[0].trim()).filter(Boolean);
  if (new Set(names).size !== names.length) { $('rosterError').textContent = '同じ名前があります。姓名などで区別してください。'; return; }
  const existing = members();
  names.forEach((name, i) => {
    const m = existing.find(x => x.name === name && x.active) || existing.find(x => x.name === name);
    if (!m) write('members', { id: crypto.randomUUID(), name, sort: i, active: true });
    else if (m.sort !== i || !m.active) write('members', { id: m.id, name, sort: i, active: true });
  });
  // 開いた時点で表示されていて消された人だけ外す（他の端末で追加された人は消さない）
  for (const m of rosterAtOpen) if (!names.includes(m.name)) write('members', { id: m.id, name: m.name, sort: m.sort, active: false });
  $('rosterDlg').close();
  render();
};

let memoTarget = null;
function openMemo(member) {
  if (!member) return;
  memoTarget = member;
  $('memoTitle').textContent = `${member.name}のメモ（${day}）`;
  $('memoText').value = member.note || '';
  $('memoDlg').showModal();
  $('memoText').focus();
}
$('memoDlg').querySelector('[value=ok]').onclick = e => {
  e.preventDefault();
  if (!memoTarget) return;
  write('member_notes', { day, member_id: memoTarget.id, note: $('memoText').value.trim() });
  $('memoDlg').close();
  memoTarget = null;
  render();
};
$('memoDlg').querySelector('[value=cancel]').onclick = () => { memoTarget = null; };

let paceTarget, pacesAtOpen;
function paceRow(value = '') {
  const input = el('input', { type: 'number', min: 30, max: 300, step: 'any', value, inputMode: 'decimal' });
  input.setAttribute('aria-label', 'ペース（秒）');
  const row = el('div', { className: 'pace-row' }, input);
  row.append(el('button', { type: 'button', textContent: '×', ariaLabel: '削除', onclick: () => row.remove() }));
  return row;
}
$('paceBtn').onclick = () => {
  paceTarget = { day, block };
  pacesAtOpen = shownPaces();
  $('paceTitle').textContent = `${BLOCKS[block].name}の400m LAPペース設定`;
  $('paceList').replaceChildren(...pacesAtOpen.map(paceRow));
  $('paceError').textContent = '';
  $('paceDlg').showModal();
};
$('addPace').onclick = () => { const r = paceRow(); $('paceList').append(r); r.firstChild.focus(); };
$('paceDlg').querySelector('[value=ok]').onclick = e => {
  e.preventDefault();
  const values = [...$('paceList').querySelectorAll('input')].map(i => Number(i.value));
  if (!values.length || values.some(v => !(v >= 30 && v <= 300))) { $('paceError').textContent = '30〜300秒で1つ以上入力してください。'; return; }
  const paces = [...new Set(values)].sort((a, b) => a - b);
  for (const a of Object.values(rows('assignments'))) {
    if (a.day === paceTarget.day && a.block === paceTarget.block && pacesAtOpen.includes(Number(a.slot)) && !paces.includes(Number(a.slot)))
      write('assignments', { ...a, slot: '' });
  }
  write('practices', { ...paceTarget, paces });
  write('block_settings', { block: paceTarget.block, paces });
  $('paceDlg').close();
  render();
};

// ---- 起動・ログイン ----
function onSession(session) {
  const was = signedIn;
  signedIn = !!session;
  if (signedIn) {
    if ($('loginDlg').open) $('loginDlg').close();
    if (!was || !channel) subscribe();
    flush(); scheduleRefresh(0);
  } else {
    live = false;
    if (channel) { db.removeChannel(channel); channel = null; }
    if (navigator.onLine && !$('loginDlg').open) $('loginDlg').showModal();
  }
  renderStatus();
}
function subscribe() {
  if (channel) db.removeChannel(channel);
  channel = db.channel('team-board');
  for (const table of Object.keys(KEYS))
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => scheduleRefresh());
  channel.subscribe(state => {
    live = state === 'SUBSCRIBED';
    if (live) scheduleRefresh(0);  // 再接続の間に変わった分を取り直す
    renderStatus();
  });
}
$('loginDlg').addEventListener('cancel', e => e.preventDefault());
$('loginForm').onsubmit = async e => {
  e.preventDefault();
  $('loginError').textContent = '';
  const { error } = await db.auth.signInWithPassword({ email: CFG.TEAM_EMAIL, password: $('password').value });
  if (error) $('loginError').textContent = 'ログインできません：' + error.message;
  else $('password').value = '';
};
$('logoutBtn').onclick = async () => {
  if (Object.keys(queue).length) return alert('未送信の変更があります。送信が終わってからログアウトしてください。');
  await db.auth.signOut({ scope: 'local' });
  cache = emptyData(); loadedDays.clear(); save('data', cache); render();
};

addEventListener('online', () => {
  if (SHARED && !db) return location.reload();
  flush(); scheduleRefresh(); renderStatus();
});
addEventListener('offline', () => { live = false; renderStatus(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { flush(); scheduleRefresh(); } });
// 通知を取りこぼした場合に備えて定期的にも取り直す
setInterval(() => { if (!document.hidden) { scheduleRefresh(0); if (Object.keys(queue).length) flush(); } }, 30000);
addEventListener('storage', e => {  // 同じ端末の別タブ
  if (!e.key?.startsWith(PREFIX)) return;
  cache = load('data', cache); queue = load('queue', queue); render();
});

if (!SHARED && !Object.keys(cache.members).length)
  DEFAULT_NAMES.forEach((name, i) => write('members', { id: 'sample-' + i, name, sort: i, active: true }));
render();
if (SHARED && window.supabase) {
  db = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
  // コールバック内で直接APIを呼ぶと固まることがあるため後回しにする
  db.auth.onAuthStateChange((_event, session) => setTimeout(() => onSession(session)));
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
