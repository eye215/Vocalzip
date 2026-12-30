/* 지워진 곡 되살리기 (#/deleted-songs, from 내 곡). Songs only: lessons and recordings stay permanently deleted (D04).
 * Reads the server's kept versions (vocal_history, own rows) and the copies on this device; writes nothing until
 * 되살리기 is confirmed. Rules: app/song-restore-model.js. Off in 체험 모드 (no account there). */
(() => {
'use strict';
const VZ = window.VZ, R = window.VzipSongRestore, esc = VZ.esc;
if (!R || window.VZIP_DEMO) return;
VZ.songRestore = {};
const when = ms => ms ? new Date(ms).toLocaleString('ko-KR', {month:'long', day:'numeric', hour:'numeric', minute:'2-digit'}) : '';
async function versions() {
  const out = []; let problem = '';
  if (window.vzipCloudSignedIn?.()) {
    try { for (const v of await window.vzipCloudRecordVersions()) out.push({at:Date.parse(v.at), read:() => window.vzipCloudRecordVersion(v.id)}); }
    catch (error) { console.warn(error); problem = '서버에 남은 기록을 읽지 못했어요. 이 기기에 남은 사본만 찾아봤어요.'; }
  } else problem = '로그인하면 서버에 남은 기록에서도 찾을 수 있어요.';
  for (const c of await window.VzipDeviceStore?.copies?.().catch(() => []) || []) out.push({at:Number(c.at) || 0, read:async () => JSON.parse(c.text)});
  return {list:out.sort((a, b) => b.at - a.at), problem};
}
VZ.route('deleted-songs', {title:'지워진 곡 되살리기', tab:'songs', back:true, noAutoRefresh:true,
  render:() => '<p class="muted" style="margin:0 0 12px">지금 목록에 없는 곡을 예전 기록에서 찾아요. 되살리면 녹음·레슨·연습도 다시 이 곡으로 보여요.</p><div data-deleted-songs role="status" aria-live="polite"><p class="muted">찾는 중이에요…</p></div>',
  async mount(main) {
    const host = main.querySelector('[data-deleted-songs]');
    let found, problem = '', media = [];
    try { const v = await versions(); problem = v.problem; found = await R.find(VZ.db, v.list); media = await VZ.media.list().catch(() => []); }
    catch (error) { console.error(error); problem = '예전 기록을 읽지 못했어요.'; found = {items:[], unknown:[], failed:1}; }
    if (!host.isConnected) return;
    if (!problem && (found.failed || found.partial)) problem = '예전 기록 일부를 읽지 못했어요. 찾는 곡이 없으면 다시 찾아 주세요.';
    const row = (x, i) => {
      const s = x.song, takes = media.filter(m => String(m.songId) === x.id).length, scores = (Array.isArray(s.scores) ? s.scores : []).filter(f => f && !f.deleted).length;
      const has = [s.show, takes && '녹음 ' + takes + '개', s.lyrics && '가사', scores && '악보 ' + scores + '개'].filter(Boolean).join(' · ');
      return '<div class="item" data-deleted-song="' + esc(x.id) + '"><span class="item-main"><span class="item-title">' + esc(s.title) + '</span>' + (has ? '<span class="item-sub">' + esc(has) + '</span>' : '') +
        '<span class="item-sub">' + esc(x.marked ? (x.deletedAt ? when(x.deletedAt) + '에 지워짐' : '지운 시각은 남아 있지 않아요') : when(x.copyAt) + '까지 있었어요') + '</span></span><button type="button" class="btn sm" data-bring="' + i + '" aria-label="' + esc(s.title) + ' 되살리기">되살리기</button></div>';
    };
    host.innerHTML = (problem ? '<p class="muted" data-restore-problem>' + esc(problem) + '</p>' : '') +
      (found.items.length ? '<div class="list">' + found.items.map(row).join('') + '</div>' : VZ.empty('music-notes', '되살릴 수 있는 곡을 찾지 못했어요.')) +
      (found.unknown.length ? '<p class="small muted">지운 곡 ' + found.unknown.length + '개는 남은 사본이 없어요.</p>' : '') +
      (problem ? '<button type="button" class="btn ghost" data-restore-retry>다시 찾기</button>' : '');
    host.querySelector('[data-restore-retry]')?.addEventListener('click', () => VZ.render());
    host.querySelectorAll('[data-bring]').forEach(b => { b.onclick = async () => {
      const x = found.items[+b.dataset.bring], owner = window.vzipCloudUserId?.() || '';
      const twin = VZ.db.songs.some(s => String(s.title).trim().toLowerCase() === String(x.song.title).trim().toLowerCase());
      if (!await VZ.confirm('곡 되살리기', '"' + x.song.title + '" 곡을 ' + when(x.copyAt) + ' 기록으로 되살릴까요?\n지금 있는 다른 기록은 그대로예요.' + (twin ? '\n같은 이름의 곡이 이미 있어서 두 곡으로 보여요.' : ''), {ok:'되살리기'})) return;
      if ((window.vzipCloudUserId?.() || '') !== owner) { VZ.toast('로그인 계정이 바뀌었어요. 다시 찾아 주세요.', 'error'); return; }
      if (VZ.change(db => { R.restore(db, x); }, {silent:true})) { VZ.toast('곡을 되살렸어요.'); VZ.nav('#/song/' + encodeURIComponent(x.id)); }
    }; });
  }});
})();
