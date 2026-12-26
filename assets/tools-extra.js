/* 変換ポケット 追加ツール10件（2026-12-26）共通実装。すべてブラウザ内処理。 */
(function(){
'use strict';
var root=document.getElementById('extraTool'); if(!root)return;
var slug=root.getAttribute('data-slug');
var esc=function(s){return String(s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5M12 3v12"/></svg>';
var DL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/></svg>';
function ga(pair){try{if(window.gtag)gtag('event','conversion',{conversion_pair:pair})}catch(e){}}
function download(blob,name){var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(function(){URL.revokeObjectURL(a.href)},4000)}
function base(name){return name.replace(/\.[^.]+$/,'')||'file'}
function ext(name){var m=/\.([^.]+)$/.exec(name);return m?m[1].toLowerCase():''}
function fmt(n){return n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'}
function dropHtml(title,accept,multiple){
 return '<div class="drop" id="xDrop">'+ICON+'<h2 id="xDropTitle">'+esc(title)+'</h2><p>Ctrl+Vで貼り付けもできます。ファイルはアップロードされません</p>'+
 '<button class="btn" type="button">ファイルを選択</button><input type="file" id="xFile" accept="'+accept+'" '+(multiple?'multiple ':'')+'hidden></div>';
}
function shell(inner,status){
 root.innerHTML='<div class="toolBox">'+inner+'<p class="status" id="xStatus">'+esc(status||'')+'</p><div class="bar" id="xBar" style="display:none"><i id="xBarFill"></i></div><div class="results" id="xResults"></div></div>';
}
function status(m){var s=document.getElementById('xStatus');if(s)s.textContent=m}
function progress(p){var b=document.getElementById('xBar');if(!b)return;b.style.display=p==null?'none':'block';if(p!=null)document.getElementById('xBarFill').style.width=Math.round(Math.min(1,Math.max(0,p))*100)+'%'}
function resultRow(blob,name){
 var row=document.createElement('div');row.className='resultRow';
 row.innerHTML='<span class="rName">'+esc(name)+'</span><span class="rSize">'+fmt(blob.size)+'</span>';
 var b=document.createElement('button');b.className='btn';b.type='button';b.innerHTML=DL+'ダウンロード';
 b.onclick=function(){download(blob,name)};row.appendChild(b);
 try{if(window.CPCloudSave&&CPCloudSave.makeCloudMenu&&(!CPCloudSave.cloudEnabled||CPCloudSave.cloudEnabled()))row.appendChild(CPCloudSave.makeCloudMenu(function(){return{blob:blob,name:name}}))}catch(e){}
 document.getElementById('xResults').appendChild(row);return row;
}
function wire(onFiles){
 var d=document.getElementById('xDrop'),inp=document.getElementById('xFile');if(!d)return;
 d.onclick=function(e){if(e.target.tagName!=='INPUT')inp.click()};
 inp.onchange=function(){onFiles([].slice.call(inp.files));inp.value=''};
 ['dragover','dragenter'].forEach(function(ev){d.addEventListener(ev,function(e){e.preventDefault();d.classList.add('over')})});
 ['dragleave','drop'].forEach(function(ev){d.addEventListener(ev,function(e){e.preventDefault();d.classList.remove('over')})});
 d.addEventListener('drop',function(e){onFiles([].slice.call(e.dataTransfer.files))});
 document.addEventListener('paste',function(e){var fs=[].slice.call((e.clipboardData&&e.clipboardData.files)||[]);if(fs.length){e.preventDefault();onFiles(fs)}});
}
function loadScript(src){return new Promise(function(res,rej){var s=document.createElement('script');s.src=src;s.onload=res;s.onerror=function(){rej(new Error('ライブラリの読み込みに失敗しました。通信環境を確認してください。'))};document.head.appendChild(s)})}
async function zipDownload(entries,zipName){
 if(!window.JSZip)await loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
 var zip=new JSZip();entries.forEach(function(e){zip.file(e.name,e.blob)});
 var blob=await zip.generateAsync({type:'blob'});resultRow(blob,zipName);return blob;
}
function canvasBlob(c,type,q){return new Promise(function(r){c.toBlob(r,type||'image/png',q)})}

/* 1. 動画から音声＋字幕抽出 */
function toolVideoAudioSubtitle(){
 shell(dropHtml('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v,.ts,.m2ts')+
 '<div class="ctl"><button class="btn" id="xGo" type="button" disabled>音声＋字幕を抽出する</button></div>',
 '動画を選んでください。音声はMP3、字幕トラックがあればSRTにしてZIPにまとめます。字幕がない動画はMP3のみ入ります。初回はエンジンの読み込みに少し時間がかかります。');
 var file=null;
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;document.getElementById('xGo').disabled=false;status('準備できました。「音声＋字幕を抽出する」を押してください。')}});
 document.getElementById('xGo').onclick=async function(){
  if(!file)return;var btn=this;btn.disabled=true;
  try{
   status('エンジンを読み込み中…');progress(0.05);
   var ffMod=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js');
   var util=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
   var ff=new ffMod.FFmpeg();
   ff.on('progress',function(e){progress(0.1+Math.min(1,Math.max(0,e.progress||0))*0.8)});
   var core='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';
   var workerBase='https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm';
   var workerSrc=(await (await fetch(workerBase+'/worker.js')).text()).split('from "./').join('from "'+workerBase+'/');
   var classWorkerURL=URL.createObjectURL(new Blob([workerSrc],{type:'text/javascript'}));
   await ff.load({classWorkerURL:classWorkerURL,coreURL:await util.toBlobURL(core+'/ffmpeg-core.js','text/javascript'),wasmURL:await util.toBlobURL(core+'/ffmpeg-core.wasm','application/wasm')});
   var inName='input.'+(ext(file.name)||'mp4');
   await ff.writeFile(inName,await util.fetchFile(file));
   status('音声を抽出中…');
   var code=await ff.exec(['-i',inName,'-vn','-codec:a','libmp3lame','-b:a','192k','audio.mp3']);
   if(code!==0)throw new Error('音声トラックを抽出できませんでした。音声のない動画の可能性があります。');
   var entries=[{name:base(file.name)+'.mp3',blob:new Blob([await ff.readFile('audio.mp3')],{type:'audio/mpeg'})}];
   status('字幕を確認中…');
   var scode=await ff.exec(['-i',inName,'-map','0:s:0','subtitle.srt']);
   var hasSub=false;
   if(scode===0){try{var sd=await ff.readFile('subtitle.srt');if(sd&&sd.length>10){entries.push({name:base(file.name)+'.srt',blob:new Blob([sd],{type:'text/plain;charset=utf-8'})});hasSub=true}}catch(e){}}
   progress(0.95);
   await zipDownload(entries,base(file.name)+'_audio'+(hasSub?'_subtitle':'')+'.zip');
   ga('video>audio_subtitle');progress(null);
   status(hasSub?'完了しました。MP3と字幕SRTをZIPに入れました。':'完了しました。字幕トラックが見つからなかったためMP3のみZIPに入れました。');
  }catch(e){progress(null);status('エラー: '+(e.message||e))}
  btn.disabled=false;
 };
}

/* 2. PDFページ画像一括ZIP */
function toolPdfPagesZip(){
 shell(dropHtml('PDFファイルをここにドロップ','.pdf,application/pdf')+
 '<div class="ctl"><div class="field"><label for="xFmt">画像形式</label><select id="xFmt"><option value="png" selected>PNG（劣化なし）</option><option value="jpg">JPG（軽い）</option></select></div>'+
 '<div class="field"><label for="xScale">解像度</label><select id="xScale"><option value="1.5">標準（約108dpi）</option><option value="2" selected>高画質（約144dpi）</option><option value="3">最高（約216dpi）</option></select></div>'+
 '<button class="btn" id="xGo" type="button" disabled>全ページを画像化してZIP</button></div>',
 'PDFを選んでください。全ページを連番画像（page-001.png など）にしてZIPにまとめます。');
 var file=null;
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;document.getElementById('xGo').disabled=false;status('準備できました。')}});
 document.getElementById('xGo').onclick=async function(){
  if(!file)return;var btn=this;btn.disabled=true;
  try{
   status('PDFを読み込み中…');progress(0.03);
   var pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.min.mjs');
   pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs';
   var doc=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;
   var fmt=document.getElementById('xFmt').value,scale=parseFloat(document.getElementById('xScale').value);
   var entries=[];
   for(var i=1;i<=doc.numPages;i++){
    var page=await doc.getPage(i),vp=page.getViewport({scale:scale});
    var c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);
    var ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
    await page.render({canvasContext:ctx,viewport:vp}).promise;
    var blob=await canvasBlob(c,fmt==='jpg'?'image/jpeg':'image/png',0.92);
    entries.push({name:'page-'+String(i).padStart(3,'0')+'.'+fmt,blob:blob});
    progress(0.05+0.9*i/doc.numPages);status(i+' / '+doc.numPages+' ページを画像化中…');
   }
   await zipDownload(entries,base(file.name)+'_pages.zip');
   ga('pdf>pages_zip');progress(null);status('完了しました。全'+doc.numPages+'ページをZIPに入れました。');
  }catch(e){progress(null);status('エラー: '+(e.message||e))}
  btn.disabled=false;
 };
}

/* 3. 画像カラースポイト一括 */
function toolColorPickerBatch(){
 shell(dropHtml('画像ファイルをここにドロップ','image/*')+
 '<div id="xStageWrap" style="display:none;text-align:center;margin-top:20px"><canvas id="xStage" style="max-width:100%;height:auto;border:1px solid var(--line);border-radius:12px;cursor:crosshair;background:#fff"></canvas></div>'+
 '<div class="ctl"><button class="btn ghost" id="xUndo" type="button" disabled>最後の色を削除</button><button class="btn ghost" id="xClear" type="button" disabled>全部消す</button><button class="btn ghost" id="xCopy" type="button" disabled>HEX一覧をコピー</button></div>'+
 '<div id="xColors" style="display:flex;flex-wrap:wrap;gap:10px;margin-top:14px"></div>',
 '画像を選んで、色を取りたい場所をクリックしてください。クリックするたびに色が一覧に追加されます。');
 var img=null,colors=[];
 function hex(r,g,b){return '#'+[r,g,b].map(function(v){return v.toString(16).padStart(2,'0')}).join('').toUpperCase()}
 function render(){
  var wrap=document.getElementById('xColors');wrap.innerHTML='';
  colors.forEach(function(c,i){
   var d=document.createElement('button');d.type='button';d.title='クリックでコピー';
   d.style.cssText='display:flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card,#fff);cursor:pointer;font:inherit';
   d.innerHTML='<span style="width:26px;height:26px;border-radius:6px;border:1px solid var(--line);background:'+c.hex+'"></span><span style="text-align:left"><b>'+c.hex+'</b><br><small>rgb('+c.r+', '+c.g+', '+c.b+')</small></span>';
   d.onclick=function(){navigator.clipboard&&navigator.clipboard.writeText(c.hex);status(c.hex+' をコピーしました。')};
   wrap.appendChild(d);
  });
  document.getElementById('xUndo').disabled=!colors.length;
  document.getElementById('xClear').disabled=!colors.length;
  document.getElementById('xCopy').disabled=!colors.length;
 }
 wire(function(fs){
  var f=fs[0];if(!f)return;
  var url=URL.createObjectURL(f),im=new Image();
  im.onload=function(){img=im;var c=document.getElementById('xStage');c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);document.getElementById('xStageWrap').style.display='block';document.getElementById('xDropTitle').textContent=f.name;status('画像の好きな場所をクリックして色を取ってください。')};
  im.onerror=function(){status('エラー: 画像を読み取れませんでした。')};
  im.src=url;
 });
 document.getElementById('xStage').addEventListener('click',function(e){
  if(!img)return;var c=this,rect=c.getBoundingClientRect();
  var x=Math.floor((e.clientX-rect.left)*c.width/rect.width),y=Math.floor((e.clientY-rect.top)*c.height/rect.height);
  var d=c.getContext('2d').getImageData(Math.max(0,Math.min(c.width-1,x)),Math.max(0,Math.min(c.height-1,y)),1,1).data;
  colors.push({r:d[0],g:d[1],b:d[2],hex:hex(d[0],d[1],d[2])});render();
  status(colors.length+'色目 '+hex(d[0],d[1],d[2])+' を追加しました。');
  if(colors.length===1)ga('image>color_picker');
 });
 document.getElementById('xUndo').onclick=function(){colors.pop();render()};
 document.getElementById('xClear').onclick=function(){colors=[];render()};
 document.getElementById('xCopy').onclick=function(){navigator.clipboard&&navigator.clipboard.writeText(colors.map(function(c){return c.hex}).join('\n'));status('HEX一覧をコピーしました。')};
}

/* 4. 音声テンポ検出（BPM） */
function toolAudioBpm(){
 shell(dropHtml('音声・動画ファイルをここにドロップ','audio/*,video/*,.mp3,.wav,.m4a,.ogg,.flac,.mp4,.mov,.webm')+
 '<div class="ctl"><button class="btn" id="xGo" type="button" disabled>BPMを検出する</button></div>'+
 '<p id="xBpm" style="font-size:34px;font-weight:800;margin:14px 0 0"></p>',
 '曲のファイルを選んでください。音の強さの周期からテンポ（BPM）を推定します。ドラムのはっきりした曲で精度が上がります。');
 var file=null;
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;document.getElementById('xGo').disabled=false;status('準備できました。')}});
 document.getElementById('xGo').onclick=async function(){
  if(!file)return;var btn=this;btn.disabled=true;
  try{
   status('音声を解析中…');progress(0.2);
   var AC=window.AudioContext||window.webkitAudioContext;
   var ctx=new AC();
   var buf=await ctx.decodeAudioData(await file.arrayBuffer());
   var sr=buf.sampleRate,ch=buf.getChannelData(0);
   var hop=512,frames=Math.floor(ch.length/hop),env=new Float32Array(frames);
   for(var i=0;i<frames;i++){var s=0;for(var j=0;j<hop;j++){var v=ch[i*hop+j];s+=v*v}env[i]=Math.sqrt(s/hop)}
   var onset=new Float32Array(frames);
   for(var i2=1;i2<frames;i2++)onset[i2]=Math.max(0,env[i2]-env[i2-1]);
   var fps=sr/hop,best=null;
   for(var bpm=50;bpm<=200;bpm+=0.5){
    var lag=Math.round(fps*60/bpm),score=0;
    for(var k=0;k+lag<frames;k++)score+=onset[k]*onset[k+lag];
    score/= (frames-lag);
    /* 極端な倍・半分を少し抑える */
    var weight=1-Math.abs(Math.log2(bpm/110))*0.12;
    score*=weight;
    if(!best||score>best.score)best={bpm:bpm,score:score};
   }
   progress(null);
   document.getElementById('xBpm').textContent='約 '+Math.round(best.bpm)+' BPM';
   status('推定テンポは約'+Math.round(best.bpm)+' BPMです（半分・2倍の値の可能性もあります）。長さ'+Math.round(buf.duration)+'秒の音声を解析しました。');
   ga('audio>bpm');ctx.close();
  }catch(e){progress(null);status('エラー: 音声を読み取れませんでした。MP3・WAV・M4Aなどブラウザで再生できる形式をお試しください。')}
  btn.disabled=false;
 };
}

/* 5. 動画サムネイル一括 */
function toolVideoThumbs(){
 shell(dropHtml('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.m4v')+
 '<div class="ctl"><div class="field"><label for="xCount">枚数</label><select id="xCount"><option value="4">4枚</option><option value="8" selected>8枚</option><option value="12">12枚</option><option value="20">20枚</option></select></div>'+
 '<div class="field"><label for="xWidth">横幅</label><select id="xWidth"><option value="640">640px</option><option value="1280" selected>1280px</option><option value="0">元の大きさ</option></select></div>'+
 '<button class="btn" id="xGo" type="button" disabled>サムネイルを一括作成</button></div>'+
 '<div id="xGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-top:16px"></div>',
 '動画を選んでください。全体に均等な時刻のサムネイルをまとめて作り、ZIPで保存できます。MP4・WebM・MOVなどブラウザで再生できる形式に対応します。');
 var file=null,entries=[];
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;document.getElementById('xGo').disabled=false;status('準備できました。')}});
 document.getElementById('xGo').onclick=async function(){
  if(!file)return;var btn=this;btn.disabled=true;entries=[];
  var grid=document.getElementById('xGrid');grid.innerHTML='';document.getElementById('xResults').innerHTML='';
  try{
   var url=URL.createObjectURL(file),v=document.createElement('video');
   v.muted=true;v.playsInline=true;v.src=url;
   await new Promise(function(res,rej){v.onloadedmetadata=res;v.onerror=function(){rej(new Error('動画を読み取れませんでした。MP4・WebM・MOVをお試しください。'))}});
   var count=parseInt(document.getElementById('xCount').value,10);
   var targetW=parseInt(document.getElementById('xWidth').value,10);
   var w=targetW&&v.videoWidth>targetW?targetW:v.videoWidth;
   var h=Math.round(v.videoHeight*w/v.videoWidth);
   for(var i=0;i<count;i++){
    var t=v.duration*(i+0.5)/count;
    await new Promise(function(res){v.onseeked=res;v.currentTime=Math.min(t,Math.max(0,v.duration-0.05))});
    var c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(v,0,0,w,h);
    var blob=await canvasBlob(c,'image/jpeg',0.9);
    var name='thumb-'+String(i+1).padStart(2,'0')+'_'+Math.round(t)+'s.jpg';
    entries.push({name:name,blob:blob});
    var fig=document.createElement('figure');fig.style.cssText='margin:0;text-align:center';
    fig.innerHTML='<img src="'+URL.createObjectURL(blob)+'" alt="" style="width:100%;border-radius:10px;border:1px solid var(--line)"><figcaption style="font-size:12px;color:var(--sub);font-weight:700">'+esc(name)+'</figcaption>';
    grid.appendChild(fig);progress((i+1)/count);status((i+1)+' / '+count+' 枚を作成中…');
   }
   URL.revokeObjectURL(url);
   await zipDownload(entries,base(file.name)+'_thumbnails.zip');
   ga('video>thumbnails');progress(null);status('完了しました。'+count+'枚をZIPに入れました。');
  }catch(e){progress(null);status('エラー: '+(e.message||e))}
  btn.disabled=false;
 };
}

/* 6. 画像メタデータ表示（EXIFビューア） */
function toolExifViewer(){
 shell(dropHtml('画像ファイルをここにドロップ','image/*,.jpg,.jpeg,.png,.webp,.tif,.tiff')+
 '<div id="xMeta" style="margin-top:18px"></div>',
 '写真を選ぶと、撮影日時・カメラ・撮影設定・位置情報の有無などを表示します。表示だけで、ファイルは変更されません。');
 function rowsHtml(rows){
  return '<table style="width:100%;border-collapse:collapse">'+rows.map(function(r){
   return '<tr><th style="text-align:left;padding:9px 12px;border:1px solid var(--line);background:var(--card,#f8fafc);width:38%">'+esc(r[0])+'</th><td style="padding:9px 12px;border:1px solid var(--line);word-break:break-all">'+esc(r[1])+'</td></tr>';
  }).join('')+'</table>';
 }
 function parseJpegExif(buf){
  var dv=new DataView(buf),out={};
  if(dv.getUint16(0)!==0xFFD8)return out;
  var off=2;
  while(off+4<buf.byteLength){
   var marker=dv.getUint16(off);if((marker&0xFF00)!==0xFF00)break;
   var len=dv.getUint16(off+2);
   if(marker===0xFFE1&&off+10<buf.byteLength&&dv.getUint32(off+4)===0x45786966){
    var t=off+10,le=dv.getUint16(t)===0x4949;
    var u16=function(o){return dv.getUint16(o,le)},u32=function(o){return dv.getUint32(o,le)};
    var typeSize={1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8};
    function val(o,type,count){
     var size=(typeSize[type]||1)*count;
     var p=size<=4?o:u32(o);
     if(type===2){var s='';for(var i=0;i<count-1;i++)s+=String.fromCharCode(dv.getUint8(t+p+i));return s.trim()}
     if(type===3)return u16(t+p);
     if(type===4)return u32(t+p);
     if(type===5){var n=u32(t+p),d=u32(t+p+4);return d?n/d:0}
     if(type===10){var n2=dv.getInt32(t+p,le),d2=dv.getInt32(t+p+4,le);return d2?n2/d2:0}
     return null;
    }
    function readIfd(ifdOff,tags){
     if(!ifdOff||t+ifdOff+2>buf.byteLength)return;
     var n=u16(t+ifdOff);
     for(var i=0;i<n;i++){
      var e=t+ifdOff+2+i*12,tag=u16(e),type=u16(e+2),count=u32(e+4);
      if(tags[tag])out[tags[tag]]=val(e+8,type,count);
      if(tag===0x8769)readIfd(u32(e+8),{0x9003:'撮影日時',0x829A:'シャッタースピード',0x829D:'F値',0x8827:'ISO感度',0x920A:'焦点距離',0xA002:'画像幅（EXIF）',0xA003:'画像高さ（EXIF）'});
      if(tag===0x8825){out['位置情報（GPS）']='あり';readIfd(u32(e+8),{0x0002:'GPS緯度（生値）',0x0004:'GPS経度（生値）'})}
     }
    }
    readIfd(u32(t+4),{0x010F:'カメラメーカー',0x0110:'カメラ機種',0x0131:'ソフトウェア',0x0132:'更新日時',0x0112:'向き（Orientation）',0x0100:'画像幅（EXIF）',0x0101:'画像高さ（EXIF）'});
    break;
   }
   off+=2+len;
  }
  return out;
 }
 wire(async function(fs){
  var f=fs[0];if(!f)return;
  document.getElementById('xDropTitle').textContent=f.name;
  var rows=[['ファイル名',f.name],['形式',f.type||ext(f.name).toUpperCase()],['ファイルサイズ',fmt(f.size)]];
  try{
   var bmp=await createImageBitmap(f);rows.push(['画像サイズ',bmp.width+' × '+bmp.height+' px']);bmp.close&&bmp.close();
  }catch(e){}
  try{
   var buf=await f.arrayBuffer(),info=parseJpegExif(buf);
   Object.keys(info).forEach(function(k){
    var v=info[k];if(v==null||v==='')return;
    if(k==='シャッタースピード'&&typeof v==='number')v=v<1?'1/'+Math.round(1/v)+' 秒':v+' 秒';
    if(k==='F値'&&typeof v==='number')v='F'+v.toFixed(1);
    if(k==='焦点距離'&&typeof v==='number')v=v+' mm';
    rows.push([k,String(v)]);
   });
   if(!info['位置情報（GPS）'])rows.push(['位置情報（GPS）','なし（または読み取れません）']);
   if(Object.keys(info).length===0)rows.push(['EXIF情報','見つかりませんでした（PNGや加工済み画像では通常ありません）']);
  }catch(e){rows.push(['EXIF情報','読み取りに失敗しました'])}
  document.getElementById('xMeta').innerHTML=rowsHtml(rows);
  status('表示しました。位置情報を消したい場合は「EXIF・位置情報削除」ツールをお使いください。');
  ga('image>exif_viewer');
 });
}

/* 7. テキスト読み上げ */
function toolTextToSpeech(){
 shell('<div class="ctl" style="align-items:flex-start"><div class="field" style="flex:1 1 100%"><label for="xText">読み上げるテキスト</label>'+
 '<textarea id="xText" rows="7" style="width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:15px;font-family:inherit;background:#fff" placeholder="ここに文章を入力、またはTXTファイルをドロップ">こんにちは。変換ポケットの読み上げツールです。</textarea></div></div>'+
 dropHtml('TXTファイルをここにドロップ（任意）','.txt,text/plain')+
 '<div class="ctl"><div class="field" style="flex:1 1 240px"><label for="xVoice">声</label><select id="xVoice" style="width:100%"></select></div>'+
 '<div class="field"><label for="xRate">速度 <span id="xRateVal">1.0</span>倍</label><input type="range" id="xRate" min="0.5" max="2" step="0.1" value="1" style="width:150px"></div>'+
 '<div class="field"><label for="xPitch">高さ <span id="xPitchVal">1.0</span></label><input type="range" id="xPitch" min="0.5" max="2" step="0.1" value="1" style="width:150px"></div></div>'+
 '<div class="ctl"><button class="btn" id="xPlay" type="button">読み上げる</button><button class="btn ghost" id="xPause" type="button">一時停止／再開</button><button class="btn ghost" id="xStop" type="button">停止</button></div>',
 'ブラウザの音声合成で読み上げます。声の種類は端末・ブラウザにより異なります。音声ファイルの保存には対応していません。');
 var voices=[];
 function fillVoices(){
  voices=speechSynthesis.getVoices();
  var sel=document.getElementById('xVoice');sel.innerHTML='';
  voices.forEach(function(v,i){
   var o=document.createElement('option');o.value=i;o.textContent=v.name+'（'+v.lang+'）';
   if(/^ja/i.test(v.lang)&&!sel.querySelector('[data-ja]')){o.selected=true;o.setAttribute('data-ja','1')}
   sel.appendChild(o);
  });
  if(!voices.length)sel.innerHTML='<option value="-1">既定の声</option>';
 }
 if('speechSynthesis' in window){fillVoices();speechSynthesis.onvoiceschanged=fillVoices}
 else status('このブラウザは音声合成に対応していません。');
 wire(async function(fs){var f=fs[0];if(f){document.getElementById('xText').value=await f.text();document.getElementById('xDropTitle').textContent=f.name;status('テキストを読み込みました。')}});
 document.getElementById('xRate').oninput=function(){document.getElementById('xRateVal').textContent=Number(this.value).toFixed(1)};
 document.getElementById('xPitch').oninput=function(){document.getElementById('xPitchVal').textContent=Number(this.value).toFixed(1)};
 document.getElementById('xPlay').onclick=function(){
  var text=document.getElementById('xText').value.trim();
  if(!text){status('読み上げるテキストを入力してください。');return}
  speechSynthesis.cancel();
  var u=new SpeechSynthesisUtterance(text);
  var vi=parseInt(document.getElementById('xVoice').value,10);
  if(voices[vi]){u.voice=voices[vi];u.lang=voices[vi].lang}else u.lang='ja-JP';
  u.rate=parseFloat(document.getElementById('xRate').value);
  u.pitch=parseFloat(document.getElementById('xPitch').value);
  u.onend=function(){status('読み上げが終わりました。')};
  u.onerror=function(){status('読み上げでエラーが発生しました。')};
  speechSynthesis.speak(u);status('読み上げ中…');ga('text>tts');
 };
 document.getElementById('xPause').onclick=function(){if(speechSynthesis.paused)speechSynthesis.resume();else speechSynthesis.pause()};
 document.getElementById('xStop').onclick=function(){speechSynthesis.cancel();status('停止しました。')};
}

/* 8. QRコード一括作成 */
function toolQrBatch(){
 shell('<div class="ctl" style="align-items:flex-start"><div class="field" style="flex:1 1 100%"><label for="xList">内容（1行に1件。CSVの場合は「名前,内容」でもOK）</label>'+
 '<textarea id="xList" rows="7" style="width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:15px;font-family:inherit;background:#fff" placeholder="https://example.com/&#10;トップページ,https://convert-pocket.github.io/&#10;Wi-Fiのパスワードなど"></textarea></div></div>'+
 dropHtml('CSV・TXTファイルをここにドロップ（任意）','.csv,.txt,text/csv,text/plain')+
 '<div class="ctl"><div class="field"><label for="xSize">画像サイズ</label><select id="xSize"><option value="256">256px</option><option value="512" selected>512px</option><option value="1024">1024px</option></select></div>'+
 '<button class="btn" id="xGo" type="button">QRコードを一括作成してZIP</button></div>'+
 '<div id="xGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-top:16px"></div>',
 '1行ごとにQRコードPNGを作り、ZIPにまとめます。最大100件まで。入力内容は送信されません。');
 wire(async function(fs){var f=fs[0];if(f){document.getElementById('xList').value=await f.text();document.getElementById('xDropTitle').textContent=f.name;status('ファイルを読み込みました。')}});
 function parseLines(text){
  return text.split(/\r?\n/).map(function(line){return line.trim()}).filter(Boolean).slice(0,100).map(function(line,i){
   var m=/^"?([^",]{1,60})"?\s*,\s*"?(.+?)"?$/.exec(line);
   if(m&&!/^https?:$/i.test(m[1]))return{name:m[1].trim(),data:m[2].trim()};
   return{name:'qr-'+String(i+1).padStart(3,'0'),data:line};
  });
 }
 function safeName(s){return s.replace(/[\\/:*?"<>|]/g,'_').slice(0,60)||'qr'}
 document.getElementById('xGo').onclick=async function(){
  var items=parseLines(document.getElementById('xList').value);
  if(!items.length){status('内容を1行以上入力してください。');return}
  var btn=this;btn.disabled=true;
  try{
   if(!window.qrcode)await loadScript('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js');
   var size=parseInt(document.getElementById('xSize').value,10);
   var grid=document.getElementById('xGrid');grid.innerHTML='';document.getElementById('xResults').innerHTML='';
   var entries=[],used={};
   for(var i=0;i<items.length;i++){
    var qr=qrcode(0,'M');qr.addData(items[i].data);qr.make();
    var n=qr.getModuleCount(),cell=Math.floor(size/(n+8)),dim=cell*(n+8);
    var c=document.createElement('canvas');c.width=dim;c.height=dim;
    var ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,dim,dim);ctx.fillStyle='#000';
    for(var r=0;r<n;r++)for(var col=0;col<n;col++)if(qr.isDark(r,col))ctx.fillRect((col+4)*cell,(r+4)*cell,cell,cell);
    var blob=await canvasBlob(c,'image/png');
    var name=safeName(items[i].name);if(used[name])name=name+'-'+(i+1);used[name]=1;
    entries.push({name:name+'.png',blob:blob});
    var fig=document.createElement('figure');fig.style.cssText='margin:0;text-align:center';
    fig.innerHTML='<img src="'+URL.createObjectURL(blob)+'" alt="" style="width:100%;border:1px solid var(--line);border-radius:10px;background:#fff"><figcaption style="font-size:12px;color:var(--sub);font-weight:700;word-break:break-all">'+esc(name+'.png')+'</figcaption>';
    grid.appendChild(fig);progress((i+1)/items.length);
   }
   await zipDownload(entries,'qr-codes.zip');
   ga('text>qr_batch');progress(null);status('完了しました。'+items.length+'件のQRコードをZIPに入れました。');
  }catch(e){progress(null);status('エラー: '+(e.message||'QRコードを作成できませんでした。内容が長すぎる行がないか確認してください。'))}
  btn.disabled=false;
 };
}

/* 9. 画像一括リネームZIP */
function toolImageRename(){
 shell(dropHtml('画像ファイルをここにドロップ（複数OK）','image/*',true)+
 '<div class="ctl"><div class="field" style="flex:1 1 260px"><label for="xPattern">名前のパターン（{n}=連番 {name}=元の名前 {ext}=拡張子）</label>'+
 '<input type="text" id="xPattern" value="photo_{n:03}" style="width:100%"></div>'+
 '<div class="field"><label for="xStart">開始番号</label><input type="number" id="xStart" value="1" min="0" step="1" style="width:90px"></div>'+
 '<button class="btn" id="xGo" type="button" disabled>リネームしてZIP</button></div>'+
 '<div id="xList" style="margin-top:14px;font-size:14px"></div>',
 '複数画像を連番などの名前へ一括変更してZIPにまとめます。画像の中身は変換せず、そのまま入れます。例: photo_{n:03} → photo_001.jpg');
 var files=[];
 function renamed(f,i){
  var start=parseInt(document.getElementById('xStart').value,10)||0;
  var pat=document.getElementById('xPattern').value||'photo_{n:03}';
  var name=pat.replace(/\{n(?::(\d+))?\}/g,function(_,w){return String(start+i).padStart(w?parseInt(w,10):1,'0')})
              .replace(/\{name\}/g,base(f.name)).replace(/\{ext\}/g,ext(f.name));
  name=name.replace(/[\\/:*?"<>|]/g,'_');
  if(!/\.[^.]+$/.test(name))name+='.'+(ext(f.name)||'png');
  return name;
 }
 function render(){
  document.getElementById('xList').innerHTML=files.length?
   '<table style="width:100%;border-collapse:collapse">'+files.map(function(f,i){
    return '<tr><td style="padding:7px 10px;border:1px solid var(--line);word-break:break-all">'+esc(f.name)+'</td><td style="padding:7px 10px;border:1px solid var(--line);width:44px;text-align:center">→</td><td style="padding:7px 10px;border:1px solid var(--line);word-break:break-all"><b>'+esc(renamed(f,i))+'</b></td></tr>';
   }).join('')+'</table>':'';
  document.getElementById('xGo').disabled=!files.length;
 }
 wire(function(fs){files=fs.filter(function(f){return f.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp|heic|heif|avif|svg|tiff?)$/i.test(f.name)});
  document.getElementById('xDropTitle').textContent=files.length?files.length+'件の画像を選択中':'画像ファイルをここにドロップ（複数OK）';
  status(files.length?files.length+'件を受け付けました。パターンを確認して実行してください。':'画像ファイルを選んでください。');render()});
 document.getElementById('xPattern').addEventListener('input',render);
 document.getElementById('xStart').addEventListener('input',render);
 document.getElementById('xGo').onclick=async function(){
  if(!files.length)return;var btn=this;btn.disabled=true;
  try{
   var used={},entries=files.map(function(f,i){
    var name=renamed(f,i);
    if(used[name]){var e=ext(name);name=base(name)+'-'+(i+1)+(e?'.'+e:'')}
    used[name]=1;return{name:name,blob:f};
   });
   await zipDownload(entries,'renamed-images.zip');
   ga('image>rename_zip');status('完了しました。'+files.length+'件をリネームしてZIPに入れました。');
  }catch(e){status('エラー: '+(e.message||e))}
  btn.disabled=false;
 };
}

/* 10. Markdownエディタ（代替案: ぼかし背景正方形化は既存のため） */
function toolMarkdownEditor(){
 shell('<div class="ctl" style="align-items:flex-start"><div class="field" style="flex:1 1 300px"><label for="xMd">Markdown</label>'+
 '<textarea id="xMd" rows="14" style="width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:14.5px;font-family:ui-monospace,monospace;background:#fff"># 見出し\n\n**太字**と*斜体*、[リンク](https://convert-pocket.github.io/)の例です。\n\n- 項目1\n- 項目2\n\n> 引用文\n\n`コード`も使えます。</textarea></div>'+
 '<div class="field" style="flex:1 1 300px"><label>プレビュー</label><div id="xPreview" style="min-height:320px;padding:14px 18px;border:1px solid var(--line);border-radius:11px;background:#fff;overflow:auto"></div></div></div>'+
 dropHtml('MDファイルをここにドロップ（任意）','.md,.markdown,.txt,text/markdown,text/plain')+
 '<div class="ctl"><button class="btn" id="xHtml" type="button">HTMLでダウンロード</button><button class="btn ghost" id="xCopy" type="button">HTMLをコピー</button></div>',
 '入力しながらプレビューできます。見出し・太字・斜体・リンク・画像・リスト・引用・コード・水平線に対応。入力内容は送信されません。');
 function inline(s){
  return esc(s)
   .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g,'<img alt="$1" src="$2" style="max-width:100%">')
   .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
   .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
   .replace(/\*([^*]+)\*/g,'<em>$1</em>')
   .replace(/`([^`]+)`/g,'<code>$1</code>');
 }
 function renderMd(md){
  var lines=md.split(/\r?\n/),html='',inList=false,inCode=false,code=[];
  function closeList(){if(inList){html+='</ul>';inList=false}}
  lines.forEach(function(line){
   if(/^```/.test(line)){
    if(inCode){html+='<pre style="background:#f1f5f9;padding:12px;border-radius:8px;overflow:auto"><code>'+esc(code.join('\n'))+'</code></pre>';code=[];inCode=false}
    else{closeList();inCode=true}
    return;
   }
   if(inCode){code.push(line);return}
   var h=/^(#{1,6})\s+(.*)$/.exec(line);
   if(h){closeList();html+='<h'+h[1].length+'>'+inline(h[2])+'</h'+h[1].length+'>';return}
   if(/^\s*[-*]\s+/.test(line)){if(!inList){html+='<ul>';inList=true}html+='<li>'+inline(line.replace(/^\s*[-*]\s+/,''))+'</li>';return}
   closeList();
   if(/^\s*>\s?/.test(line)){html+='<blockquote style="border-left:4px solid var(--line);margin:10px 0;padding:4px 14px;color:var(--sub)">'+inline(line.replace(/^\s*>\s?/,''))+'</blockquote>';return}
   if(/^\s*(-{3,}|\*{3,})\s*$/.test(line)){html+='<hr>';return}
   if(line.trim())html+='<p>'+inline(line)+'</p>';
  });
  closeList();
  if(inCode)html+='<pre style="background:#f1f5f9;padding:12px;border-radius:8px;overflow:auto"><code>'+esc(code.join('\n'))+'</code></pre>';
  return html;
 }
 function refresh(){document.getElementById('xPreview').innerHTML=renderMd(document.getElementById('xMd').value)}
 document.getElementById('xMd').addEventListener('input',refresh);refresh();
 wire(async function(fs){var f=fs[0];if(f){document.getElementById('xMd').value=await f.text();document.getElementById('xDropTitle').textContent=f.name;refresh();status('ファイルを読み込みました。')}});
 function fullHtml(){
  return '<!DOCTYPE html>\n<html lang="ja">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Markdown変換</title>\n<style>body{font-family:sans-serif;line-height:1.8;max-width:760px;margin:40px auto;padding:0 20px}img{max-width:100%}pre{background:#f1f5f9;padding:12px;border-radius:8px;overflow:auto}blockquote{border-left:4px solid #cbd5e1;margin:10px 0;padding:4px 14px;color:#475569}</style>\n</head>\n<body>\n'+renderMd(document.getElementById('xMd').value)+'\n</body>\n</html>\n';
 }
 document.getElementById('xHtml').onclick=function(){download(new Blob([fullHtml()],{type:'text/html;charset=utf-8'}),'markdown.html');ga('text>markdown_html');status('HTMLをダウンロードしました。')};
 document.getElementById('xCopy').onclick=function(){navigator.clipboard&&navigator.clipboard.writeText(fullHtml());status('HTMLをコピーしました。')};
}

/* ===== 追加10件（2026-12-26 第2弾） ===== */
function loadImageFile(f){return new Promise(function(res,rej){var url=URL.createObjectURL(f),im=new Image();im.onload=function(){res(im)};im.onerror=function(){rej(new Error('画像を読み取れませんでした: '+f.name))};im.src=url})}
function imageBatchTool(cfg){
 shell(dropHtml(cfg.dropTitle,'image/*',true)+cfg.controls+
 '<div class="ctl"><button class="btn" id="xGo" type="button" disabled>'+esc(cfg.button)+'</button></div>',cfg.statusText);
 var files=[];
 wire(function(fs){files=fs.filter(function(f){return f.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name)});
  document.getElementById('xDropTitle').textContent=files.length?files.length+'件の画像を選択中':cfg.dropTitle;
  document.getElementById('xGo').disabled=!files.length;
  status(files.length?files.length+'件を受け付けました。設定を確認して実行してください。':'画像ファイルを選んでください。')});
 document.getElementById('xGo').onclick=async function(){
  if(!files.length)return;var btn=this;btn.disabled=true;document.getElementById('xResults').innerHTML='';
  try{
   var entries=[],used={};
   for(var i=0;i<files.length;i++){
    var img=await loadImageFile(files[i]);
    var c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
    cfg.process(c,c.getContext('2d'),img);
    var out=cfg.output?cfg.output():{type:'image/png',ext:'png'};
    var blob=await canvasBlob(c,out.type,out.q);
    var name=base(files[i].name)+cfg.suffix+'.'+out.ext;
    if(used[name])name=base(files[i].name)+cfg.suffix+'-'+(i+1)+'.'+out.ext;
    used[name]=1;entries.push({name:name,blob:blob});
    progress((i+1)/files.length);status((i+1)+' / '+files.length+' 件を処理中…');
   }
   if(entries.length===1)resultRow(entries[0].blob,entries[0].name);
   else await zipDownload(entries,cfg.zipName);
   ga(cfg.gaPair);progress(null);status('完了しました。'+entries.length+'件を処理しました。');
  }catch(e){progress(null);status('エラー: '+(e.message||e))}
  btn.disabled=false;
 };
}
/* 11. 画像角丸一括 */
function toolImageRoundBatch(){
 imageBatchTool({
  dropTitle:'画像ファイルをここにドロップ（複数OK）',button:'角丸にして一括保存',suffix:'_round',zipName:'rounded-images.zip',gaPair:'image>round_batch',
  statusText:'複数画像の四隅をまとめて角丸にし、透過PNGで保存します。1枚ならPNG、複数ならZIPになります。',
  controls:'<div class="ctl"><div class="field"><label for="xRadius">角の丸み <span id="xRadiusVal">12</span>%</label><input type="range" id="xRadius" min="2" max="50" step="1" value="12" style="width:200px"></div></div>',
  process:function(c,ctx,img){
   var r=Math.min(c.width,c.height)*parseFloat(document.getElementById('xRadius').value)/100;
   ctx.beginPath();
   ctx.moveTo(r,0);ctx.lineTo(c.width-r,0);ctx.arcTo(c.width,0,c.width,r,r);
   ctx.lineTo(c.width,c.height-r);ctx.arcTo(c.width,c.height,c.width-r,c.height,r);
   ctx.lineTo(r,c.height);ctx.arcTo(0,c.height,0,c.height-r,r);
   ctx.lineTo(0,r);ctx.arcTo(0,0,r,0,r);ctx.closePath();ctx.clip();
   ctx.drawImage(img,0,0);
  }
 });
 document.getElementById('xRadius').oninput=function(){document.getElementById('xRadiusVal').textContent=this.value};
}
/* 12. 画像白黒一括 */
function toolImageGrayscaleBatch(){
 imageBatchTool({
  dropTitle:'画像ファイルをここにドロップ（複数OK）',button:'白黒にして一括保存',suffix:'_gray',zipName:'grayscale-images.zip',gaPair:'image>grayscale_batch',
  statusText:'複数画像をまとめて白黒（モノクロ）に変換します。1枚ならそのまま、複数ならZIPになります。',
  controls:'<div class="ctl"><div class="field"><label for="xFmt">出力形式</label><select id="xFmt"><option value="png" selected>PNG（劣化なし）</option><option value="jpg">JPG（軽い）</option></select></div></div>',
  output:function(){var v=document.getElementById('xFmt').value;return v==='jpg'?{type:'image/jpeg',ext:'jpg',q:0.92}:{type:'image/png',ext:'png'}},
  process:function(c,ctx,img){
   if(document.getElementById('xFmt').value==='jpg'){ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height)}
   ctx.filter='grayscale(1)';ctx.drawImage(img,0,0);ctx.filter='none';
  }
 });
}
/* 13. 画像透かし一括 */
function toolImageWatermarkBatch(){
 imageBatchTool({
  dropTitle:'画像ファイルをここにドロップ（複数OK）',button:'透かしを入れて一括保存',suffix:'_wm',zipName:'watermarked-images.zip',gaPair:'image>watermark_batch',
  statusText:'複数画像に同じ透かし文字をまとめて入れます。1枚ならPNG、複数ならZIPになります。',
  controls:'<div class="ctl"><div class="field" style="flex:1 1 220px"><label for="xText">透かし文字</label><input type="text" id="xText" value="© convert-pocket" style="width:100%"></div>'+
  '<div class="field"><label for="xPos">位置</label><select id="xPos"><option value="br" selected>右下</option><option value="bl">左下</option><option value="tr">右上</option><option value="tl">左上</option><option value="c">中央</option></select></div>'+
  '<div class="field"><label for="xOpacity">濃さ <span id="xOpacityVal">50</span>%</label><input type="range" id="xOpacity" min="10" max="100" step="5" value="50" style="width:140px"></div></div>',
  process:function(c,ctx,img){
   ctx.drawImage(img,0,0);
   var text=document.getElementById('xText').value||'©';
   var fs=Math.max(14,Math.round(Math.min(c.width,c.height)*0.045));
   ctx.font='700 '+fs+'px sans-serif';
   var pad=Math.round(fs*0.7),tw=ctx.measureText(text).width,pos=document.getElementById('xPos').value;
   var x=pos==='bl'||pos==='tl'?pad:pos==='c'?(c.width-tw)/2:c.width-tw-pad;
   var y=pos==='tl'||pos==='tr'?pad+fs:pos==='c'?(c.height+fs)/2:c.height-pad;
   ctx.globalAlpha=parseFloat(document.getElementById('xOpacity').value)/100;
   ctx.shadowColor='rgba(0,0,0,.55)';ctx.shadowBlur=Math.max(2,fs*0.12);ctx.shadowOffsetY=1;
   ctx.fillStyle='#fff';ctx.fillText(text,x,y);
   ctx.globalAlpha=1;ctx.shadowBlur=0;
  }
 });
 document.getElementById('xOpacity').oninput=function(){document.getElementById('xOpacityVal').textContent=this.value};
}
/* 14. 動画縦横比変換（ぼかし背景） */
function toolVideoAspectBlur(){
 shell(dropHtml('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.mkv,.avi,.m4v')+
 '<div class="ctl"><div class="field"><label for="xAspect">出力の縦横比</label><select id="xAspect">'+
 '<option value="720x1280" selected>9:16 縦型（720×1280・ショート/リール用）</option>'+
 '<option value="1080x1080">1:1 正方形（1080×1080）</option>'+
 '<option value="1080x1350">4:5 縦（1080×1350）</option>'+
 '<option value="1280x720">16:9 横型（1280×720）</option></select></div>'+
 '<button class="btn" id="xGo" type="button" disabled>ぼかし背景で変換する</button></div>',
 '動画を選んでください。余白は同じ映像をぼかして埋めるため、切り抜かずに縦横比を変えられます。初回はエンジンの読み込みに少し時間がかかります。');
 var file=null;
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;document.getElementById('xGo').disabled=false;status('準備できました。')}});
 document.getElementById('xGo').onclick=async function(){
  if(!file)return;var btn=this;btn.disabled=true;document.getElementById('xResults').innerHTML='';
  try{
   status('エンジンを読み込み中…');progress(0.05);
   var ffMod=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js');
   var util=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
   var ff=new ffMod.FFmpeg();
   ff.on('progress',function(e){progress(0.1+Math.min(1,Math.max(0,e.progress||0))*0.85)});
   var core='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';
   var workerBase='https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm';
   var workerSrc=(await (await fetch(workerBase+'/worker.js')).text()).split('from "./').join('from "'+workerBase+'/');
   var classWorkerURL=URL.createObjectURL(new Blob([workerSrc],{type:'text/javascript'}));
   await ff.load({classWorkerURL:classWorkerURL,coreURL:await util.toBlobURL(core+'/ffmpeg-core.js','text/javascript'),wasmURL:await util.toBlobURL(core+'/ffmpeg-core.wasm','application/wasm')});
   var wh=document.getElementById('xAspect').value.split('x'),W=wh[0],H=wh[1];
   var inName='input.'+(ext(file.name)||'mp4');
   await ff.writeFile(inName,await util.fetchFile(file));
   status('変換中…（動画の長さにより時間がかかります）');
   var filter='[0:v]split[a][b];[a]scale='+W+':'+H+':force_original_aspect_ratio=increase,crop='+W+':'+H+',gblur=sigma=40[bg];[b]scale='+W+':'+H+':force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]';
   var code=await ff.exec(['-i',inName,'-filter_complex',filter,'-map','[v]','-map','0:a?','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-movflags','+faststart','output.mp4']);
   if(code!==0)throw new Error('変換に失敗しました。別の動画形式をお試しください。');
   var data=await ff.readFile('output.mp4');
   resultRow(new Blob([data],{type:'video/mp4'}),base(file.name)+'_'+W+'x'+H+'.mp4');
   ga('video>aspect_blur');progress(null);status('完了しました。'+W+'×'+H+'のMP4を作成しました。');
  }catch(e){progress(null);status('エラー: '+(e.message||e))}
  btn.disabled=false;
 };
}
/* CSVパーサ（引用符対応） */
function parseCsv(text){
 var rows=[],row=[],cell='',q=false;
 text=text.replace(/^\uFEFF/,'');
 for(var i=0;i<text.length;i++){
  var ch=text[i];
  if(q){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++}else q=false}else cell+=ch}
  else if(ch==='"'&&cell==='')q=true;
  else if(ch===','){row.push(cell);cell=''}
  else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);cell='';if(row.length>1||row[0]!=='')rows.push(row);row=[]}
  else cell+=ch;
 }
 row.push(cell);if(row.length>1||row[0]!=='')rows.push(row);
 return rows;
}
function toCsv(rows){
 return rows.map(function(r){return r.map(function(c){c=String(c==null?'':c);return /[",\n\r]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(',')}).join('\r\n');
}
/* 15. CSV列抽出 */
function toolCsvColumn(){
 shell(dropHtml('CSVファイルをここにドロップ','.csv,.tsv,text/csv')+
 '<div id="xCols" style="margin-top:16px"></div>'+
 '<div class="ctl"><button class="btn" id="xGo" type="button" disabled>選んだ列だけ抽出して保存</button></div>'+
 '<div id="xPreview" style="overflow:auto;margin-top:14px;font-size:13px"></div>',
 'CSVを選ぶと列の一覧が出ます。残したい列にチェックを入れて保存してください。1行目を見出しとして扱います。');
 var file=null,rows=[];
 wire(async function(fs){
  file=fs[0]||null;if(!file)return;
  document.getElementById('xDropTitle').textContent=file.name;
  try{
   var text=await file.text();
   if(/\.tsv$/i.test(file.name))text=text.replace(/\t/g,',');
   rows=parseCsv(text);
   if(!rows.length)throw new Error('行が見つかりませんでした。');
   var head=rows[0];
   document.getElementById('xCols').innerHTML='<p style="font-weight:700;margin-bottom:8px">残す列（'+head.length+'列・'+rows.length+'行）</p>'+
    head.map(function(h,i){return '<label style="display:inline-flex;align-items:center;gap:6px;margin:0 14px 8px 0"><input type="checkbox" class="xCol" value="'+i+'" checked> '+esc(h||('列'+(i+1)))+'</label>'}).join('');
   document.getElementById('xGo').disabled=false;
   status('列を選んで「選んだ列だけ抽出して保存」を押してください。');
  }catch(e){status('エラー: '+(e.message||e))}
 });
 document.getElementById('xGo').onclick=function(){
  var cols=[].slice.call(document.querySelectorAll('.xCol:checked')).map(function(el){return parseInt(el.value,10)});
  if(!cols.length){status('列を1つ以上選んでください。');return}
  var out=rows.map(function(r){return cols.map(function(i){return r[i]==null?'':r[i]})});
  document.getElementById('xResults').innerHTML='';
  resultRow(new Blob(['\uFEFF'+toCsv(out)],{type:'text/csv;charset=utf-8'}),base(file.name)+'_columns.csv');
  document.getElementById('xPreview').innerHTML='<table style="border-collapse:collapse">'+out.slice(0,6).map(function(r){
   return '<tr>'+r.map(function(c){return '<td style="border:1px solid var(--line);padding:5px 9px">'+esc(c)+'</td>'}).join('')+'</tr>'}).join('')+'</table>'+
   (out.length>6?'<p style="color:var(--sub)">ほか'+(out.length-6)+'行（プレビューは先頭6行）</p>':'');
  ga('csv>column_extract');status('完了しました。'+cols.length+'列・'+out.length+'行を抽出しました（Excelで開けるようBOM付きUTF-8）。');
 };
}
/* 16. 字幕SRT/VTT→テキスト */
function toolSubtitleToText(){
 shell(dropHtml('字幕ファイルをここにドロップ（SRT・VTT）','.srt,.vtt,text/plain')+
 '<div class="ctl"><label style="display:inline-flex;align-items:center;gap:6px"><input type="checkbox" id="xTime"> タイムスタンプも残す</label>'+
 '<button class="btn" id="xGo" type="button" disabled>テキストに変換</button></div>'+
 '<div class="field" style="margin-top:14px"><label for="xOut">変換結果</label><textarea id="xOut" rows="10" readonly style="width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:14.5px;font-family:inherit;background:#fff"></textarea></div>',
 'SRT・VTT字幕ファイルから、時刻や番号を取り除いて本文だけのテキストにします。');
 var file=null;
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;document.getElementById('xGo').disabled=false;status('準備できました。')}});
 document.getElementById('xGo').onclick=async function(){
  if(!file)return;
  try{
   var text=(await file.text()).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
   var keepTime=document.getElementById('xTime').checked,lines=[],curTime='';
   text.split('\n').forEach(function(line){
    var t=line.trim();
    if(!t||t==='WEBVTT'||/^NOTE\b/.test(t)||/^\d+$/.test(t))return;
    var m=/(\d{1,2}:\d{2}:\d{2})[.,]\d{3}\s*-->/.exec(t);
    if(m){curTime=m[1];return}
    if(/-->/.test(t))return;
    var clean=t.replace(/<[^>]+>/g,'').replace(/\{[^}]+\}/g,'').trim();
    if(clean)lines.push(keepTime&&curTime?'['+curTime+'] '+clean:clean);
   });
   if(!lines.length)throw new Error('字幕の本文が見つかりませんでした。SRT・VTT形式か確認してください。');
   var out=lines.join('\n')+'\n';
   document.getElementById('xOut').value=out;
   document.getElementById('xResults').innerHTML='';
   resultRow(new Blob([out],{type:'text/plain;charset=utf-8'}),base(file.name)+'.txt');
   ga('subtitle>text');status('完了しました。'+lines.length+'行のテキストに変換しました。');
  }catch(e){status('エラー: '+(e.message||e))}
 };
}
/* WAVエンコード（16bit PCM） */
function encodeWav(channels,sampleRate){
 var nCh=channels.length,len=channels[0].length,bytes=44+len*nCh*2;
 var buf=new ArrayBuffer(bytes),dv=new DataView(buf);
 function wstr(o,s){for(var i=0;i<s.length;i++)dv.setUint8(o+i,s.charCodeAt(i))}
 wstr(0,'RIFF');dv.setUint32(4,bytes-8,true);wstr(8,'WAVEfmt ');
 dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,nCh,true);
 dv.setUint32(24,sampleRate,true);dv.setUint32(28,sampleRate*nCh*2,true);
 dv.setUint16(32,nCh*2,true);dv.setUint16(34,16,true);wstr(36,'data');dv.setUint32(40,len*nCh*2,true);
 var o=44;
 for(var i=0;i<len;i++)for(var c=0;c<nCh;c++){
  var v=Math.max(-1,Math.min(1,channels[c][i]));
  dv.setInt16(o,v<0?v*0x8000:v*0x7FFF,true);o+=2;
 }
 return new Blob([buf],{type:'audio/wav'});
}
async function decodeAudioFile(file){
 var AC=window.AudioContext||window.webkitAudioContext;
 var ctx=new AC();
 try{return await ctx.decodeAudioData(await file.arrayBuffer())}
 finally{ctx.close()}
}
/* 17. 音声無音分割 */
function toolAudioSilenceSplit(){
 shell(dropHtml('音声ファイルをここにドロップ','audio/*,.mp3,.wav,.m4a,.ogg,.flac')+
 '<div class="ctl"><div class="field"><label for="xTh">無音とみなす音量</label><select id="xTh"><option value="-30">-30dB（小さめの音も残す）</option><option value="-40" selected>-40dB（標準）</option><option value="-50">-50dB（静かな録音向け）</option></select></div>'+
 '<div class="field"><label for="xGap">分割する無音の長さ</label><select id="xGap"><option value="0.5">0.5秒以上</option><option value="1" selected>1秒以上</option><option value="2">2秒以上</option></select></div>'+
 '<button class="btn" id="xGo" type="button" disabled>無音で分割してZIP</button></div>',
 '録音や講義の音声を、無音区間を境に分割してWAVのZIPにします。MP3・WAV・M4Aなどブラウザで再生できる形式に対応します。');
 var file=null;
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;document.getElementById('xGo').disabled=false;status('準備できました。')}});
 document.getElementById('xGo').onclick=async function(){
  if(!file)return;var btn=this;btn.disabled=true;document.getElementById('xResults').innerHTML='';
  try{
   status('音声を解析中…');progress(0.1);
   var buf=await decodeAudioFile(file),sr=buf.sampleRate;
   var th=Math.pow(10,parseFloat(document.getElementById('xTh').value)/20);
   var gapSec=parseFloat(document.getElementById('xGap').value);
   var win=Math.floor(sr*0.01),frames=Math.floor(buf.length/win),loud=[];
   var chans=[];for(var c=0;c<buf.numberOfChannels;c++)chans.push(buf.getChannelData(c));
   for(var i=0;i<frames;i++){
    var peak=0;
    for(var j=0;j<win;j+=4)for(var c2=0;c2<chans.length;c2++){var v=Math.abs(chans[c2][i*win+j]);if(v>peak)peak=v}
    loud.push(peak>th);
   }
   var gapFrames=Math.round(gapSec/0.01),segs=[],start=-1,silentRun=0;
   for(var i2=0;i2<frames;i2++){
    if(loud[i2]){if(start<0)start=i2;silentRun=0}
    else if(start>=0){silentRun++;if(silentRun>=gapFrames){segs.push([start,i2-gapFrames+1]);start=-1;silentRun=0}}
   }
   if(start>=0)segs.push([start,frames]);
   segs=segs.filter(function(s){return (s[1]-s[0])*0.01>=0.3}).slice(0,100);
   if(!segs.length)throw new Error('音のある区間が見つかりませんでした。無音とみなす音量を下げてみてください。');
   var entries=segs.map(function(s,idx){
    var a=s[0]*win,b=Math.min(buf.length,s[1]*win);
    var parts=chans.map(function(ch){return ch.slice(a,b)});
    return{name:'part-'+String(idx+1).padStart(3,'0')+'.wav',blob:encodeWav(parts,sr)};
   });
   progress(0.8);
   if(entries.length===1)resultRow(entries[0].blob,entries[0].name);
   else await zipDownload(entries,base(file.name)+'_split.zip');
   ga('audio>silence_split');progress(null);
   status('完了しました。'+segs.length+'区間に分割しました（各区間は無音の前後を少し含みます）。');
  }catch(e){progress(null);status('エラー: '+(e.message||'音声を読み取れませんでした。'))}
  btn.disabled=false;
 };
}
function infoTable(rows){
 return '<table style="width:100%;border-collapse:collapse;margin-top:16px">'+rows.map(function(r){
  return '<tr><th style="text-align:left;padding:9px 12px;border:1px solid var(--line);background:var(--card,#f8fafc);width:38%">'+esc(r[0])+'</th><td style="padding:9px 12px;border:1px solid var(--line);word-break:break-all">'+esc(r[1])+'</td></tr>';
 }).join('')+'</table>';
}
function fmtDuration(sec){
 var m=Math.floor(sec/60),s=sec-m*60;
 return m>0?m+'分'+s.toFixed(1)+'秒':s.toFixed(2)+'秒';
}
/* 18. 音声情報表示 */
function toolAudioInfo(){
 shell(dropHtml('音声ファイルをここにドロップ','audio/*,video/*,.mp3,.wav,.m4a,.ogg,.flac,.mp4,.mov,.webm')+
 '<div id="xMeta"></div>',
 '音声ファイルの長さ・サンプリングレート・チャンネル数・音量（ピーク/RMS）などを表示します。表示だけで変更されません。');
 wire(async function(fs){
  var f=fs[0];if(!f)return;
  document.getElementById('xDropTitle').textContent=f.name;status('解析中…');
  try{
   var buf=await decodeAudioFile(f),peak=0,sum=0,count=0;
   var srLabel=buf.sampleRate.toLocaleString()+' Hz（デコード後）';
   try{var hb=new DataView(await f.slice(0,64).arrayBuffer());
    if(hb.getUint32(0)===0x52494646&&hb.getUint32(8)===0x57415645)srLabel=hb.getUint32(24,true).toLocaleString()+' Hz';
   }catch(e){}
   for(var c=0;c<buf.numberOfChannels;c++){
    var ch=buf.getChannelData(c);
    for(var i=0;i<ch.length;i+=2){var v=Math.abs(ch[i]);if(v>peak)peak=v;sum+=ch[i]*ch[i];count++}
   }
   var rms=Math.sqrt(sum/Math.max(1,count));
   function db(v){return v>0?(20*Math.log10(v)).toFixed(1)+' dB':'-∞ dB（無音）'}
   document.getElementById('xMeta').innerHTML=infoTable([
    ['ファイル名',f.name],['形式',f.type||ext(f.name).toUpperCase()],['ファイルサイズ',fmt(f.size)],
    ['長さ',fmtDuration(buf.duration)],['サンプリングレート',srLabel],
    ['チャンネル',buf.numberOfChannels+(buf.numberOfChannels===1?'（モノラル）':buf.numberOfChannels===2?'（ステレオ）':'')],
    ['推定ビットレート',buf.duration>0?Math.round(f.size*8/buf.duration/1000)+' kbps':'—'],
    ['ピーク音量',db(peak)],['平均音量（RMS）',db(rms)]
   ]);
   status('表示しました。');ga('audio>info');
  }catch(e){status('エラー: 音声を読み取れませんでした。MP3・WAV・M4Aなどブラウザで再生できる形式をお試しください。')}
 });
}
/* 19. 動画情報表示 */
function toolVideoInfo(){
 shell(dropHtml('動画ファイルをここにドロップ','video/*,.mp4,.mov,.webm,.m4v')+
 '<div id="xMeta"></div>',
 '動画の解像度・長さ・縦横比・推定ビットレートなどを表示します。MP4・WebM・MOVなどブラウザで再生できる形式に対応します。');
 wire(function(fs){
  var f=fs[0];if(!f)return;
  document.getElementById('xDropTitle').textContent=f.name;status('解析中…');
  var url=URL.createObjectURL(f),v=document.createElement('video');
  v.muted=true;v.playsInline=true;v.preload='metadata';v.src=url;
  v.onloadedmetadata=function(){
   function gcd(a,b){return b?gcd(b,a%b):a}
   var g=gcd(v.videoWidth,v.videoHeight)||1;
   document.getElementById('xMeta').innerHTML=infoTable([
    ['ファイル名',f.name],['形式',f.type||ext(f.name).toUpperCase()],['ファイルサイズ',fmt(f.size)],
    ['解像度',v.videoWidth+' × '+v.videoHeight+' px'],
    ['縦横比',(v.videoWidth/g)+' : '+(v.videoHeight/g)+'（約'+(v.videoWidth/v.videoHeight).toFixed(2)+'）'],
    ['向き',v.videoHeight>v.videoWidth?'縦型':v.videoWidth>v.videoHeight?'横型':'正方形'],
    ['長さ',isFinite(v.duration)?fmtDuration(v.duration):'不明'],
    ['推定ビットレート',isFinite(v.duration)&&v.duration>0?Math.round(f.size*8/v.duration/1000)+' kbps':'—']
   ]);
   status('表示しました。');ga('video>info');URL.revokeObjectURL(url);
  };
  v.onerror=function(){status('エラー: 動画を読み取れませんでした。MP4・WebM・MOVをお試しください。');URL.revokeObjectURL(url)};
 });
}
/* 20. ファイルハッシュ計算 */
function toolFileHash(){
 shell(dropHtml('ファイルをここにドロップ','*/*')+
 '<div class="ctl"><div class="field"><label for="xAlgo">アルゴリズム</label><select id="xAlgo"><option value="SHA-256" selected>SHA-256</option><option value="SHA-1">SHA-1</option><option value="SHA-384">SHA-384</option><option value="SHA-512">SHA-512</option></select></div>'+
 '<button class="btn ghost" id="xCopy" type="button" disabled>ハッシュをコピー</button></div>'+
 '<div class="field" style="margin-top:12px"><label for="xHash">ハッシュ値</label><textarea id="xHash" rows="3" readonly style="width:100%;padding:12px 14px;border:1.5px solid var(--line);border-radius:11px;font-size:13.5px;font-family:ui-monospace,monospace;background:#fff;word-break:break-all"></textarea></div>'+
 '<div class="field" style="margin-top:12px"><label for="xExpect">照合したいハッシュ値（任意）</label><input type="text" id="xExpect" placeholder="配布元が公開しているハッシュ値を貼り付け" style="width:100%"></div>'+
 '<p id="xMatch" style="font-weight:800;margin-top:10px"></p>',
 'ファイルのハッシュ値を計算します。ダウンロードしたファイルが改ざん・破損していないかの確認に使えます。ファイルは送信されません。');
 var file=null,hash='';
 async function calc(){
  if(!file)return;
  status('計算中…');
  try{
   var algo=document.getElementById('xAlgo').value;
   var digest=await crypto.subtle.digest(algo,await file.arrayBuffer());
   hash=[].slice.call(new Uint8Array(digest)).map(function(b){return b.toString(16).padStart(2,'0')}).join('');
   document.getElementById('xHash').value=hash;
   document.getElementById('xCopy').disabled=false;
   check();ga('file>hash');
   status(algo+' を計算しました（'+file.name+' / '+fmt(file.size)+'）。');
  }catch(e){status('エラー: 計算に失敗しました。')}
 }
 function check(){
  var exp=document.getElementById('xExpect').value.trim().toLowerCase(),el=document.getElementById('xMatch');
  if(!exp||!hash){el.textContent='';return}
  if(exp===hash){el.textContent='一致しました。ファイルは配布元のものと同一です。';el.style.color='#16a34a'}
  else{el.textContent='一致しません。アルゴリズムが合っているか、ファイルが壊れていないか確認してください。';el.style.color='#dc2626'}
 }
 wire(function(fs){file=fs[0]||null;if(file){document.getElementById('xDropTitle').textContent=file.name;calc()}});
 document.getElementById('xAlgo').onchange=calc;
 document.getElementById('xExpect').addEventListener('input',check);
 document.getElementById('xCopy').onclick=function(){navigator.clipboard&&navigator.clipboard.writeText(hash);status('ハッシュ値をコピーしました。')};
}


var TOOLS={
 'video-audio-subtitle':toolVideoAudioSubtitle,
 'pdf-pages-zip':toolPdfPagesZip,
 'image-color-picker':toolColorPickerBatch,
 'audio-bpm':toolAudioBpm,
 'video-thumbnails':toolVideoThumbs,
 'image-exif-viewer':toolExifViewer,
 'text-to-speech':toolTextToSpeech,
 'qr-batch':toolQrBatch,
 'image-rename-zip':toolImageRename,
 'markdown-editor':toolMarkdownEditor,
 'image-round-batch':toolImageRoundBatch,
 'image-grayscale-batch':toolImageGrayscaleBatch,
 'image-watermark-batch':toolImageWatermarkBatch,
 'video-aspect-blur':toolVideoAspectBlur,
 'csv-column':toolCsvColumn,
 'subtitle-to-text':toolSubtitleToText,
 'audio-silence-split':toolAudioSilenceSplit,
 'audio-info':toolAudioInfo,
 'video-info':toolVideoInfo,
 'file-hash':toolFileHash
};
if(TOOLS[slug])TOOLS[slug]();
})();
