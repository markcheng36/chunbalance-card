/* 鈞衡舍互動賀卡：共用引擎
 * 每一版（元旦、生日、過年…）只要寫自己的場景、玩法、音樂、文案，其他都交給這支：
 *   開場「點一下打開」＋音樂、送卡人名字（?n=）、靜音鈕、完成後的祝福、
 *   「也做一張」→ 分享（LINE／複製／預覽）、吐司提示、頁尾品牌。
 * 分享規則（馬克 2026-12-24）：畫面上有填名字，製作和每個分享鈕都用那個名字（按下當下讀）；
 *   沒填才傳馬克的預設版 ?n=chunbalance。
 * 頁面要有：#stage（場景）、#panel 裡的 #p1（玩的提示）、.title、.bless 裡的 #sigName、#fromName。
 */
(function(global){
'use strict';
var $=function(id){return document.getElementById(id)};
var MY_NAME='結構X獵人 • 鈞衡舍 馬克';
var MY_CODE='chunbalance';

function cleanName(s){
  s=String(s||'').replace(/[\u0000-\u001F\u007F<>"'`\\]/g,'').replace(/\s+/g,' ').trim();
  return Array.from(s).slice(0,12).join('');
}
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}

/* ---------- 音樂：用 Web Audio 即時合成，不用音檔 ---------- */
function Music(spec){
  var ctx=null,master=null,muted=false,playing=false,timer=null,noiseBuf=null;
  var BEAT=spec.beat||0.45, BPB=spec.beatsPerBar||4, PICK=spec.pickup||0;
  var events=[],loopLen=0;
  spec.melody.forEach(function(n){events.push({b:loopLen,m:n[0],d:n[1]});loopLen+=n[1];});
  var loopStart=0,evIdx=0;
  function mtof(m){return 440*Math.pow(2,(m-69)/12)}
  function ensure(){
    if(ctx)return true;
    var AC=global.AudioContext||global.webkitAudioContext;if(!AC)return false;
    ctx=new AC();master=ctx.createGain();master.gain.value=muted?0:(spec.volume||0.9);master.connect(ctx.destination);return true;
  }
  function bell(t,f,dur,vol){
    var o=ctx.createOscillator(),o2=ctx.createOscillator(),g=ctx.createGain(),g2=ctx.createGain();
    o.type='sine';o.frequency.value=f;o2.type='sine';o2.frequency.value=f*(spec.voice==='soft'?3.0:2.01);
    g2.gain.value=spec.voice==='soft'?.08:.25;
    o.connect(g);o2.connect(g2);g2.connect(g);g.connect(master);
    var rel=spec.voice==='soft'?0.35:0.6;
    g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+(spec.voice==='soft'?0.04:0.01));
    g.gain.exponentialRampToValueAtTime(0.0001,t+Math.max(dur,0.5)+rel);
    o.start(t);o2.start(t);o.stop(t+dur+1.3);o2.stop(t+dur+1.3);
  }
  function pad(t,f,dur,vol){
    var o=ctx.createOscillator(),g=ctx.createGain();
    o.type='triangle';o.frequency.value=f;o.connect(g);g.connect(master);
    g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(vol||0.09,t+0.08);
    g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    o.start(t);o.stop(t+dur+0.1);
  }
  function shaker(t){
    if(!noiseBuf){noiseBuf=ctx.createBuffer(1,ctx.sampleRate*0.15,ctx.sampleRate);var d=noiseBuf.getChannelData(0);for(var i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,3);}
    var s=ctx.createBufferSource(),hp=ctx.createBiquadFilter(),g=ctx.createGain();
    s.buffer=noiseBuf;hp.type='highpass';hp.frequency.value=7000;g.gain.value=0.04;
    s.connect(hp);hp.connect(g);g.connect(master);s.start(t);
  }
  function scheduleBack(ls){
    (spec.bass||[]).forEach(function(m,bar){
      if(!m)return;var t=ls+(PICK+bar*BPB)*BEAT;
      pad(t,mtof(m),BPB*BEAT,0.10);pad(t,mtof(m+12),BPB*BEAT*0.9,0.06);
      if(spec.fifth)pad(t,mtof(m+19),BPB*BEAT*0.8,0.035);
    });
    if(spec.shaker)for(var k=1;k<loopLen;k++)shaker(ls+k*BEAT);
  }
  function scheduler(){
    while(true){
      var e=events[evIdx],t=loopStart+e.b*BEAT;
      if(t>ctx.currentTime+0.25)break;
      if(e.m)bell(t,mtof(e.m),e.d*BEAT,spec.melVol||0.22);
      evIdx++;
      if(evIdx>=events.length){evIdx=0;loopStart+=(loopLen+(spec.gap||0))*BEAT;scheduleBack(loopStart);}
    }
  }
  var api={
    start:function(){
      if(playing)return;
      try{
        if(!ensure())return;
        if(ctx.state==='suspended')ctx.resume();
        playing=true;loopStart=ctx.currentTime+0.1;evIdx=0;scheduleBack(loopStart);
        timer=setInterval(scheduler,60);scheduler();
      }catch(err){}
    },
    tryAuto:function(){try{if(ensure()&&ctx.state==='running')api.start();}catch(e){}},
    playing:function(){return playing},
    notes:function(list,gap,vol){ // 叮一串音，給完成那一下用
      if(!ctx||muted)return;var t=ctx.currentTime;
      list.forEach(function(m,i){bell(t+i*(gap||0.09),mtof(m),0.4,vol||0.18)});
    },
    thud:function(){ // 失手時低低的一聲
      if(!ctx||muted)return;var t=ctx.currentTime,o=ctx.createOscillator(),g=ctx.createGain();
      o.type='sine';o.frequency.setValueAtTime(220,t);o.frequency.exponentialRampToValueAtTime(90,t+0.25);
      g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.2,t+0.01);g.gain.exponentialRampToValueAtTime(0.0001,t+0.3);
      o.connect(g);g.connect(master);o.start(t);o.stop(t+0.35);
    },
    muted:function(){return muted},
    setMute:function(m){muted=m;if(master)master.gain.setTargetAtTime(m?0:(spec.volume||0.9),ctx.currentTime,0.05);}
  };
  return api;
}

/* ---------- 主流程 ---------- */
function start(cfg){
  var params=new URLSearchParams(location.search);
  var rawN=params.get('n');
  var mine=!rawN||String(rawN).toLowerCase()===MY_CODE;
  var from=mine?MY_NAME:(cleanName(rawN)||MY_NAME);
  if(!cleanName(rawN))mine=true;

  // 開場
  var cover=document.createElement('div');cover.className='cover';cover.id='cover';
  if(cfg.coverBg)cover.style.background=cfg.coverBg;
  cover.innerHTML='<div class="who">'+esc(from)+'</div><h2>'+cfg.coverTitle+'</h2>'+
    '<button class="open" id="openBtn">'+esc(cfg.openText||'點一下打開')+'</button><div class="note">有音樂，記得開聲音</div>';
  document.body.insertBefore(cover,document.body.firstChild);
  var toastEl=document.createElement('div');toastEl.className='toast';document.body.appendChild(toastEl);

  var fn=$('fromName');if(fn)fn.textContent=from;
  var sg=$('sigName');if(sg)sg.textContent=mine?MY_NAME+' 祝福您':from;

  // 面板：做一張、分享、品牌
  var panel=$('panel');
  var html='<div id="p2" class="hide">'+
    '<div class="row"><div class="hint">也做一張送給朋友</div><button class="btn icon mute" aria-label="音樂">🔊</button></div>'+
    '<div class="namebox"><input id="myName" maxlength="12" placeholder="輸入你的名字" autocomplete="off"><button class="btn main" id="makeBtn" style="flex:0 0 auto">製作</button></div>'+
    '<div class="small">朋友打開會看到你的名字。名字只放在連結裡，不會被存起來。</div>'+
    '<button class="btn line hide" id="fwdBtn" style="width:100%;margin-top:10px">不填名字，直接轉傳這張</button></div>'+
    '<div id="p3" class="hide"><div class="hint">做好了！傳給想祝福的人</div>'+
    '<div class="namebox"><input id="myName2" maxlength="12" placeholder="你的名字（可以直接改）" autocomplete="off"></div>'+
    '<div class="row" style="margin-top:10px"><button class="btn line" id="lineBtn">用 LINE 傳</button><button class="btn soft" id="copyBtn">複製連結</button></div>'+
    '<div class="linkbox" id="myLink"></div>'+
    '<div class="row" style="margin-top:8px"><button class="btn soft" id="previewBtn" style="flex:1">先看看朋友會看到什麼</button></div></div>'+
    '<div class="brand"><span>鈞衡舍 ChunBalance｜讓平衡，成為身體最自在的歸屬。</span><a href="https://chunbalance.com/" target="_blank" rel="noopener">認識鈞衡舍 ›</a></div>';
  panel.insertAdjacentHTML('beforeend',html);

  function toast(m,ms){toastEl.textContent=m;toastEl.classList.add('show');clearTimeout(toastEl._h);toastEl._h=setTimeout(function(){toastEl.classList.remove('show')},ms||1800);}

  // 音樂
  var music=Music(cfg.music);
  function syncMute(){Array.prototype.forEach.call(document.querySelectorAll('.mute'),function(b){b.textContent=music.muted()?'🔇':'🔊'});}
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.mute');if(b){music.setMute(!music.muted());syncMute();}});
  music.tryAuto(); // 多數手機和 LINE 會擋自動播放，被擋就等開場那一下
  function openCover(){music.start();cover.classList.add('out');setTimeout(function(){cover.classList.add('hide')},650);if(cfg.onOpen)cfg.onOpen();}
  $('openBtn').addEventListener('click',openCover);
  cover.addEventListener('click',function(e){if(e.target===cover)openCover();});

  // 分享
  var BASE=cfg.base;
  function currentUrl(){var n=cleanName($('myName').value);return BASE+'?n='+(n?encodeURIComponent(n):MY_CODE);}
  function showLink(){var n=cleanName($('myName').value);$('myLink').textContent=BASE+'?n='+(n||MY_CODE);}
  function syncName(src,dst){$(dst).value=$(src).value;showLink();if(mine)$('fwdBtn').classList.toggle('hide',!!cleanName($(src).value));}
  $('myName').addEventListener('input',function(){syncName('myName','myName2')});
  $('myName2').addEventListener('input',function(){syncName('myName2','myName')});
  $('makeBtn').addEventListener('click',function(){
    var n=cleanName($('myName').value);
    if(!n){toast('先輸入你的名字');$('myName').focus();return;}
    $('myName').value=n;$('myName2').value=n;showLink();$('myName').blur();
    $('p2').classList.add('hide');$('p3').classList.remove('hide');
  });
  $('fwdBtn').addEventListener('click',function(){
    if(cleanName($('myName').value)){$('makeBtn').click();return;}
    $('myName').value='';$('myName2').value='';showLink();
    $('p2').classList.add('hide');$('p3').classList.remove('hide');
  });
  $('myName').addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();$('makeBtn').click();}});
  function shareText(){return cfg.shareText(currentUrl());}
  $('lineBtn').addEventListener('click',function(){location.href='https://line.me/R/share?text='+encodeURIComponent(shareText());});
  $('copyBtn').addEventListener('click',function(){
    var txt=shareText();
    function fallback(){var ta=document.createElement('textarea');ta.value=txt;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();try{document.execCommand('copy');toast('已複製，可以貼給朋友');}catch(e){toast('請長按連結複製');}document.body.removeChild(ta);}
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).then(function(){toast('已複製，可以貼給朋友')},fallback);}else fallback();
  });
  $('previewBtn').addEventListener('click',function(){global.open(currentUrl(),'_blank','noopener');});

  // 完成
  var done=false;
  function finish(){
    if(done)return;done=true;
    Array.prototype.forEach.call(document.querySelectorAll('.title'),function(t){t.classList.add('hide')});
    Array.prototype.forEach.call(document.querySelectorAll('.bless'),function(t){t.classList.add('show')});
    $('p1').classList.add('hide');$('p2').classList.remove('hide');
    if(mine)$('fwdBtn').classList.remove('hide');
    syncMute();
  }
  var api={stage:$('stage'),from:from,mine:mine,music:music,toast:toast,finish:finish,isDone:function(){return done}};
  if(cfg.game)cfg.game(api);
  return api;
}

global.GreetCard={start:start,cleanName:cleanName,MY_NAME:MY_NAME};
})(window);
