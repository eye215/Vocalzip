/* 내 로드맵: what to fix next, from how the person sings lately — app/roadmap-model.js decides. Since the 성장 merge
 * (2026-11-29, 합치기 1) it has no screen of its own: 단계 (#/levels, app/levels.js) shows it — "지금 손볼 곳" with its
 * exercises under the level card, each 기본기 tile's 손볼 곳 / 괜찮아요 chip, and the full line on an area's page.
 * #/roadmap leads to #/levels (replaced, so 뒤로 does not bounce back into the old address).
 * Nothing is stored: it is worked out from the analysed recordings (VZ.practiceTips over this device's media list) and
 * the 기본기 records every time, so a newly analysed recording changes it at once. Its focus exercises are the ones
 * 오늘의 연습 puts first (app/practice-set.js passes V.roadmap().focus to the set). */
(()=>{
'use strict';
const V=window.VZ,R=window.VzipRoadmap,D=window.VzipDailySet;
if(!V||!R||typeof document==='undefined')return;
const mediaList=()=>{try{return V.media?.cached?.()||[];}catch{return [];}};
const isOn=id=>{const pf=D?.prefs?.(V.db),e=D?.exercise?.(id);return !!e&&!!pf&&!pf.off[id]&&!pf.groupsOff[e.group];};
/** Today's roadmap ({basis, focus, areas}); null when it cannot be worked out. Reading it writes nothing. */
V.roadmap=()=>{
  try{const files=mediaList(),tips=V.practiceTips&&files.length?V.practiceTips(files):{enough:false,count:0,tips:[]};return R.build({db:V.db,today:V.today(),tips,isOn:id=>!D||isOn(id)});}
  catch(error){console.error(error);return null;}
};
V.roadmapSummary=r=>R.summary(r);
/** Whether a focus exercise is on in 오늘의 연습 편집 (the 단계 page says so under it). */
V.roadmapIsOn=id=>!D||isOn(id);
/** The words of an area's state as the roadmap sees it. */
V.roadmapState={fix:'손볼 곳',ok:'괜찮아요',skill:'기본기',unknown:'아직 몰라요'};
V.route('roadmap',{title:'단계',back:true,tab:'growth',tabFrom:['home'],render:()=>'',mount(){location.replace('#/levels');}});
})();
