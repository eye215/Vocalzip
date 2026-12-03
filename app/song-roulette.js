/* 🎲 곡 룰렛 (owner, 2026-11-25: "게임같이 아예 랜덤으로 골라주기도"): my song titles spin like a slot and stop on one
 * (app/song-pick-model.js random: 보류·지운 곡 제외, 오늘 안 부른 곡 우선). 이 곡 부르기 opens the recorder on it;
 * 다시 돌리기 spins again. Nothing is saved. With reduced motion the spin is skipped and the song shows at once.
 * Owner, 2026-12-03 (아이패드로 곡을 띄우고 아이폰으로 녹음): once a song lands, two more —
 *   · 휴대폰으로 녹음 (not on a phone: app/record-handoff.js sends the song to the account's phone);
 *   · 악보 보기 (the light score viewer, app/score-ink.js), or 악보 올리기 when the song has no score yet
 *     (the song's 악보 tab with its PDF 올리기 sheet open). */
(function(){
'use strict';
const V=window.VZ;if(!V)return;
const esc=s=>V.esc(String(s??''));
const day=()=>V.today();
const mediaRows=()=>(V.media?.cached?.()||[]).map(m=>({songId:m?.songId,date:V.media?.dateOf?.(m)||''}));
const titles=()=>{const gone=new Set((V.db.deleted?.songs||[]).map(String));return (V.db.songs||[]).filter(s=>s&&!gone.has(String(s.id))&&s.repertoire?.status!=='paused').map(s=>String(s.title||'곡'));};
const still=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// The same scores 녹음 › 악보 보며 녹음 opens (app/views-main.js): kept and uploaded.
const scoresOf=id=>(V.song(id)?.scores||[]).filter(s=>s&&!s.deleted&&s.r2Key);
V.songRoulette=()=>{
  const P=window.VzipSongPick;
  if(!P||!titles().length){V.toast('먼저 곡을 추가해 주세요.');return;}
  let timer=null,chosen=null;
  V.sheet({title:'🎲 오늘 부를 곡 뽑기',label:'오늘 부를 곡 뽑기',variant:'compact',onClose:()=>clearTimeout(timer),body:
    '<div class="vz-roulette" data-roulette><div class="vz-roulette-window" aria-hidden="true"><span data-roulette-title></span></div>'+
    '<p class="vz-roulette-result" data-roulette-result role="status" aria-live="polite"></p>'+
    '<div class="vz-roulette-actions"><button type="button" class="btn block" data-roulette-go disabled>이 곡 부르기</button>'+
    '<div class="vz-roulette-more" data-roulette-more hidden></div>'+
    '<button type="button" class="btn secondary block" data-roulette-again disabled>다시 돌리기</button></div></div>',
    onMount:(el,close)=>{
      const shown=el.querySelector('[data-roulette-title]'),result=el.querySelector('[data-roulette-result]'),go=el.querySelector('[data-roulette-go]'),again=el.querySelector('[data-roulette-again]'),box=el.querySelector('[data-roulette]'),more=el.querySelector('[data-roulette-more]');
      /** 휴대폰으로 녹음 (its own click handler sends it) and 악보 보기 / 악보 올리기, for the song that landed. */
      const extras=id=>{
        const has=!!(V.openScoreInk&&scoresOf(id).length);
        more.innerHTML=(V.recordHandoffButton?.(id)||'')+
          '<button type="button" class="vz-roulette-score" data-roulette-score="'+(has?'view':'upload')+'"><i class="ph ph-'+(has?'music-notes':'file-arrow-up')+'" aria-hidden="true"></i><span>'+(has?'악보 보기':'악보 올리기')+'</span></button>';
        more.hidden=false;
        more.querySelector('[data-roulette-score]').onclick=async()=>{
          if(!chosen)return;
          const list=scoresOf(id);
          if(!list.length||!V.openScoreInk){close();V.nav('#/song/'+encodeURIComponent(id)+'?tab=scores&add=score');return;}
          const pick=list.length===1?list[0].id:await V.pickSheet({title:'악보 선택',value:null,options:list.map(s=>({value:s.id,label:s.title||s.fileName||'악보'}))});
          if(pick){close();V.openScoreInk(id,pick);}
        };
      };
      const land=()=>{
        shown.textContent=chosen.title;box.classList.remove('spinning');box.classList.add('landed');
        result.textContent='오늘은 '+chosen.title+'!';go.disabled=false;again.disabled=false;extras(chosen.songId);go.focus();
      };
      const spin=()=>{
        clearTimeout(timer);chosen=P.random(V.db,{today:day(),media:mediaRows()});if(!chosen){close();return;}
        go.disabled=true;again.disabled=true;result.textContent='';box.classList.remove('landed');more.hidden=true;more.innerHTML='';
        const list=titles();
        if(still()||list.length<2){land();return;}
        box.classList.add('spinning');
        // Fast at first, slower each step (about 2 seconds in all), then the chosen one.
        let step=0;const steps=18;
        const tick=()=>{
          if(step>=steps){land();return;}
          let t=list[Math.floor(Math.random()*list.length)];if(list.length>1&&t===shown.textContent)t=list[(list.indexOf(t)+1)%list.length];
          shown.textContent=t;step++;timer=setTimeout(tick,40+step*step*0.7);
        };
        tick();
      };
      go.onclick=()=>{if(!chosen)return;const id=chosen.songId;close();V.nav('#/record?song='+encodeURIComponent(id));};
      again.onclick=spin;
      spin();
    }});
};
})();
