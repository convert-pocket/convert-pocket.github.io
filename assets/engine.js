const escHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* 変換ポケット共通変換エンジン
   個別ページ（mp4-to-mp3/ 等）から ../assets/engine.js として読み込む。トップページは従来どおり
   インライン実装を使う（既存機能を壊さないため。エンジン本体は同一ロジック）。
   変換はすべてブラウザ内で実行され、ファイルが送信されることはない。 */
const extOf=name=>(name.split('.').pop()||'').toLowerCase();
const baseOf=name=>name.replace(/\.[^.]+$/,'');
let statusMsg=()=>{};
let progressCb=()=>{};
let mergeGroup=[];
function notifyProgress(job){progressCb(job.progress||0)}

/* ===== 変換エンジン ===== */
let ffmpeg=null,ffProgress=null;
/* エンジン本体（ffmpeg core/wasm/worker）は初回だけCDNから読み込み、
   以降はCache Storage（cp-engine-v1）から読む。URLはバージョン固定なので
   古いエンジンが残る心配はない。SW側でもCDN取得をキャッシュする。 */
async function cpEngineBlobURL(url,type){
  try{
    const cache=await caches.open('cp-engine-v1');
    let res=await cache.match(url);
    if(!res){
      res=await fetch(url);
      if(!res.ok)throw new Error('engine fetch '+res.status);
      cache.put(url,res.clone()).catch(()=>{});
    }
    return URL.createObjectURL(new Blob([await res.arrayBuffer()],{type}));
  }catch(e){
    const r=await fetch(url);
    return URL.createObjectURL(new Blob([await r.arrayBuffer()],{type}));
  }
}
async function cpEngineText(url){
  try{
    const cache=await caches.open('cp-engine-v1');
    let res=await cache.match(url);
    if(!res){
      res=await fetch(url);
      if(!res.ok)throw new Error('engine fetch '+res.status);
      cache.put(url,res.clone()).catch(()=>{});
    }
    return await res.text();
  }catch(e){ return await (await fetch(url)).text(); }
}
async function getFFmpeg(onProgress){
  ffProgress=onProgress;
  if(ffmpeg)return ffmpeg;
  statusMsg('変換エンジンを読み込んでいます（初回のみ）…');
  const {FFmpeg}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js');
  const {toBlobURL}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
  ffmpeg=new FFmpeg();
  ffmpeg.on('progress',({progress})=>ffProgress&&ffProgress(Math.min(1,Math.max(0,progress))));
  const base='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';
  // CDN上のWorkerはクロスオリジンで直接起動できないため、
  // 相対importを絶対URLに書き換えてBlob化してから渡す
  const workerBase='https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm';
  const workerSrc=(await cpEngineText(workerBase+'/worker.js'))
    .replaceAll('from "./',`from "${workerBase}/`);
  const classWorkerURL=URL.createObjectURL(new Blob([workerSrc],{type:'text/javascript'}));
  await ffmpeg.load({
    classWorkerURL,
    coreURL:await cpEngineBlobURL(`${base}/ffmpeg-core.js`,'text/javascript'),
    wasmURL:await cpEngineBlobURL(`${base}/ffmpeg-core.wasm`,'application/wasm'),
  });
  return ffmpeg;
}
async function convertMedia(job){
  const ff=await getFFmpeg(p=>{job.progress=p;notifyProgress(job)});
  const {fetchFile}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
  const isVidIn=['mp4','mov','webm','mkv','avi','m4v','wmv','flv','mpeg','mpg','3gp','mts','m2ts','ts','vob','asf','f4v','ogv','rm','rmvb','3g2','3gpp','m1v','mpv','mod','divx','qt','mxf'].includes(job.ext);
  const outExt={volume:'mp3',speed:'mp3',mute:'mp4',v720:'mp4',v1080:'mp4',v480:'mp4',thumb:'png',vtrim:'mp4',atrim:'mp3',vrotate:'mp4',vspeed:'mp4',normalize:'mp3',fade:'mp3',gifcompress:'gif',vcrop:'mp4',pitch:'mp3',areverse:'mp3',vloop:'mp4',gifspeed:'gif',voladj:isVidIn?'mp4':'mp3',speedpitch:'mp3',channel:'mp3',vmeta:(['mp4','mov','webm','mkv','m4v'].includes(job.ext)?job.ext:'mp4'),aloop:'mp3'}[job.target]||job.target;
  const inName='in.'+job.ext,outName='out.'+outExt;
  await ff.writeFile(inName,await fetchFile(job.file));
  const isTrim=['vtrim','atrim'].includes(job.target);
  let trimDur=0;
  if(isTrim){
    const st=Math.max(0,Number(job.start)||0),en=Number(job.end);
    if(!(en>st))throw new Error('終了秒は開始秒より大きくしてください');
    trimDur=en-st;job._trimStart=st;
  }
  const loopN=[2,3].includes(Number(job.loopCount))?Number(job.loopCount):2;
  const args=job.target==='vloop'?['-stream_loop',String(loopN-1),'-i',inName]:isTrim?['-ss',String(job._trimStart),'-i',inName,'-t',String(trimDur)]:['-i',inName];
  const br=['128','192','320'].includes(String(job.bitrate))?String(job.bitrate):'192';
  const crf=['18','23','28','35'].includes(String(job.crf))?String(job.crf):(['v720','v1080','v480'].includes(job.target)?'28':'23');
  const maxH=[480,720,1080].includes(Number(job.maxHeight))?Number(job.maxHeight):0;
  const scaleVf=maxH?('scale=-2:min('+maxH+String.fromCharCode(92)+',ih),'):'';
  if(job.target==='vtrim')args.push('-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac','-movflags','+faststart');
  if(job.target==='atrim')args.push('-vn','-b:a',br+'k');
  if(job.target==='gif'){const gf=[8,12,15,24].includes(Number(job.advGifFps))?Number(job.advGifFps):12;const gw=[320,480,640,800].includes(Number(job.advGifWidth))?Number(job.advGifWidth):640;args.push('-vf','fps='+gf+',scale='+gw+':-1:flags=lanczos')}
  if(job.target==='mp3')args.push('-vn','-b:a',br+'k');
  if(job.target==='m4a')args.push('-vn','-c:a','aac','-b:a',br+'k');
  if(job.target==='wav')args.push('-vn');
  if(job.target==='ogg')args.push('-vn','-c:a','libvorbis','-b:a',br+'k');
  if(job.target==='aac')args.push('-vn','-c:a','aac','-b:a',br+'k','-f','adts');
  if(job.target==='opus')args.push('-vn','-c:a','libopus','-b:a',br+'k');
  if(job.target==='aiff')args.push('-vn','-c:a','pcm_s16be');
  if(job.target==='wma')args.push('-vn','-c:a','wmav2','-b:a',br+'k');
  if(job.target==='mp4'&&job.ext==='gif')args.push('-vf',scaleVf+'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libx264','-preset','fast','-crf',crf,'-an','-movflags','+faststart');
  else if(job.target==='mp4')args.push('-vf',scaleVf+'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac','-movflags','+faststart');
  if(job.target==='mov')args.push('-vf',scaleVf+'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac');
  if(job.target==='vrotate'){const tr=job.direction==='ccw'?2:1;args.push('-map','0:v:0','-map','0:a?','-vf',`transpose=${tr},scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`,'-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac','-movflags','+faststart')}
  if(job.target==='webm')args.push('-map','0:v:0','-map','0:a?','-vf',scaleVf+'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libvpx','-deadline','realtime','-cpu-used','5','-b:v','1M','-c:a','libopus','-b:a','128k','-ar','48000'); // VP9は重いためVP8。字幕/データ等の余分なストリームは map で除外
  if(job.target==='volume')args.push('-vn','-af','volume=6dB','-b:a',br+'k');
  if(job.target==='speed')args.push('-vn','-af','atempo=1.5','-b:a',br+'k');
  if(job.target==='mute')args.push('-an','-vf',scaleVf+'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libx264','-preset','fast','-crf',crf);
  if(['v720','v1080','v480'].includes(job.target)){const H={v720:720,v1080:1080,v480:480}[job.target];args.push('-vf',`scale=-2:min(${H}\\,ih)`,'-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac','-b:a','128k','-movflags','+faststart')}
  if(job.target==='thumb')args.push('-vf','thumbnail','-frames:v','1');
  if(job.target==='normalize')args.push('-vn','-af','loudnorm=I=-16:TP=-1.5:LRA=11','-ar','44100','-b:a',br+'k');
  if(job.target==='fade'){const fi=Math.max(0,Math.min(30,Number(job.fadeIn)||0)),fo=Math.max(0,Math.min(30,Number(job.fadeOut)||0));
    if(fi<=0&&fo<=0)throw new Error('フェードインかフェードアウトの秒数を指定してください');
    const chain=[];if(fi>0)chain.push('afade=t=in:st=0:d='+fi);
    if(fo>0)chain.push('areverse','afade=t=in:st=0:d='+fo,'areverse');
    args.push('-vn','-af',chain.join(','),'-b:a',br+'k');}
  if(job.target==='gifcompress'){const fps=[8,12,15].includes(Number(job.gifFps))?Number(job.gifFps):12;
    const gw=[320,480,640].includes(Number(job.gifWidth))?Number(job.gifWidth):480;
    args.push('-vf',`fps=${fps},scale='min(${gw},iw)':-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`,'-loop','0');}
  if(job.target==='vcrop'){const R={'1:1':[1,1],'9:16':[9,16],'16:9':[16,9]}[job.ratio]||[9,16];
    args.push('-vf',`crop=w='trunc(min(iw\\,ih*${R[0]}/${R[1]})/2)*2':h='trunc(min(ih\\,iw*${R[1]}/${R[0]})/2)*2',format=yuv420p`,'-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac','-movflags','+faststart');}
  if(job.target==='pitch'){const f=[0.8,0.9,1.1,1.25].includes(Number(job.pitch))?Number(job.pitch):1.25;
    args.push('-vn','-af',`aresample=44100,asetrate=44100*${f},aresample=44100,atempo=${(1/f).toFixed(4)}`,'-b:a',br+'k');}
  if(job.target==='vspeed'){const r=Number(job.rate)||1.5;args.push('-vf',`setpts=PTS/${r}`,'-af',`atempo=${r}`,'-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac','-movflags','+faststart')}
  if(job.target==='areverse')args.push('-vn','-af','areverse','-b:a',br+'k');
  if(job.target==='vloop')args.push('-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libx264','-preset','fast','-crf',crf,'-c:a','aac','-movflags','+faststart');
  if(job.target==='voladj'){const v=Math.max(0,Math.min(400,Number(job.volPercent)||100));const f=(v/100).toFixed(3);
    if(isVidIn)args.push('-map','0:v:0','-map','0:a','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libx264','-preset','fast','-crf',crf,'-af','volume='+f,'-c:a','aac','-movflags','+faststart');
    else args.push('-vn','-af','volume='+f,'-b:a',br+'k');}
  if(job.target==='gifspeed'){const r=[0.5,1.5,2].includes(Number(job.rate))?Number(job.rate):1.5;
    args.push('-vf',`setpts=PTS/${r},fps=30,split[a][b];[a]palettegen[p];[b][p]paletteuse`,'-loop','0');}
  if(job.target==='speedpitch'){const r=Math.max(0.5,Math.min(2,Number(job.rate)||1.25));
    // 速度とピッチを連動変更（レコードの回転速度を変えるイメージ）。atempo補正はしない
    args.push('-vn','-af',`aresample=44100,asetrate=44100*${r},aresample=44100`,'-b:a',br+'k');}
  if(job.target==='channel'){const m=job.channelMode||'mono';
    if(m==='mono')args.push('-vn','-ac','1','-b:a',br+'k');
    else if(m==='stereo')args.push('-vn','-ac','2','-b:a',br+'k');
    else if(m==='swap')args.push('-vn','-af','pan=stereo|c0=c1|c1=c0','-b:a',br+'k');
    else if(m==='left')args.push('-vn','-af','pan=stereo|c0=c0|c1=c0','-b:a',br+'k');
    else args.push('-vn','-af','pan=stereo|c0=c1|c1=c1','-b:a',br+'k');}
  if(job.target==='vmeta'){
    // メタデータ編集: 映像・音声はコピー（再エンコードなし）でメタデータだけ書き換える
    args.length=0;
    args.push('-i',inName,'-map','0:v?','-map','0:a?','-c','copy');
    if(job.metaClear)args.push('-map_metadata','-1');
    const meta=[['title',job.metaTitle],['artist',job.metaArtist],['comment',job.metaComment],['description',job.metaDesc]];
    for(const [k,v] of meta)if(v)args.push('-metadata',k+'='+String(v).slice(0,500));
    if(['mp4','mov','m4v'].includes(outExt))args.push('-movflags','+faststart');
  }
  if(job.target==='aloop'){
    // 音声ループ: 指定区間を入力として繰り返し読み込み、concatでつなぐ
    const st=Math.max(0,Number(job.start)||0),en=Number(job.end);
    if(!(en>st))throw new Error('終了秒は開始秒より大きくしてください');
    const times=Math.max(2,Math.min(100,Math.round(Number(job.loopTimes)||4)));
    const dur=en-st,total=dur*times;
    const fi=Math.max(0,Math.min(30,Number(job.fadeIn)||0));
    const fo=Math.max(0,Math.min(30,Number(job.fadeOut)||0));
    args.length=0;
    for(let i=0;i<times;i++)args.push('-ss',String(st),'-t',String(dur),'-i',inName);
    let fc='';for(let i=0;i<times;i++)fc+='['+i+':a]';
    fc+='concat=n='+times+':v=0:a=1';
    const fades=[];
    if(fi>0)fades.push('afade=t=in:st=0:d='+fi);
    if(fo>0&&total>fo)fades.push('afade=t=out:st='+(total-fo).toFixed(3)+':d='+fo);
    fc+=fades.length?'[cat];[cat]'+fades.join(',')+'[out]':'[out]';
    args.push('-filter_complex',fc,'-map','[out]','-b:a',br+'k');
  }
  if(job.stripMeta!==false)args.push('-map_metadata','-1');
  args.push(outName);
  let code;
  if(job.target==='thumb'){
    // 1秒地点のフレーム。1秒未満の短い動画は0秒で再試行
    code=await ff.exec(['-ss','1',...args]);
    if(code===0){try{await ff.readFile(outName)}catch(e){code=1}}
    if(code!==0)code=await ff.exec(['-ss','0',...args]);
  }else{
    code=await ff.exec(args);
    if(code!==0&&job.target==='webm'){
      // 音声コーデック/チャンネル構成で失敗する入力向け: Vorbis→無音の順に再試行
      const vf=scaleVf+'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p';
      const meta=job.stripMeta!==false?['-map_metadata','-1']:[];
      code=await ff.exec(['-i',inName,'-map','0:v:0','-map','0:a?','-vf',vf,'-c:v','libvpx','-deadline','realtime','-cpu-used','5','-b:v','1M','-c:a','libvorbis','-b:a','128k',...meta,outName]);
      if(code!==0)code=await ff.exec(['-i',inName,'-map','0:v:0','-vf',vf,'-c:v','libvpx','-deadline','realtime','-cpu-used','5','-b:v','1M','-an',...meta,outName]);
    }
    if(code!==0&&job.target==='vcrop'){
      const R={'1:1':[1,1],'9:16':[9,16],'16:9':[16,9]}[job.ratio]||[9,16];
      code=await ff.exec(['-i',inName,'-vf',`crop=w='trunc(min(iw\\,ih*${R[0]}/${R[1]})/2)*2':h='trunc(min(ih\\,iw*${R[1]}/${R[0]})/2)*2',format=yuv420p`,'-an','-c:v','libx264','-preset','fast','-crf',crf,'-movflags','+faststart',outName]);
    }
    if(code!==0&&job.target==='vspeed'){
      // 音声トラックがない動画は無音で再試行
      const r=Number(job.rate)||1.5;
      code=await ff.exec(['-i',inName,'-vf',`setpts=PTS/${r}`,'-an','-c:v','libx264','-preset','fast','-crf',crf,'-movflags','+faststart',outName]);
    }
    if(code!==0&&job.target==='vloop'){
      // 音声トラックがない動画は無音で再試行
      code=await ff.exec(['-stream_loop',String(loopN-1),'-i',inName,'-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-an','-c:v','libx264','-preset','fast','-crf',crf,'-movflags','+faststart',outName]);
    }
  }
  if(code!==0)throw new Error('変換に失敗しました');
  const data=await ff.readFile(outName);
  await ff.deleteFile(inName);await ff.deleteFile(outName);
  const mime={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',gif:'image/gif',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',m4a:'audio/mp4',flac:'audio/flac',png:'image/png',aac:'audio/aac',opus:'audio/opus',aiff:'audio/aiff',wma:'audio/x-ms-wma'}[outExt];
  const suffix={volume:'_loud.mp3',speed:'_1.5x.mp3',mute:'_mute.mp4',v720:'_720p.mp4',v1080:'_1080p.mp4',v480:'_480p.mp4',thumb:'_thumb.png',vtrim:'_trimmed.mp4',atrim:'_trimmed.mp3',vrotate:'_rotated.mp4',vspeed:'_'+(job.rate||1.5)+'x.mp4',normalize:'_normalized.mp3',fade:'_fade.mp3',gifcompress:'_compressed.gif',vcrop:'_cropped.mp4',pitch:'_pitch.mp3',areverse:'_reversed.mp3',vloop:'_loop'+loopN+'.mp4',voladj:'_volume'+(Number(job.volPercent)||100)+'.'+outExt,gifspeed:'_'+(job.rate||1.5)+'x.gif',speedpitch:'_'+(job.rate||1.25)+'x.mp3',channel:'_'+(job.channelMode||'mono')+'.mp3',vmeta:'_meta.'+outExt,aloop:'_loop.mp3'}[job.target];
  return[{blob:new Blob([data.buffer],{type:mime}),name:suffix?baseOf(job.file.name)+suffix:baseOf(job.file.name)+'.'+job.target}];
}

/* 音声分割 (ffmpeg.wasm): 指定秒数ごとにMP3へ分割する（segment muxer）。
   結果は複数ファイルで返し、ページ側で個別/ZIPダウンロードできる */
async function convertAudioSplit(job){
  const sec=Math.max(1,Math.min(3600,Number(job.splitSec)||30));
  const br=['128','192','320'].includes(String(job.bitrate))?String(job.bitrate):'192';
  const ff=await getFFmpeg(p=>{job.progress=p;notifyProgress(job)});
  const {fetchFile}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
  const inName='in.'+job.ext;
  await ff.writeFile(inName,await fetchFile(job.file));
  const code=await ff.exec(['-i',inName,'-vn','-b:a',br+'k','-f','segment','-segment_time',String(sec),'-reset_timestamps','1','part%03d.mp3']);
  const entries=await ff.listDir('/');
  const parts=entries.filter(e=>!e.isDir&&/^part\d+\.mp3$/.test(e.name)).map(e=>e.name).sort();
  const results=[];
  for(let i=0;i<parts.length;i++){
    const data=await ff.readFile(parts[i]);
    results.push({blob:new Blob([data.buffer],{type:'audio/mpeg'}),name:baseOf(job.file.name)+'_'+String(i+1).padStart(3,'0')+'.mp3'});
    await ff.deleteFile(parts[i]);
  }
  await ff.deleteFile(inName);
  if(code!==0||!results.length)throw new Error('音声の分割に失敗しました');
  if(results.length>200)throw new Error('分割数が多すぎます。分割秒数を大きくしてください');
  return results;
}

/* ===== 音声ノイズ除去 (RNNoise) =====
   RNNoise: Jean-Marc Valin / Xiph.Org Foundation (BSD-3-Clause)
   WASM版: @jitsi/rnnoise-wasm (Apache-2.0) https://github.com/jitsi/rnnoise-wasm
   48kHzモノラル、480サンプル(10ms)/フレームで処理する */
let rnnoise=null;
async function getRNNoise(){
  if(rnnoise)return rnnoise;
  statusMsg('ノイズ除去エンジンを読み込んでいます（初回のみ）…');
  const base='https://cdn.jsdelivr.net/npm/@jitsi/rnnoise-wasm@0.2.1/dist';
  const [{default:create},wasmBinary]=await Promise.all([
    import(base+'/rnnoise.js'),
    fetch(base+'/rnnoise.wasm').then(r=>{if(!r.ok)throw new Error('ノイズ除去エンジンの読み込みに失敗しました');return r.arrayBuffer()}),
  ]);
  rnnoise=await create({wasmBinary});
  return rnnoise;
}
function encodeWav16(samples,sampleRate){
  const buf=new ArrayBuffer(44+samples.length*2),v=new DataView(buf);
  const wstr=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i))};
  wstr(0,'RIFF');v.setUint32(4,36+samples.length*2,true);wstr(8,'WAVEfmt ');
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);wstr(36,'data');
  v.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++){
    const x=Math.max(-1,Math.min(1,samples[i]));
    v.setInt16(44+i*2,x<0?x*32768:x*32767,true);
  }
  return new Blob([buf],{type:'audio/wav'});
}
async function convertDenoise(job){
  const ff=await getFFmpeg(p=>{job.progress=p*0.3;notifyProgress(job)});
  const {fetchFile}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
  const inName='in.'+job.ext;
  await ff.writeFile(inName,await fetchFile(job.file));
  // 48kHzモノラル float32 PCM にデコード（動画は音声のみ抽出）
  let code=await ff.exec(['-i',inName,'-vn','-ac','1','-ar','48000','-f','f32le','raw.pcm']);
  if(code!==0)throw new Error('音声の読み込みに失敗しました（音声トラックがない可能性があります）');
  const raw=await ff.readFile('raw.pcm');
  const pcm=new Float32Array(raw.buffer,raw.byteOffset,Math.floor(raw.byteLength/4));
  if(!pcm.length)throw new Error('音声データが空です');
  // RNNoise でフレーム処理
  const M=await getRNNoise();
  const FRAME=480,state=M._rnnoise_create(0),ptr=M._malloc(FRAME*4);
  const out=new Float32Array(pcm.length);
  try{
    const frames=Math.ceil(pcm.length/FRAME);
    for(let f=0;f<frames;f++){
      const heap=new Float32Array(M.HEAPF32.buffer,ptr,FRAME);
      for(let i=0;i<FRAME;i++){
        const idx=f*FRAME+i;
        heap[i]=(idx<pcm.length?pcm[idx]:0)*32768;
      }
      M._rnnoise_process_frame(state,ptr,ptr);
      const done=new Float32Array(M.HEAPF32.buffer,ptr,FRAME);
      for(let i=0;i<FRAME;i++){
        const idx=f*FRAME+i;
        if(idx<pcm.length)out[idx]=done[i]/32768;
      }
      if(f%200===199||f===frames-1){
        job.progress=0.3+0.5*(f+1)/frames;notifyProgress(job);
        await new Promise(r=>setTimeout(r,0));
      }
    }
  }finally{M._free(ptr);M._rnnoise_destroy(state)}
  // WAV化してMP3にエンコード
  ffProgress=p=>{job.progress=0.8+p*0.2;notifyProgress(job)};
  await ff.writeFile('denoised.wav',new Uint8Array(await encodeWav16(out,48000).arrayBuffer()));
  code=await ff.exec(['-i','denoised.wav','-b:a',(['128','192','320'].includes(String(job.bitrate))?String(job.bitrate):'192')+'k','out.mp3']);
  if(code!==0)throw new Error('MP3への変換に失敗しました');
  const data=await ff.readFile('out.mp3');
  for(const f of[inName,'raw.pcm','denoised.wav','out.mp3'])try{await ff.deleteFile(f)}catch(e){}
  return[{blob:new Blob([data.buffer],{type:'audio/mpeg'}),name:baseOf(job.file.name)+'_denoised.mp3'}];
}

/* 音声結合: 複数音声を順番につないで1つのMP3にする（ffmpeg concatフィルタ）。
   形式・サンプルレートが混在してもよいよう各入力を44.1kHzステレオに揃えてから結合する */
async function convertAudioMerge(job){
  const group=mergeGroup;
  if(group.length<2)throw new Error('音声結合には音声ファイルが2つ以上必要です。もう1つ追加してください');
  const ff=await getFFmpeg(p=>{job.progress=p;notifyProgress(job)});
  const {fetchFile}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
  const names=[];
  for(let i=0;i<group.length;i++){
    const n='merge'+i+'.'+extOf(group[i].file.name);
    await ff.writeFile(n,await fetchFile(group[i].file));
    names.push(n);
  }
  const args=[];
  for(const n of names)args.push('-i',n);
  const norm=names.map((_,i)=>`[${i}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`).join(';');
  const concat=names.map((_,i)=>`[a${i}]`).join('')+`concat=n=${names.length}:v=0:a=1[aout]`;
  args.push('-filter_complex',norm+';'+concat,'-map','[aout]','-b:a','192k','merged.mp3');
  const code=await ff.exec(args);
  if(code!==0)throw new Error('音声の結合に失敗しました');
  const data=await ff.readFile('merged.mp3');
  for(const f of[...names,'merged.mp3'])try{await ff.deleteFile(f)}catch(e){}
  return[{blob:new Blob([data.buffer],{type:'audio/mpeg'}),name:'merged.mp3'}];
}

/* 複数画像→GIFアニメーション: 各画像を同じ大きさのPNGに揃えてから
   ffmpeg.wasm のパレット生成でGIF化する（追加ライブラリなし） */
async function convertImagesToGif(job){
  const group=mergeGroup;
  if(group.length<2)throw new Error('GIFアニメーションには画像が2枚以上必要です。もう1枚追加してください');
  const interval=Math.max(0.1,Math.min(10,Number(job.interval)||0.5));
  const bitmaps=[];
  for(const g of group)bitmaps.push(await loadBitmap(g.file));
  const scale=Math.min(1,800/bitmaps[0].width);
  const W=Math.max(2,Math.round(bitmaps[0].width*scale/2)*2);
  const H=Math.max(2,Math.round(bitmaps[0].height*scale/2)*2);
  const ff=await getFFmpeg(p=>{job.progress=p;notifyProgress(job)});
  const names=[];
  for(let i=0;i<bitmaps.length;i++){
    const c=document.createElement('canvas');c.width=W;c.height=H;
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
    const bmp=bitmaps[i],sc=Math.min(W/bmp.width,H/bmp.height);
    const dw=bmp.width*sc,dh=bmp.height*sc;
    ctx.drawImage(bmp,(W-dw)/2,(H-dh)/2,dw,dh);
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));
    const n='frame'+i+'.png';
    await ff.writeFile(n,new Uint8Array(await blob.arrayBuffer()));
    names.push(n);
  }
  const code=await ff.exec(['-framerate',String(1/interval),'-i','frame%d.png','-vf','split[a][b];[a]palettegen[p];[b][p]paletteuse','-loop','0','animation.gif']);
  if(code!==0)throw new Error('GIFの作成に失敗しました');
  const data=await ff.readFile('animation.gif');
  for(const f of[...names,'animation.gif'])try{await ff.deleteFile(f)}catch(e){}
  return[{blob:new Blob([data.buffer],{type:'image/gif'}),name:'animation.gif'}];
}
/* PDF回転 (pdf-lib): 全ページを指定角度だけ回転する */
async function convertPdfRotate(job){
  const {PDFDocument,degrees}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const angle=((Number(job.angle)||90)%360+360)%360;
  for(const page of doc.getPages()){
    const cur=page.getRotation().angle||0;
    page.setRotation(degrees((cur+angle)%360));
  }
  const bytes=await doc.save({useObjectStreams:true});
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_rotated.pdf'}];
}
/* ZIP作成 (JSZip): 複数ファイルをまとめてZIP化する。同名ファイルは連番で回避 */
async function convertZipCreate(job){
  const group=mergeGroup;
  if(!group.length)throw new Error('ZIPに入れるファイルがありません');
  const zip=new JSZip();
  const used=new Set();
  for(let i=0;i<group.length;i++){
    let name=group[i].file.name;
    if(used.has(name)){
      const dot=name.lastIndexOf('.');
      let n=2,cand;
      do{cand=dot>0?name.slice(0,dot)+' ('+n+')'+name.slice(dot):name+' ('+n+')';n++}while(used.has(cand));
      name=cand;
    }
    used.add(name);
    zip.file(name,group[i].file);
    job.progress=(i+1)/group.length*0.8;notifyProgress(job);
  }
  const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE'},m=>{job.progress=0.8+m.percent/100*0.2;notifyProgress(job)});
  const zipName=(job.zipName||'archive').replace(/\.zip$/i,'')+'.zip';
  return[{blob,name:zipName}];
}
/* 音声＋画像→MP4動画: 静止画1枚と音声を組み合わせる */
async function convertAudioToVideo(job){
  if(!job.imageFile)throw new Error('画像ファイルが選択されていません');
  const ff=await getFFmpeg(p=>{job.progress=p;notifyProgress(job)});
  const {fetchFile}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
  const imgName='cover.'+extOf(job.imageFile.name),audName='audio.'+job.ext;
  await ff.writeFile(imgName,await fetchFile(job.imageFile));
  await ff.writeFile(audName,await fetchFile(job.file));
  const code=await ff.exec(['-loop','1','-i',imgName,'-i',audName,'-c:v','libx264','-tune','stillimage','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:a','aac','-b:a','192k','-shortest','-movflags','+faststart','out.mp4']);
  if(code!==0)throw new Error('動画の作成に失敗しました');
  const data=await ff.readFile('out.mp4');
  for(const f of[imgName,audName,'out.mp4'])try{await ff.deleteFile(f)}catch(e){}
  return[{blob:new Blob([data.buffer],{type:'video/mp4'}),name:baseOf(job.file.name)+'.mp4'}];
}
/* ===== 可逆圧縮のPNG最適化 (@jsquash/oxipng) =====
   @jsquash/oxipng: Jamie Sinclair (Apache-2.0) https://github.com/jamsinclair/jSquash
   中身のoxipngはMIT。ピクセルを一切変えずにPNGの符号化だけを最適化する。
   optimize_alphaは透明ピクセルのRGBを書き換えるため使わない（完全なピクセル一致のため）。
   読み込みに失敗した場合はcanvasのPNGをそのまま使う（それでも可逆） */
let oxipngMod=null;
async function optimisePngLossless(blob){
  try{
    if(!oxipngMod){
      const base='https://cdn.jsdelivr.net/npm/@jsquash/oxipng@2.3.0/codec/pkg';
      const mod=await import(base+'/squoosh_oxipng.js');
      await mod.default(base+'/squoosh_oxipng_bg.wasm');
      oxipngMod=mod;
    }
    const data=new Uint8Array(await blob.arrayBuffer());
    const out=oxipngMod.optimise(data,2,false,false);
    return new Blob([out],{type:'image/png'});
  }catch(e){
    return blob;
  }
}
async function loadExtModule(){
  if(!window.CPExt)await new Promise((res,rej)=>{const sc=document.createElement('script');sc.src=new URL('./ext-convert.js',import.meta.url).href;sc.onload=res;sc.onerror=()=>rej(new Error('変換モジュールの読み込みに失敗しました'));document.head.appendChild(sc)});
  return window.CPExt;
}
async function loadSvgTraceModule(){
  if(!window.CPSvgTrace)await new Promise((res,rej)=>{const sc=document.createElement('script');sc.src=new URL('./svg-trace.js?v=20261231a',import.meta.url).href;sc.onload=res;sc.onerror=()=>rej(new Error('ベクター化モジュールの読み込みに失敗しました'));document.head.appendChild(sc)});
  return window.CPSvgTrace;
}
async function loadSvgBitmap(file){
  // SVGは書き出し元によって xmlns が無い / width・height が % や無指定 /
  // viewBox だけ、という形が多く、そのまま <img> に渡すと読めなかったり
  // 300x150 の既定サイズでぼやけたりする。テキストとして整えてから読む。
  let text;
  try{text=await file.text()}catch(e){throw new Error('SVGを読み取れませんでした')}
  text=text.replace(/^\uFEFF/,'');
  const m=text.match(/<svg\b([^>]*)>/i);
  if(!m)throw new Error('SVGを読み取れませんでした（<svg>タグがありません）');
  const attrs=m[1];
  const attr=n=>{const a=attrs.match(new RegExp('\\b'+n+'\\s*=\\s*["\']([^"\']*)["\']','i'));return a?a[1].trim():''};
  const len=v=>{
    const mm=String(v||'').match(/^([0-9]*\.?[0-9]+)\s*(px|pt|pc|mm|cm|in|em|rem)?$/i);
    if(!mm)return 0;
    const f={px:1,pt:96/72,pc:16,mm:96/25.4,cm:96/2.54,in:96,em:16,rem:16}[(mm[2]||'px').toLowerCase()]||1;
    return parseFloat(mm[1])*f;
  };
  const vb=attr('viewBox').split(/[\s,]+/).map(Number);
  const vbW=vb.length===4&&vb[2]>0?vb[2]:0, vbH=vb.length===4&&vb[3]>0?vb[3]:0;
  let w=len(attr('width')), h=len(attr('height'));
  if(!w&&vbW)w=vbW;
  if(!h&&vbH)h=vbH;
  if(w&&!h&&vbW&&vbH)h=w*vbH/vbW;
  if(h&&!w&&vbW&&vbH)w=h*vbW/vbH;
  if(!w||!h){w=w||800;h=h||600}
  // 小さいアイコンSVGはそのままだと数十pxのJPGになってしまうため512pxまで拡大、
  // 巨大なものはメモリ保護のため4096pxに抑える（縦横比は維持）
  const longest=Math.max(w,h);
  if(longest<512){const k=512/longest;w*=k;h*=k}
  else if(longest>4096){const k=4096/longest;w*=k;h*=k}
  w=Math.max(1,Math.round(w));h=Math.max(1,Math.round(h));
  let head='<svg'+attrs;
  if(!/\bxmlns\s*=/i.test(attrs))head+=' xmlns="http://www.w3.org/2000/svg"';
  head=head.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi,'');
  head+=` width="${w}" height="${h}">`;
  const fixed=text.slice(0,m.index)+head+text.slice(m.index+m[0].length);
  const url=URL.createObjectURL(new Blob([fixed],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const img=new Image();
    await new Promise((res,rej)=>{img.onload=res;img.onerror=()=>rej(new Error('SVGを読み取れませんでした'));img.src=url});
    img.width=w;img.height=h;
    return img;
  }finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
}
async function loadBitmap(file){
  if(['tiff','tif','tga','ppm','pgm','pbm','ico','cur','dds','pcx','wbmp'].includes(extOf(file.name))){
    const ext=await loadExtModule();
    return ext.decodeImage(file);
  }
  if(['heic','heif'].includes(extOf(file.name))){
    let out;
    try{out=await heic2any({blob:file,toType:'image/png'})}
    catch(e){throw new Error('HEIC画像を読み取れませんでした。ファイルが壊れているか、対応していないHEIC形式の可能性があります')}
    return createImageBitmap(Array.isArray(out)?out[0]:out);
  }
  if(extOf(file.name)==='svg')return loadSvgBitmap(file);
  return createImageBitmap(file);
}
/* シャープ風フィルタ: アンシャープマスク相当の畳み込みで輪郭を少し強調する */
function sharpenCanvas(ctx,w,h){
  if(w*h>20000000)return; // 大きすぎる画像はメモリ保護のため省略
  const src=ctx.getImageData(0,0,w,h),d=src.data;
  const out=ctx.createImageData(w,h),o=out.data;
  const a=0.35,center=1+4*a;
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4;
      const xl=x>0?i-4:i,xr=x<w-1?i+4:i;
      const yu=y>0?i-w*4:i,yd=y<h-1?i+w*4:i;
      for(let c=0;c<3;c++){
        o[i+c]=Math.max(0,Math.min(255,center*d[i+c]-a*(d[xl+c]+d[xr+c]+d[yu+c]+d[yd+c])));
      }
      o[i+3]=d[i+3];
    }
  }
  ctx.putImageData(out,0,0);
}
/* BMP/GIF自前エンコーダ: canvas.toBlob('image/bmp'|'image/gif')はChrome等で未対応で
   PNGにフォールバックしてしまう（拡張子だけBMP/GIFのPNGになる）ため、ピクセルから直接符号化する */
function cpEncodeBmpBlob(c){
  const w=c.width,h=c.height;
  const data=c.getContext('2d').getImageData(0,0,w,h).data;
  const rowBytes=Math.ceil(w*3/4)*4;
  const fileSize=54+rowBytes*h;
  const buf=new ArrayBuffer(fileSize),dv=new DataView(buf),u8=new Uint8Array(buf);
  u8[0]=0x42;u8[1]=0x4d; // 'BM'
  dv.setUint32(2,fileSize,true);dv.setUint32(10,54,true);
  dv.setUint32(14,40,true);dv.setInt32(18,w,true);dv.setInt32(22,h,true);
  dv.setUint16(26,1,true);dv.setUint16(28,24,true);dv.setUint32(34,rowBytes*h,true);
  dv.setInt32(38,2835,true);dv.setInt32(42,2835,true);
  for(let y=0;y<h;y++){
    const srcY=h-1-y; // BMPは下から上
    let o=54+y*rowBytes;
    for(let x=0;x<w;x++){
      const i=(srcY*w+x)*4,a=data[i+3]/255;
      u8[o++]=Math.round(data[i+2]*a+255*(1-a));
      u8[o++]=Math.round(data[i+1]*a+255*(1-a));
      u8[o++]=Math.round(data[i]*a+255*(1-a));
    }
  }
  return new Blob([buf],{type:'image/bmp'});
}
function cpEncodeGifBlob(c){
  const w=c.width,h=c.height;
  const data=c.getContext('2d').getImageData(0,0,w,h).data;
  const total=w*h;
  let hasAlpha=false;
  for(let i=3;i<data.length;i+=4)if(data[i]<128){hasAlpha=true;break}
  const maxColors=hasAlpha?255:256;
  // サンプリングして中央値分割（median cut）で最大256色のパレットを作る
  const step=Math.max(1,Math.floor(total/32768));
  let samples=[];
  for(let p=0;p<total;p+=step){const i=p*4;if(data[i+3]>=128)samples.push([data[i],data[i+1],data[i+2]])}
  if(!samples.length)samples=[[255,255,255]];
  let boxes=[samples];
  while(boxes.length<maxColors){
    let bi=-1,bRange=-1,bCh=0;
    for(let i=0;i<boxes.length;i++){
      const box=boxes[i];if(box.length<2)continue;
      for(let ch=0;ch<3;ch++){
        let mn=255,mx=0;
        for(const px of box){if(px[ch]<mn)mn=px[ch];if(px[ch]>mx)mx=px[ch]}
        if(mx-mn>bRange){bRange=mx-mn;bi=i;bCh=ch}
      }
    }
    if(bi<0||bRange<=0)break;
    const box=boxes.splice(bi,1)[0].sort((a,b)=>a[bCh]-b[bCh]);
    const mid=box.length>>1;
    boxes.push(box.slice(0,mid),box.slice(mid));
  }
  const palette=boxes.map(box=>{
    let r=0,g=0,b=0;for(const px of box){r+=px[0];g+=px[1];b+=px[2]}
    return[Math.round(r/box.length),Math.round(g/box.length),Math.round(b/box.length)];
  });
  const colorCount=palette.length;
  const transIdx=hasAlpha?palette.length:-1;
  if(hasAlpha)palette.push([0,0,0]);
  while(palette.length<256)palette.push([0,0,0]);
  // 5bit/チャンネルのキャッシュで最近傍パレット色を引く
  const cache=new Int16Array(32768).fill(-1);
  const indices=new Uint8Array(total);
  for(let p=0;p<total;p++){
    const i=p*4;
    if(data[i+3]<128){indices[p]=transIdx;continue}
    const key=((data[i]>>3)<<10)|((data[i+1]>>3)<<5)|(data[i+2]>>3);
    let idx=cache[key];
    if(idx<0){
      let best=1e18;idx=0;
      const r=data[i],g=data[i+1],b=data[i+2];
      for(let k=0;k<colorCount;k++){
        const dr=r-palette[k][0],dg=g-palette[k][1],db=b-palette[k][2];
        const d=dr*dr+dg*dg+db*db;
        if(d<best){best=d;idx=k}
      }
      cache[key]=idx;
    }
    indices[p]=idx;
  }
  // GIF89a + LZW圧縮
  const out=[];
  const pushStr=s=>{for(let i=0;i<s.length;i++)out.push(s.charCodeAt(i))};
  pushStr('GIF89a');
  out.push(w&255,(w>>8)&255,h&255,(h>>8)&255,0xf7,0,0); // 256色グローバルカラーテーブル
  for(const col of palette)out.push(col[0],col[1],col[2]);
  if(hasAlpha)out.push(0x21,0xf9,4,1,0,0,transIdx,0); // 透過色指定
  out.push(0x2c,0,0,0,0,w&255,(w>>8)&255,h&255,(h>>8)&255,0);
  const minCode=8;
  out.push(minCode);
  let block=[];
  const flushBlock=()=>{if(block.length){out.push(block.length,...block);block=[]}};
  let bitBuf=0,bitCnt=0;
  const emit=(code,size)=>{
    bitBuf|=code<<bitCnt;bitCnt+=size;
    while(bitCnt>=8){block.push(bitBuf&255);bitBuf>>=8;bitCnt-=8;if(block.length===255)flushBlock()}
  };
  const clearCode=1<<minCode,endCode=clearCode+1;
  let dict,nextCode,codeSize;
  const resetDict=()=>{dict=new Map();nextCode=endCode+1;codeSize=minCode+1};
  resetDict();
  emit(clearCode,codeSize);
  let prefix=indices[0];
  for(let p=1;p<total;p++){
    const k=indices[p];
    const key=prefix*256+k;
    const found=dict.get(key);
    if(found!==undefined){prefix=found;continue}
    emit(prefix,codeSize);
    if(nextCode<4096){
      dict.set(key,nextCode++);
      if(nextCode-1>=(1<<codeSize)&&codeSize<12)codeSize++; // デコーダより1エントリ先行するため、512番を割り当てた後に広げる
    }else{
      emit(clearCode,codeSize);
      resetDict();
    }
    prefix=k;
  }
  emit(prefix,codeSize);
  emit(endCode,codeSize);
  if(bitCnt>0)block.push(bitBuf&255);
  flushBlock();
  out.push(0,0x3b);
  return new Blob([new Uint8Array(out)],{type:'image/gif'});
}
async function convertImage(job){
  const bmp=await loadBitmap(job.file);
  if(job.target==='svg'){
    // 本物のベクター化（トレース）: 色ごとに輪郭をなぞって<path>だけのSVGを作る。
    // 画像埋め込みではないため、拡大しても粗くならない。
    const trace=await loadSvgTraceModule();
    const blob=await trace.traceBitmap(bmp,{maxWidth:job.maxWidth,onStatus:m=>statusMsg(m)});
    return[{blob,name:baseOf(job.file.name)+'.svg'}];
  }
  if(job.target==='border'){
    // 枠・余白追加: frame=周囲に均等余白 / square=Instagram用に正方形キャンバス中央配置
    const color=/^#[0-9a-f]{6}$/i.test(job.borderColor||'')?job.borderColor:'#ffffff';
    const bw=Math.max(0,Math.min(1000,Math.round(Number(job.borderWidth)||40)));
    let cw,ch,dx,dy;
    if(job.borderMode==='square'){const s=Math.max(bmp.width,bmp.height)+bw*2;cw=ch=s;dx=Math.round((s-bmp.width)/2);dy=Math.round((s-bmp.height)/2)}
    else{cw=bmp.width+bw*2;ch=bmp.height+bw*2;dx=dy=bw}
    const c=document.createElement('canvas');c.width=cw;c.height=ch;
    const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,cw,ch);
    ctx.drawImage(bmp,dx,dy);
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));
    if(!blob)throw new Error('この形式への変換はブラウザが対応していません');
    return[{blob,name:baseOf(job.file.name)+'_border.png'}];
  }
  if(['rotfree','flip','partcolor','tone'].includes(job.target)){
    const c=document.createElement('canvas');const ctx=c.getContext('2d');
    if(job.target==='rotfree'){
      const deg=Math.max(-180,Math.min(180,Number(job.rotAngle!==undefined?job.rotAngle:job.angle)||0));
      const rad=deg*Math.PI/180,cos=Math.abs(Math.cos(rad)),sin=Math.abs(Math.sin(rad));
      c.width=Math.max(1,Math.round(bmp.width*cos+bmp.height*sin));
      c.height=Math.max(1,Math.round(bmp.width*sin+bmp.height*cos));
      if(job.rotBg&&job.rotBg!=='transparent'){ctx.fillStyle=/^#[0-9a-f]{6}$/i.test(job.rotBg)?job.rotBg:'#ffffff';ctx.fillRect(0,0,c.width,c.height)}
      ctx.translate(c.width/2,c.height/2);ctx.rotate(rad);
      ctx.drawImage(bmp,-bmp.width/2,-bmp.height/2);
    }else if(job.target==='flip'){
      c.width=bmp.width;c.height=bmp.height;
      ctx.translate(job.flipDir==='v'?0:c.width,job.flipDir==='v'?c.height:0);
      ctx.scale(job.flipDir==='v'?1:-1,job.flipDir==='v'?-1:1);
      ctx.drawImage(bmp,0,0);
    }else if(job.target==='partcolor'){
      // 円形範囲だけカラー、他はモノクロ
      c.width=bmp.width;c.height=bmp.height;
      ctx.filter='grayscale(1)';ctx.drawImage(bmp,0,0);ctx.filter='none';
      const cx=c.width*(Math.max(0,Math.min(100,Number(job.partX)||50))/100);
      const cy=c.height*(Math.max(0,Math.min(100,Number(job.partY)||50))/100);
      const r=Math.min(c.width,c.height)*(Math.max(5,Math.min(100,Number(job.partR)||35))/100);
      ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();
      ctx.drawImage(bmp,0,0);ctx.restore();
    }else{ // tone: ガンマ調整（トーンカーブ簡易）
      c.width=bmp.width;c.height=bmp.height;
      ctx.drawImage(bmp,0,0);
      const gamma=Math.max(0.2,Math.min(3,Number(job.gamma)||1));
      const img=ctx.getImageData(0,0,c.width,c.height),d=img.data;
      const lut=new Uint8ClampedArray(256);
      for(let i=0;i<256;i++)lut[i]=Math.round(255*Math.pow(i/255,1/gamma));
      for(let i=0;i<d.length;i+=4){d[i]=lut[d[i]];d[i+1]=lut[d[i+1]];d[i+2]=lut[d[i+2]]}
      ctx.putImageData(img,0,0);
    }
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));
    if(!blob)throw new Error('この形式への変換はブラウザが対応していません');
    const suf={rotfree:'_rot'+(Number(job.rotAngle!==undefined?job.rotAngle:job.angle)||0)+'.png',flip:'_flip.png',partcolor:'_partcolor.png',tone:'_tone.png'}[job.target];
    return[{blob,name:baseOf(job.file.name)+suf}];
  }
  if(job.target==='pdf'){
    const {jsPDF}=window.jspdf;
    const landscape=bmp.width>bmp.height;
    const pdf=new jsPDF({orientation:landscape?'landscape':'portrait',unit:'px',format:[bmp.width,bmp.height],hotfix:'px_scaling'});
    const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
    c.getContext('2d').drawImage(bmp,0,0);
    pdf.addImage(c.toDataURL('image/jpeg',Math.max(10,Math.min(100,Number(job.imgQuality)||92))/100),'JPEG',0,0,bmp.width,bmp.height);
    return[{blob:pdf.output('blob'),name:baseOf(job.file.name)+'.pdf'}];
  }
  let w=bmp.width,h=bmp.height,sx=0,sy=0,sw=w,sh=h;
  if(job.target==='icrop'){
    let rw=1,rh=1;
    if(job.ratio==='16:9'){rw=16;rh=9}
    else if(job.ratio==='4:3'){rw=4;rh=3}
    else if(job.ratio==='custom'){rw=Math.max(1,Number(job.ratioW)||1);rh=Math.max(1,Number(job.ratioH)||1)}
    const target=rw/rh,cur=w/h;
    if(cur>target){sw=Math.round(h*target);sx=Math.round((w-sw)/2)}
    else{sh=Math.round(w/target);sy=Math.round((h-sh)/2)}
    w=sw;h=sh;
  }
  if(job.target==='ico'){const s=Math.min(256,w,h);w=h=s}
  if(job.target==='resize'&&w>1280){h=Math.round(h*1280/w);w=1280}
  if(job.target==='iresize'){const tw=Math.max(16,Math.min(10000,Math.round(Number(job.width)||1280)));h=Math.max(1,Math.round(h*tw/w));w=tw}
  if(job.target==='imground'&&job.shape==='circle'){const s=Math.min(w,h);sx=Math.round((w-s)/2);sy=Math.round((h-s)/2);sw=sh=s;w=h=s}
  if(job.target==='svgtopng'){const tw=Math.max(16,Math.min(8000,Math.round(Number(job.width)||1024)));h=Math.max(1,Math.round(h*tw/w));w=tw}
  if(job.target==='rotate'){const t=w;w=h;h=t}
  if(job.target==='upscale'){const f=[2,3].includes(Number(job.scale))?Number(job.scale):2;const nf=Math.max(1,Math.min(f,8000/Math.max(w,h)));w=Math.round(w*nf);h=Math.round(h*nf)}
  const maxW=Math.max(0,Math.round(Number(job.maxWidth)||0));
  if(maxW&&w>maxW&&!['ico','upscale','iresize','svgtopng'].includes(job.target)){h=Math.max(1,Math.round(h*maxW/w));w=maxW}
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d');
  if(['jpg','bmp','noexif'].includes(job.target)||(job.target==='compress'&&job.compMode!=='lossless'&&job.compFormat!=='webp')||(job.target==='iresize'&&job.format==='jpg')){ctx.fillStyle=/^#[0-9a-f]{6}$/i.test(job.bgColor||'')?job.bgColor:'#ffffff';ctx.fillRect(0,0,w,h)}
  if(job.target==='rotate'){
    // 右回り（時計回り）に90°回転
    ctx.translate(w,0);ctx.rotate(Math.PI/2);ctx.drawImage(bmp,0,0,h,w);
  }else if(job.target==='imground'){
    const rad=job.shape==='circle'?w/2:Math.min(w,h)*({small:0.06,medium:0.15,large:0.3}[job.radius]||0.15);
    ctx.beginPath();
    if(job.shape==='circle')ctx.arc(w/2,h/2,w/2,0,Math.PI*2);
    else if(ctx.roundRect)ctx.roundRect(0,0,w,h,rad);
    else{ctx.moveTo(rad,0);ctx.arcTo(w,0,w,h,rad);ctx.arcTo(w,h,0,h,rad);ctx.arcTo(0,h,0,0,rad);ctx.arcTo(0,0,w,0,rad);ctx.closePath()}
    ctx.clip();
    ctx.drawImage(bmp,sx,sy,sw,sh,0,0,w,h);
  }else if(job.target==='upscale'){
    // canvas補間（高品質）で拡大してからシャープ風フィルタをかける。AI超解像ではない
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.drawImage(bmp,sx,sy,sw,sh,0,0,w,h);
    sharpenCanvas(ctx,w,h);
  }else if(job.target==='imgfilter'){
    const F={sepia:'sepia(1)',gray:'grayscale(1)',vivid:'saturate(1.8) contrast(1.1)',softblur:'blur(2px)',sharp:'contrast(1.25) saturate(1.2) brightness(1.02)',invert:'invert(1)'}[job.filter]||'sepia(1)';
    ctx.filter=F;
    if(job.filter==='softblur')ctx.drawImage(bmp,-8,-8,w+16,h+16);
    else ctx.drawImage(bmp,sx,sy,sw,sh,0,0,w,h);
    ctx.filter='none';
  }else if(job.target==='mosaic'){
    // 全体モザイク／強いぼかし（顔隠し・個人情報隠し用）。粗さは画像サイズ比で決める
    const rel={small:0.012,medium:0.025,large:0.05}[job.mosaicSize]||0.025;
    if(job.mosaicMode==='blur'){
      const r=Math.max(8,Math.round(Math.min(w,h)*rel*2));
      ctx.filter=`blur(${r}px)`;
      ctx.drawImage(bmp,-r*2,-r*2,w+r*4,h+r*4);
      ctx.filter='none';
    }else{
      const block=Math.max(4,Math.round(Math.min(w,h)*rel));
      const tw=Math.max(1,Math.ceil(w/block)),th=Math.max(1,Math.ceil(h/block));
      const tc=document.createElement('canvas');tc.width=tw;tc.height=th;
      tc.getContext('2d').drawImage(bmp,sx,sy,sw,sh,0,0,tw,th);
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(tc,0,0,tw,th,0,0,w,h);
      ctx.imageSmoothingEnabled=true;
    }
  }else if(job.target==='blur'){
    // ぼかし（モザイク代わりのプライバシー加工）。端が透けないよう少し拡大して描く
    const r=Math.max(6,Math.round(Math.min(w,h)*0.02));
    ctx.filter=`blur(${r}px)`;
    ctx.drawImage(bmp,-r*2,-r*2,w+r*4,h+r*4);
    ctx.filter='none';
  }else{
    ctx.drawImage(bmp,sx,sy,sw,sh,0,0,w,h);
  }
  if(job.target==='mono'){
    const img=ctx.getImageData(0,0,w,h),d=img.data;
    for(let i=0;i<d.length;i+=4){const g=Math.round(0.299*d[i]+0.587*d[i+1]+0.114*d[i+2]);d[i]=d[i+1]=d[i+2]=g}
    ctx.putImageData(img,0,0);
  }
  if(job.target==='imgtext'||job.target==='watermark'){
    const text=String(job.text||'').trim();
    if(!text)throw new Error('入れる文字を入力してください');
    const lines=text.split(/\r?\n/).slice(0,5);
    const rel={small:0.04,medium:0.07,large:0.11}[job.textSize]||0.07;
    const fs=Math.max(12,Math.round(w*rel));
    ctx.font=`800 ${fs}px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='middle';
    if(job.target==='imgtext'){
      const pad=fs*0.9,lh=fs*1.25,total=lh*lines.length;
      const cy=job.textPos==='top'?pad+total/2:job.textPos==='center'?h/2:h-pad-total/2;
      lines.forEach((ln,i)=>{
        const y=cy-total/2+lh*(i+0.5);
        if(job.textStroke!==false){
          const col=String(job.textColor||'#ffffff');
          const m=col.match(/^#([0-9a-f]{6})$/i);
          const lum=m?(0.299*parseInt(m[1].slice(0,2),16)+0.587*parseInt(m[1].slice(2,4),16)+0.114*parseInt(m[1].slice(4,6),16))/255:1;
          ctx.lineWidth=Math.max(2,fs/7);ctx.lineJoin='round';
          ctx.strokeStyle=lum>0.5?'rgba(0,0,0,0.85)':'rgba(255,255,255,0.9)';
          ctx.strokeText(ln,w/2,y,w*0.94);
        }
        ctx.fillStyle=job.textColor||'#ffffff';
        ctx.fillText(ln,w/2,y,w*0.94);
      });
    }else{
      const alpha=Math.max(0.05,Math.min(1,Number(job.opacity)||0.35));
      ctx.globalAlpha=alpha;
      ctx.fillStyle=job.textColor==='#000000'?'#000000':'#ffffff';
      const label=lines.join(' ');
      if(job.textPos==='tile'){
        ctx.save();ctx.translate(w/2,h/2);ctx.rotate(-Math.PI/10);
        const tw=Math.max(ctx.measureText(label).width+fs*2,fs*4),th=fs*3;
        const diag=Math.ceil(Math.hypot(w,h));
        for(let y=-diag/2;y<diag/2;y+=th)for(let x=-diag/2;x<diag/2;x+=tw)ctx.fillText(label,x,y);
        ctx.restore();
      }else if(job.textPos==='bottom-right'){
        ctx.textAlign='right';
        ctx.fillText(label,w-fs*0.6,h-fs*0.8,w*0.9);
      }else{
        ctx.fillText(label,w/2,h/2,w*0.94);
      }
      ctx.globalAlpha=1;
    }
  }
  if(job.target==='compress'){
    // 可逆圧縮: PNGでピクセルをそのまま保持し、oxipngで符号化だけ最適化する
    // 不可逆圧縮: JPG/WebPで品質(10-100)を指定して小さくする（画質は少し落ちる）
    if(job.compMode==='lossless'){
      const png=await new Promise(r=>c.toBlob(r,'image/png'));
      if(!png)throw new Error('この形式への変換はブラウザが対応していません');
      const blob=await optimisePngLossless(png);
      return[{blob,name:baseOf(job.file.name)+'_lossless.png'}];
    }
    const fmt=job.compFormat==='webp'?'webp':'jpg';
    const q=Math.max(10,Math.min(100,Number(job.quality)||75))/100;
    const blob=await new Promise(r=>c.toBlob(r,fmt==='webp'?'image/webp':'image/jpeg',q));
    if(!blob)throw new Error('この形式への変換はブラウザが対応していません');
    return[{blob,name:baseOf(job.file.name)+'_compressed.'+fmt}];
  }
  if(job.target==='tiff'){const ext=await loadExtModule();return[{blob:ext.encodeTiff(c),name:baseOf(job.file.name)+'.tiff'}]}
  if(job.target==='ico'){const ext=await loadExtModule();return[{blob:await ext.encodeIco(c),name:baseOf(job.file.name)+'.ico'}]}
  if(job.target==='bmp')return[{blob:cpEncodeBmpBlob(c),name:baseOf(job.file.name)+'.bmp'}];
  if(job.target==='gif')return[{blob:cpEncodeGifBlob(c),name:baseOf(job.file.name)+'.gif'}];
  const mime=job.target==='noexif'?(job.format==='png'?'image/png':'image/jpeg'):job.target==='iresize'?(job.format==='jpg'?'image/jpeg':'image/png'):{png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',ico:'image/png',resize:'image/png',mono:'image/png',rotate:'image/png',noexif:'image/jpeg',blur:'image/png',icrop:'image/png',imgtext:'image/png',imgfilter:'image/png',watermark:'image/png',svgtopng:'image/png',imground:'image/png',upscale:'image/png',mosaic:'image/png'}[job.target];
  const blob=await new Promise(r=>c.toBlob(r,mime,Math.max(10,Math.min(100,Number(job.imgQuality)||92))/100));
  if(!blob)throw new Error('この形式への変換はブラウザが対応していません');
  const suffix=job.target==='iresize'?'_resized.'+(job.format==='jpg'?'jpg':'png'):{resize:'_resized.png',mono:'_mono.png',rotate:'_rotated.png',noexif:'_noexif.'+(job.format==='png'?'png':'jpg'),blur:'_blurred.png',icrop:'_cropped.png',imgtext:'_text.png',imgfilter:'_filtered.png',watermark:'_watermark.png',svgtopng:'.png',imground:'_rounded.png',upscale:'_upscale'+([2,3].includes(Number(job.scale))?Number(job.scale):2)+'x.png',mosaic:'_mosaic.png'}[job.target];
  return[{blob,name:suffix?baseOf(job.file.name)+suffix:baseOf(job.file.name)+'.'+job.target}];
}
async function convertPdf(job){
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs';
  const doc=await pdfjs.getDocument({data:await job.file.arrayBuffer()}).promise;
  const results=[];
  for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i);
    let vp=page.getViewport({scale:2});
    const maxW=Math.max(0,Math.round(Number(job.maxWidth)||0));
    if(maxW&&vp.width>maxW)vp=page.getViewport({scale:2*maxW/vp.width});
    const c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
    await page.render({canvasContext:ctx,viewport:vp}).promise;
    const mime=job.target==='jpg'?'image/jpeg':'image/png';
    const blob=await new Promise(r=>c.toBlob(r,mime,Math.max(10,Math.min(100,Number(job.imgQuality)||92))/100));
    results.push({blob,name:`${baseOf(job.file.name)}-${i}.${job.target}`});
    job.progress=i/doc.numPages;notifyProgress(job);
  }
  return results;
}
/* PDF→テキスト抽出 (pdf.js): 全ページのテキストレイヤーを.txtにする。
   スキャン画像だけのPDFはテキストがないためエラーにする（OCRページへ誘導） */
async function convertPdfText(job){
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs';
  const doc=await pdfjs.getDocument({data:await job.file.arrayBuffer()}).promise;
  const pages=[];
  for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i);
    const tc=await page.getTextContent();
    let text='';
    for(const item of tc.items){
      text+=item.str;
      text+=item.hasEOL?'\n':' ';
    }
    pages.push(text.replace(/[ \t]+\n/g,'\n').trim());
    job.progress=i/doc.numPages;notifyProgress(job);
  }
  const all=pages.join('\n\n').trim();
  if(!all)throw new Error('テキストを抽出できませんでした。スキャン画像のPDFはOCR文字起こしをお試しください');
  return[{blob:new Blob([all+'\n'],{type:'text/plain;charset=utf-8'}),name:baseOf(job.file.name)+'.txt'}];
}
/* ===== PDF結合 (pdf-lib) =====
   pdf-lib: Andrew Dillon (MIT) https://github.com/Hopding/pdf-lib
   キュー内のPDFを順番に1つへ結合する。結合対象は target==='merge' のジョブ群で、
   1件だけの場合はキュー内の全PDFを対象にする（セレクター適用時は全件mergeになる）。
   結合された側のジョブは結果なしで完了扱いにし、merged.pdf は先頭ジョブに付ける */
let pdfLibLoaded=false;
async function getPdfLib(){
  if(pdfLibLoaded)return window.PDFLib;
  statusMsg('PDFエンジンを読み込んでいます（初回のみ）…');
  await new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
    sc.onload=resolve;sc.onerror=()=>reject(new Error('PDFエンジンの読み込みに失敗しました'));
    document.head.appendChild(sc);
  });
  pdfLibLoaded=true;
  return window.PDFLib;
}
async function convertPdfMerge(job){
  const group=mergeGroup;
  if(group.length<2)throw new Error('PDF結合にはPDFファイルが2つ以上必要です。もう1つ追加してください');
  const {PDFDocument}=await getPdfLib();
  const merged=await PDFDocument.create();
  for(let i=0;i<group.length;i++){
    const src=await PDFDocument.load(await group[i].file.arrayBuffer(),{ignoreEncryption:true});
    const pages=await merged.copyPages(src,src.getPageIndices());
    for(const p of pages)merged.addPage(p);
    job.progress=(i+1)/group.length*0.9;notifyProgress(job);
  }
  const bytes=await merged.save();
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:'merged.pdf'}];
}
/* PDFページ抽出 (pdf-lib): opts.pages 例 '1-3,5' */
function parsePageRanges(str,total){
  const out=[];
  for(const part of String(str||'').split(',').map(x=>x.trim()).filter(Boolean)){
    const m=part.match(/^(\d+)\s*-\s*(\d+)$/);
    if(m){let a=+m[1],b=+m[2];if(a>b)[a,b]=[b,a];for(let i=a;i<=b;i++)out.push(i);}
    else if(/^\d+$/.test(part))out.push(+part);
    else throw new Error('ページ指定の形式が正しくありません（例: 1-3,5）');
  }
  const pages=[...new Set(out)].filter(p=>p>=1&&p<=total);
  if(!pages.length)throw new Error('抽出できるページがありません（全'+total+'ページ）');
  return pages;
}
async function convertPdfExtract(job){
  const {PDFDocument}=await getPdfLib();
  const src=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const pages=parsePageRanges(job.pages,src.getPageCount());
  const out=await PDFDocument.create();
  const copied=await out.copyPages(src,pages.map(p=>p-1));
  for(const p of copied)out.addPage(p);
  const bytes=await out.save();
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_extracted.pdf'}];
}

/* PDF圧縮 (pdf-lib): メタデータ除去＋オブジェクトストリーム圧縮で再保存する。
   画像の再圧縮は行わないため、削減率はPDFの作りによる（表示側で削減率を出す） */
/* PDFに透かし文字 (pdf-lib): 全ページに斜め・半透明のテキストを重ねる。
   日本語等を含む場合は Google Fonts の Noto Sans JP（SIL OFL 1.1）を
   text= サブセット（数KB）で取得し、@pdf-lib/fontkit（MIT）で埋め込む。
   このとき透かし文字だけが Google Fonts API に送信される（PDF自体は送信されない）。
   英数字のみの場合は標準フォント(Helvetica)を使い、フォント取得は行わない */
let fontkitLoaded=false;
async function getFontkit(){
  if(fontkitLoaded)return window.fontkit;
  await new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js';
    sc.onload=resolve;sc.onerror=()=>reject(new Error('フォントエンジンの読み込みに失敗しました'));
    document.head.appendChild(sc);
  });
  fontkitLoaded=true;
  return window.fontkit;
}
const notoSubsetCache=new Map();
async function fetchNotoSubset(text){
  if(notoSubsetCache.has(text))return notoSubsetCache.get(text);
  statusMsg('日本語フォント（Noto Sans JP）を取得しています…');
  const cssUrl='https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700&text='+encodeURIComponent(text)+'&display=swap';
  const css=await (await fetch(cssUrl)).text();
  const m=css.match(/url\((https:[^)]+)\)/);
  if(!m)throw new Error('日本語フォントの取得に失敗しました');
  const bytes=new Uint8Array(await (await fetch(m[1])).arrayBuffer());
  notoSubsetCache.set(text,bytes);
  return bytes;
}
async function convertPdfWatermark(job){
  const text=String(job.wmText||'CONFIDENTIAL').trim();
  if(!text)throw new Error('透かし文字を入力してください');
  const {PDFDocument,StandardFonts,rgb,degrees}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  let font;
  if(/^[\x20-\x7E]+$/.test(text)){
    font=await doc.embedFont(StandardFonts.HelveticaBold);
  }else{
    try{
      const fontkit=await getFontkit();
      doc.registerFontkit(fontkit);
      font=await doc.embedFont(await fetchNotoSubset(text),{subset:true});
    }catch(e){
      throw new Error('日本語フォントの取得に失敗しました。通信環境を確認するか、英数字の透かし文字（例: CONFIDENTIAL）をお試しください');
    }
  }
  const opacity=Math.max(0.05,Math.min(0.6,Number(job.wmOpacity)||0.2));
  const color={gray:rgb(0.35,0.35,0.35),red:rgb(0.85,0.15,0.15),blue:rgb(0.1,0.3,0.85)}[job.wmColor]||rgb(0.35,0.35,0.35);
  const pages=doc.getPages();
  for(let i=0;i<pages.length;i++){
    const page=pages[i],{width,height}=page.getSize();
    // 斜め配置でページ内に収まる文字サイズにする
    let size=100;
    const tw=font.widthOfTextAtSize(text,size);
    size=Math.max(18,Math.min(160,size*(Math.hypot(width,height)*0.62)/tw));
    const w2=font.widthOfTextAtSize(text,size),h2=size*0.72;
    const rad=-30*Math.PI/180;
    // 回転後の中心がページ中心に来るよう描画原点を補正する
    const cx=width/2,cy=height/2;
    const ox=cx-(w2/2*Math.cos(rad)-h2/2*Math.sin(rad));
    const oy=cy-(w2/2*Math.sin(rad)+h2/2*Math.cos(rad));
    page.drawText(text,{x:ox,y:oy,size,font,color,opacity,rotate:degrees(-30)});
    job.progress=(i+1)/pages.length*0.9;notifyProgress(job);
  }
  const bytes=await doc.save({useObjectStreams:true});
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_watermark.pdf'}];
}
/* PDFに署名・手書き文字入れ (pdf-lib): 手書きcanvasのPNGを最終ページに貼る */
async function convertPdfSign(job){
  if(!job.signImage)throw new Error('署名を書いてください');
  const {PDFDocument}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const pngBytes=Uint8Array.from(atob(String(job.signImage).split(',')[1]||''),c=>c.charCodeAt(0));
  const img=await doc.embedPng(pngBytes);
  const pages=doc.getPages();
  const page=pages[pages.length-1],{width,height}=page.getSize();
  const rel={small:0.22,medium:0.32,large:0.45}[job.signSize]||0.32;
  const dw=width*rel,dh=dw*img.height/img.width;
  const margin=36;
  const x=job.signPos==='bottom-left'?margin:job.signPos==='bottom-center'?(width-dw)/2:width-dw-margin;
  page.drawImage(img,{x,y:margin,width:dw,height:dh});
  const bytes=await doc.save({useObjectStreams:true});
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_signed.pdf'}];
}

/* PDFにページ番号 (pdf-lib): 位置・開始番号・書式を指定して全ページに番号を描く */
async function convertPdfPageNum(job){
  const {PDFDocument,StandardFonts,rgb}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const font=await doc.embedFont(StandardFonts.Helvetica);
  const pages=doc.getPages();
  const start=Math.max(0,Math.min(100000,Math.round(Number(job.pageNumStart)||1)));
  const pos=job.pageNumPos||'bottom-center';
  const fmt=job.pageNumFormat||'n';
  const total=start+pages.length-1;
  pages.forEach((page,i)=>{
    const num=start+i;
    const text=fmt==='n-total'?num+' / '+total:fmt==='dash'?'- '+num+' -':String(num);
    const size=11,tw=font.widthOfTextAtSize(text,size);
    const {width,height}=page.getSize();
    const x=pos.endsWith('left')?36:pos.endsWith('right')?width-36-tw:(width-tw)/2;
    const y=pos.startsWith('top')?height-30:24;
    page.drawText(text,{x,y,size,font,color:rgb(0.35,0.38,0.42)});
  });
  const bytes=await doc.save();
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_pagenum.pdf'}];
}

async function convertPdfCompress(job){
  const {PDFDocument}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  doc.setTitle('');doc.setAuthor('');doc.setSubject('');doc.setKeywords([]);
  doc.setProducer('');doc.setCreator('');
  const bytes=await doc.save({useObjectStreams:true});
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_compressed.pdf'}];
}
async function extractZip(job){
  const zip=await JSZip.loadAsync(job.file);
  const results=[];
  for(const [path,entry] of Object.entries(zip.files)){
    if(entry.dir)continue;
    results.push({blob:await entry.async('blob'),name:path.split('/').pop(),path});
  }
  if(!results.length)throw new Error('ZIPの中身が空です');
  return results;
}

/* ===== 背景透過 (@imgly/background-removal) =====
   @imgly/background-removal: IMG.LY (AGPL-3.0) https://github.com/imgly/background-removal-js
   モデル(ISNet)は staticimgly.com から配信され、推論はブラウザ内(ONNX Runtime Web)で実行される */
/* 単色透過: 四隅の色を背景色として検出し、近似色を透明化する（QR・ロゴ・イラスト向け）。
   距離に応じてアルファをなだらかにし、縁のアンチエイリアス色は背景色の混ざりを除去する */
async function bgSolidBlob(job){
  const bmp=await loadBitmap(job.file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(bmp,0,0,w,h);
  const img=ctx.getImageData(0,0,w,h),d=img.data;
  // 四隅のパッチから背景色を検出（チャンネルごとの中央値で外れ値に強く）
  const s=Math.max(1,Math.min(6,w,h)),samples=[[],[],[]];
  for(const [ox,oy] of [[0,0],[w-s,0],[0,h-s],[w-s,h-s]])
    for(let y=oy;y<oy+s;y++)for(let x=ox;x<ox+s;x++){
      const i=(y*w+x)*4;
      if(d[i+3]>200)for(let ch=0;ch<3;ch++)samples[ch].push(d[i+ch]);
    }
  const median=a=>{a.sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:255};
  const bg=[median(samples[0]),median(samples[1]),median(samples[2])];
  const tol=Math.max(0,Math.min(160,Number(job.bgTolerance)||32));
  const feather=48; // 許容誤差からこの距離までなだらかに不透明へ
  for(let i=0;i<d.length;i+=4){
    const a0=d[i+3]/255;
    if(a0===0)continue;
    const dr=d[i]-bg[0],dg=d[i+1]-bg[1],db=d[i+2]-bg[2];
    const dist=Math.sqrt(dr*dr+dg*dg+db*db);
    let a=Math.max(0,Math.min(1,(dist-tol)/feather));
    a=a*a*(3-2*a); // smoothstepで縁を自然に
    if(a>0&&a<1){
      // 背景色とのブレンドを除去して元の前景色に戻す（縁の色にじみ防止）
      for(let ch=0;ch<3;ch++)d[i+ch]=Math.max(0,Math.min(255,(d[i+ch]-(1-a)*bg[ch])/a));
    }
    d[i+3]=Math.round(255*a*a0);
  }
  ctx.putImageData(img,0,0);
  return new Promise(r=>c.toBlob(r,'image/png'));
}
/* くっきりモード: AIの柔らかいアルファをSカーブで締める（半透明ゴースト除去）。
   64以下は完全透明、192以上は完全不透明。細い部分が欠ける場合がある */
async function bgSharpBlob(blob){
  const bmp=await createImageBitmap(blob);
  const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(bmp,0,0);
  const img=ctx.getImageData(0,0,c.width,c.height),d=img.data;
  for(let i=3;i<d.length;i+=4){
    const a=d[i];
    if(a<=64)d[i]=0;
    else if(a>=192)d[i]=255;
    else{const t=(a-64)/128;d[i]=Math.round(255*t*t*(3-2*t))}
  }
  ctx.putImageData(img,0,0);
  return new Promise(r=>c.toBlob(r,'image/png'));
}
async function convertBgRemove(job){
  if(job.bgMode!=='solid'&&job.bgModel==='ormbg')return convertBgOrmbg(job);
  if(job.bgMode==='solid'){
    const out=await bgSolidBlob(job);
    return[{blob:out,name:baseOf(job.file.name)+'_transparent.png'}];
  }
  statusMsg('背景透過モデルを読み込んでいます（初回のみ、'+(job.bgModel==='medium'?'約84MB':'数十MB')+'）…');
  const {removeBackground}=await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm');
  // HEIC等はPNGに直してから渡す
  let blob=job.file;
  if(['heic','heif','svg','avif'].includes(job.ext)){
    const bmp=await loadBitmap(job.file);
    const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
    c.getContext('2d').drawImage(bmp,0,0);
    blob=await new Promise(r=>c.toBlob(r,'image/png'));
  }
  const out=await removeBackground(blob,{
    model:job.bgModel==='medium'?'medium':'small',
    output:{format:'image/png'},
    progress:(key,current,total)=>{
      if(total>0){job.progress=Math.min(0.95,current/total);notifyProgress(job)}
    },
  });
  const finalOut=job.bgSharp?await bgSharpBlob(out):out;
  return[{blob:finalOut,name:baseOf(job.file.name)+'_transparent.png'}];
}

/* ===== OCR 文字起こし (Tesseract.js) =====
   Tesseract.js: naptha/tesseract.js (Apache-2.0) https://github.com/naptha/tesseract.js
   日本語+英語モデルをCDNから読み込み、認識はブラウザ内(WASM)で実行される */
let tesseractWorker=null;
async function getTesseract(job){
  if(tesseractWorker)return tesseractWorker;
  statusMsg('OCRエンジンを読み込んでいます（初回のみ）…');
  await new Promise((resolve,reject)=>{
    const sc=document.createElement('script');
    sc.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    sc.onload=resolve;sc.onerror=()=>reject(new Error('OCRエンジンの読み込みに失敗しました'));
    document.head.appendChild(sc);
  });
  tesseractWorker=await Tesseract.createWorker('jpn+eng',1,{
    logger:m=>{
      if(job&&typeof m.progress==='number'){job.progress=m.progress*0.9;notifyProgress(job)}
    },
  });
  return tesseractWorker;
}
async function convertOcr(job){
  const worker=await getTesseract(job);
  let blob=job.file;
  if(['heic','heif','svg','avif'].includes(job.ext)){
    const bmp=await loadBitmap(job.file);
    const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
    c.getContext('2d').drawImage(bmp,0,0);
    blob=await new Promise(r=>c.toBlob(r,'image/png'));
  }
  const {data}=await worker.recognize(blob);
  const text=(data.text||'').trim();
  if(!text)throw new Error('文字を読み取れませんでした');
  return[{blob:new Blob([text+'\n'],{type:'text/plain;charset=utf-8'}),name:baseOf(job.file.name)+'.txt'}];
}

const cpStatus=m=>statusMsg(m);
const cpProgress=job=>notifyProgress(job);

/* ===== Transformers.js 共通（文字起こし Whisper / 背景透過 ormbg） =====
   Transformers.js: Hugging Face (Apache-2.0) https://github.com/huggingface/transformers.js
   Whisperモデル: OpenAI Whisper (MIT) のONNX変換版 onnx-community/whisper-tiny・base (Apache-2.0表記)
   ormbgモデル: onnx-community/ormbg-ONNX (Apache-2.0、IS-Net系)
   モデルは初回のみCDN/Hugging Faceから取得され、推論はブラウザ内で実行される。ファイル内容は送信されない */
let transformersLib=null;
async function getTransformers(){
  if(transformersLib)return transformersLib;
  transformersLib=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js');
  try{
    transformersLib.env.allowLocalModels=false;
    if(transformersLib.env.backends&&transformersLib.env.backends.onnx&&transformersLib.env.backends.onnx.wasm)
      transformersLib.env.backends.onnx.wasm.wasmPaths='https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/';
  }catch(e){}
  return transformersLib;
}
function modelProgress(job,label){
  return p=>{
    if(p&&p.status==='progress'&&p.total>0){
      job.progress=Math.min(0.6,(p.loaded/p.total)*0.6);cpProgress(job);
      cpStatus(label+'を読み込んでいます（初回のみ）… '+Math.round(p.loaded/p.total*100)+'%');
    }
  };
}

/* ===== 自動顔モザイク (MediaPipe FaceDetector) =====
   MediaPipe Tasks Vision: Google (Apache-2.0) https://github.com/google-ai-edge/mediapipe
   顔検出モデル BlazeFace short range (Apache-2.0)。検出はブラウザ内で実行され、写真は送信されない */
let faceDetector=null;
async function getFaceDetector(){
  if(faceDetector)return faceDetector;
  cpStatus('顔検出モデルを読み込んでいます（初回のみ）…');
  const vision=await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
  const fileset=await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
  faceDetector=await vision.FaceDetector.createFromOptions(fileset,{
    baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite'},
    runningMode:'IMAGE',minDetectionConfidence:0.5,
  });
  return faceDetector;
}
/* 戻り値: [{x,y,w,h}] 画像サイズに対する割合（0〜1）。少し広げて返す */
async function detectFaces(file){
  const bmp=await loadBitmap(file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const det=await getFaceDetector();
  const res=det.detect(bmp);
  const boxes=[];
  for(const d of (res.detections||[])){
    const b=d.boundingBox;if(!b)continue;
    const pad=0.18;
    let x=(b.originX-b.width*pad)/w,y=(b.originY-b.height*pad)/h;
    let bw=(b.width*(1+pad*2))/w,bh=(b.height*(1+pad*2))/h;
    x=Math.max(0,x);y=Math.max(0,y);
    bw=Math.min(1-x,bw);bh=Math.min(1-y,bh);
    if(bw>0.01&&bh>0.01)boxes.push({x,y,w:bw,h:bh});
  }
  return boxes;
}
/* boxes: [{x,y,w,h}] 割合指定。mode: mosaic/blur/black、strength: small/medium/large */
async function mosaicFacesBlob(file,boxes,mode,strength){
  const bmp=await loadBitmap(file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d');
  ctx.drawImage(bmp,0,0,w,h);
  const rel={small:0.06,medium:0.12,large:0.22}[strength]||0.12;
  for(const b of boxes){
    const x=Math.round(b.x*w),y=Math.round(b.y*h);
    const bw=Math.max(2,Math.round(b.w*w)),bh=Math.max(2,Math.round(b.h*h));
    if(mode==='black'){
      ctx.fillStyle='#000';ctx.fillRect(x,y,bw,bh);
    }else if(mode==='blur'){
      const r=Math.max(6,Math.round(Math.min(bw,bh)*rel*1.6));
      ctx.save();ctx.beginPath();ctx.rect(x,y,bw,bh);ctx.clip();
      ctx.filter='blur('+r+'px)';
      ctx.drawImage(bmp,x-r*2,y-r*2,bw+r*4,bh+r*4,x-r*2,y-r*2,bw+r*4,bh+r*4);
      ctx.restore();ctx.filter='none';
    }else{
      const block=Math.max(4,Math.round(Math.min(bw,bh)*rel));
      const tw=Math.max(1,Math.ceil(bw/block)),th=Math.max(1,Math.ceil(bh/block));
      const tc=document.createElement('canvas');tc.width=tw;tc.height=th;
      tc.getContext('2d').drawImage(bmp,x,y,bw,bh,0,0,tw,th);
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(tc,0,0,tw,th,x,y,bw,bh);
      ctx.imageSmoothingEnabled=true;
    }
  }
  return new Promise(r=>c.toBlob(r,'image/png'));
}
async function convertFaceMosaic(job){
  const boxes=(job.faceBoxes&&job.faceBoxes.length)?job.faceBoxes:await detectFaces(job.file);
  if(!boxes.length)throw new Error('顔が検出できませんでした。横顔・小さい顔・暗い写真では検出できないことがあります。専用ページでは手動で範囲を追加できます');
  cpStatus(boxes.length+'件の顔にモザイクをかけています…');
  const blob=await mosaicFacesBlob(job.file,boxes,job.faceMode||'mosaic',job.faceStrength||'medium');
  job.progress=1;cpProgress(job);
  return[{blob,name:baseOf(job.file.name)+'_face-mosaic.png'}];
}

/* ===== 音声・動画の文字起こし (Whisper / Transformers.js) ===== */
const asrPipelines={};
async function getAsr(job){
  const model=job.asrModel==='tiny'?'onnx-community/whisper-tiny':'onnx-community/whisper-base';
  if(asrPipelines[model])return asrPipelines[model];
  const {pipeline}=await getTransformers();
  cpStatus('文字起こしモデルを読み込んでいます（初回のみ、'+(job.asrModel==='tiny'?'約42MB':'約76MB')+'）…');
  asrPipelines[model]=await pipeline('automatic-speech-recognition',model,{
    dtype:'q8',progress_callback:modelProgress(job,'文字起こしモデル'),
  });
  return asrPipelines[model];
}
async function decodeAudio16k(file){
  const buf=await file.arrayBuffer();
  const AC=window.AudioContext||window.webkitAudioContext;
  if(!AC)throw new Error('このブラウザは音声の読み込みに対応していません');
  const ac=new AC();
  let decoded;
  try{decoded=await ac.decodeAudioData(buf)}
  catch(e){throw new Error('音声を読み取れませんでした。MP3・WAV・M4A・MP4など、ブラウザで再生できる形式をお試しください')}
  finally{ac.close&&ac.close()}
  const len=Math.max(1,Math.ceil(decoded.duration*16000));
  const off=new OfflineAudioContext(1,len,16000);
  const src=off.createBufferSource();src.buffer=decoded;src.connect(off.destination);src.start();
  const rendered=await off.startRendering();
  return rendered.getChannelData(0);
}
function srtTime(sec){
  if(!isFinite(sec)||sec==null)sec=0;
  const ms=Math.round((sec%1)*1000),s=Math.floor(sec)%60,m=Math.floor(sec/60)%60,h=Math.floor(sec/3600);
  const p=(n,l)=>String(n).padStart(l,'0');
  return p(h,2)+':'+p(m,2)+':'+p(s,2)+','+p(ms,3);
}
async function convertTranscribe(job){
  const audio=await decodeAudio16k(job.file);
  if(audio.length/16000>3600)throw new Error('1時間を超える音声は処理が重すぎるため対応していません。分割してからお試しください');
  const asr=await getAsr(job);
  cpStatus('文字起こし中です。音声の長さによって数分かかることがあります…');
  job.progress=0.65;cpProgress(job);
  const opts={task:'transcribe',return_timestamps:true,chunk_length_s:30,stride_length_s:5};
  if(job.asrLang&&job.asrLang!=='auto')opts.language=job.asrLang;
  const out=await asr(audio,opts);
  const text=(out.text||'').trim();
  if(!text)throw new Error('音声を文字起こしできませんでした。無音や雑音が多い場合は認識できないことがあります');
  const chunks=(out.chunks||[]).filter(ch=>(ch.text||'').trim());
  let srt='';
  chunks.forEach((ch,i)=>{
    const st=ch.timestamp?ch.timestamp[0]:0;
    let en=ch.timestamp?ch.timestamp[1]:null;
    if(en==null)en=(chunks[i+1]&&chunks[i+1].timestamp)?chunks[i+1].timestamp[0]:st+2;
    srt+=(i+1)+'\n'+srtTime(st)+' --> '+srtTime(en)+'\n'+ch.text.trim()+'\n\n';
  });
  job.progress=1;cpProgress(job);
  const results=[{blob:new Blob([text+'\n'],{type:'text/plain;charset=utf-8'}),name:baseOf(job.file.name)+'_文字起こし.txt'}];
  if(srt)results.push({blob:new Blob([srt],{type:'text/plain;charset=utf-8'}),name:baseOf(job.file.name)+'_字幕.srt'});
  return results;
}

/* ===== 背景透過 ormbg (Transformers.js) ===== */
let ormbgPipeline=null;
async function convertBgOrmbg(job){
  const {pipeline,RawImage}=await getTransformers();
  if(!ormbgPipeline){
    cpStatus('背景透過モデル（ormbg）を読み込んでいます（初回のみ、約44MB）…');
    ormbgPipeline=await pipeline('background-removal','onnx-community/ormbg-ONNX',{
      dtype:'q8',progress_callback:modelProgress(job,'背景透過モデル（ormbg）'),
    });
  }
  let blob=job.file;
  if(['heic','heif','svg','avif'].includes(job.ext)){
    const bmp=await loadBitmap(job.file);
    const c=document.createElement('canvas');c.width=bmp.width||bmp.naturalWidth;c.height=bmp.height||bmp.naturalHeight;
    c.getContext('2d').drawImage(bmp,0,0);
    blob=await new Promise(r=>c.toBlob(r,'image/png'));
  }
  cpStatus('背景を切り抜いています…');
  const url=URL.createObjectURL(blob);
  try{
    const img=await RawImage.read(url);
    const out=await ormbgPipeline(img);
    const res=Array.isArray(out)?out[0]:out;
    const c=document.createElement('canvas');c.width=res.width;c.height=res.height;
    const ctx=c.getContext('2d');
    const id=ctx.createImageData(res.width,res.height);
    if(res.channels===4)id.data.set(res.data);
    else for(let i=0,j=0;i<res.data.length;i+=res.channels,j+=4){
      id.data[j]=res.data[i];id.data[j+1]=res.data[i+1]||res.data[i];id.data[j+2]=res.data[i+2]||res.data[i];id.data[j+3]=255;
    }
    ctx.putImageData(id,0,0);
    let png=await new Promise(r=>c.toBlob(r,'image/png'));
    if(job.bgSharp)png=await bgSharpBlob(png);
    job.progress=1;cpProgress(job);
    return[{blob:png,name:baseOf(job.file.name)+'_transparent.png'}];
  }finally{URL.revokeObjectURL(url)}
}


function cpGroupFiles(job,target,cat){return mergeGroup}
/* ===== バッチ1追加機能 =====
   色調補正・画像分割・コラージュ・ビネット/ぼかし背景・サムネイル作成・
   無音カット・波形画像・字幕焼き付け・動画逆再生・PDF分割・PDFメタデータ編集。
   すべてブラウザ内処理で、新規ライブラリは使わない（既存のffmpeg.wasm/pdf-lib/JSZipのみ） */
function cpClamp(v,lo,hi,def){const n=Number(v);return isFinite(n)?Math.max(lo,Math.min(hi,n)):def}
function cpCanvasBlob(c,mime,q){return new Promise(r=>c.toBlob(r,mime,q))}

/* 色調補正: 明るさ・コントラスト・彩度（%）＋色温度（-100〜100、正=暖色） */
async function convertImgAdjust(job){
  const bmp=await loadBitmap(job.file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  const br=cpClamp(job.adjBrightness,0,300,100),ct=cpClamp(job.adjContrast,0,300,100),sa=cpClamp(job.adjSaturate,0,300,100);
  ctx.filter=`brightness(${br}%) contrast(${ct}%) saturate(${sa}%)`;
  ctx.drawImage(bmp,0,0,w,h);
  ctx.filter='none';
  const temp=cpClamp(job.adjTemp,-100,100,0);
  if(temp!==0){
    const img=ctx.getImageData(0,0,w,h),d=img.data,t=temp/100;
    for(let i=0;i<d.length;i+=4){
      d[i]=Math.max(0,Math.min(255,d[i]*(1+0.25*t)));
      d[i+2]=Math.max(0,Math.min(255,d[i+2]*(1-0.25*t)));
    }
    ctx.putImageData(img,0,0);
  }
  const blob=await cpCanvasBlob(c,'image/png');
  if(!blob)throw new Error('変換に失敗しました');
  return[{blob,name:baseOf(job.file.name)+'_adjusted.png'}];
}

/* 画像分割: 縦横グリッドに分割して連番PNG（結果複数、ZIP保存可） */
async function convertImgSplit(job){
  const bmp=await loadBitmap(job.file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const cols=Math.round(cpClamp(job.splitCols,1,10,3)),rows=Math.round(cpClamp(job.splitRows,1,10,3));
  if(cols*rows<2)throw new Error('縦・横のどちらかは2以上にしてください');
  const results=[];
  for(let r=0;r<rows;r++)for(let col=0;col<cols;col++){
    const sx=Math.round(w*col/cols),sy=Math.round(h*r/rows);
    const sw=Math.round(w*(col+1)/cols)-sx,sh=Math.round(h*(r+1)/rows)-sy;
    const c=document.createElement('canvas');c.width=sw;c.height=sh;
    c.getContext('2d').drawImage(bmp,sx,sy,sw,sh,0,0,sw,sh);
    const blob=await cpCanvasBlob(c,'image/png');
    results.push({blob,name:`${baseOf(job.file.name)}_r${r+1}c${col+1}.png`});
    job.progress=results.length/(rows*cols);cpProgress(job);
  }
  return results;
}

/* コラージュ: 複数画像をグリッド配置（列数・間隔・背景色）。各セルは正方形に中央クロップ */
async function convertCollage(job){
  const group=cpGroupFiles(job,'collage','image');
  if(group.length<2)throw new Error('コラージュには画像が2枚以上必要です。もう1枚追加してください');
  const cols=Math.round(cpClamp(job.collageCols,1,6,Math.ceil(Math.sqrt(group.length))));
  const gap=Math.round(cpClamp(job.collageGap,0,100,10));
  const bg=/^#[0-9a-f]{6}$/i.test(job.collageBg||'')?job.collageBg:'#ffffff';
  const cell=600;
  const rows=Math.ceil(group.length/cols);
  const W=cols*cell+gap*(cols+1),H=rows*cell+gap*(rows+1);
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d');ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  for(let i=0;i<group.length;i++){
    const bmp=await loadBitmap(group[i].file);
    const bw=bmp.width||bmp.naturalWidth,bh=bmp.height||bmp.naturalHeight;
    const s=Math.min(bw,bh),sx=(bw-s)/2,sy=(bh-s)/2;
    const dx=gap+(i%cols)*(cell+gap),dy=gap+Math.floor(i/cols)*(cell+gap);
    ctx.drawImage(bmp,sx,sy,s,s,dx,dy,cell,cell);
    job.progress=(i+1)/group.length;cpProgress(job);
  }
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:'collage.png'}];
}

/* ビネット / ぼかし背景正方形化 */
async function convertVignette(job){
  const bmp=await loadBitmap(job.file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  if(job.vigMode==='squareblur'){
    const s=Math.max(w,h);
    const c=document.createElement('canvas');c.width=s;c.height=s;
    const ctx=c.getContext('2d');
    const sc=Math.max(s/w,s/h)*1.15,dw=w*sc,dh=h*sc;
    ctx.filter=`blur(${Math.max(12,Math.round(s*0.03))}px) brightness(0.92)`;
    ctx.drawImage(bmp,(s-dw)/2,(s-dh)/2,dw,dh);
    ctx.filter='none';
    ctx.drawImage(bmp,(s-w)/2,(s-h)/2,w,h);
    const blob=await cpCanvasBlob(c,'image/png');
    return[{blob,name:baseOf(job.file.name)+'_square.png'}];
  }
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d');
  ctx.drawImage(bmp,0,0,w,h);
  const strength=cpClamp(job.vigStrength,0,100,55)/100;
  const r=Math.hypot(w,h)/2;
  const g=ctx.createRadialGradient(w/2,h/2,r*0.45,w/2,h/2,r);
  g.addColorStop(0,'rgba(0,0,0,0)');
  g.addColorStop(1,`rgba(0,0,0,${(0.85*strength).toFixed(3)})`);
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:baseOf(job.file.name)+'_vignette.png'}];
}

/* サムネイル作成: 背景画像（任意）＋大きな文字。YouTube 1280×720等のプリセット */
async function convertThumbnail(job){
  const sizes={'1280x720':[1280,720],'1080x1080':[1080,1080],'1080x1350':[1080,1350],'1200x630':[1200,630]};
  const [W,H]=sizes[job.thumbSize]||[1280,720];
  const text=String(job.thumbText||'').trim();
  if(!text)throw new Error('サムネイルの文字を入力してください');
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d');
  const bgc=/^#[0-9a-f]{6}$/i.test(job.thumbBg||'')?job.thumbBg:'#2563eb';
  ctx.fillStyle=bgc;ctx.fillRect(0,0,W,H);
  if(job.file&&job.file.size>0){
    const bmp=await loadBitmap(job.file);
    const bw=bmp.width||bmp.naturalWidth,bh=bmp.height||bmp.naturalHeight;
    const sc=Math.max(W/bw,H/bh),dw=bw*sc,dh=bh*sc;
    ctx.drawImage(bmp,(W-dw)/2,(H-dh)/2,dw,dh);
    ctx.fillStyle=`rgba(0,0,0,${(cpClamp(job.thumbDim,0,90,35)/100).toFixed(2)})`;
    ctx.fillRect(0,0,W,H);
  }
  const lines=text.split(/\r?\n/).slice(0,4);
  const fs=Math.round(cpClamp(job.thumbFont,24,300,110));
  ctx.font=`800 ${fs}px "Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif`;
  ctx.textAlign='center';ctx.textBaseline='middle';
  const lh=fs*1.25,total=lh*lines.length;
  const cy=job.thumbPos==='top'?lh*lines.length/2+40:job.thumbPos==='bottom'?H-lh*lines.length/2-40:H/2;
  lines.forEach((ln,i)=>{
    const y=cy-total/2+lh*(i+0.5);
    ctx.lineWidth=Math.max(4,fs/7);ctx.lineJoin='round';
    ctx.strokeStyle='rgba(0,0,0,0.85)';
    ctx.strokeText(ln,W/2,y,W*0.94);
    ctx.fillStyle=/^#[0-9a-f]{6}$/i.test(job.thumbColor||'')?job.thumbColor:'#ffffff';
    ctx.fillText(ln,W/2,y,W*0.94);
  });
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:'thumbnail.png'}];
}

/* ffmpeg共通: 1入力→1出力の単純変換 */
async function cpFfmpegSimple(job,args,outName,mime,outFileName,extraFiles){
  const ff=await getFFmpeg(p=>{job.progress=p;cpProgress(job)});
  const {fetchFile}=await import('https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js');
  const inName='in.'+job.ext;
  await ff.writeFile(inName,await fetchFile(job.file));
  const written=[inName];
  if(extraFiles)for(const ef of extraFiles){await ff.writeFile(ef.name,ef.data);written.push(ef.name)}
  const code=await ff.exec(args(inName,outName));
  if(code!==0){for(const f of written)try{await ff.deleteFile(f)}catch(e){}throw new Error('変換に失敗しました。形式や設定を確認してください')}
  const data=await ff.readFile(outName);
  for(const f of[...written,outName])try{await ff.deleteFile(f)}catch(e){}
  return[{blob:new Blob([data.buffer],{type:mime}),name:outFileName}];
}

/* 無音カット: silenceremoveで無音区間を除去してMP3出力（動画は音声抽出） */
async function convertSilence(job){
  const th=cpClamp(job.silenceDb,-60,-10,-40);
  const br=['128','192','320'].includes(String(job.bitrate))?String(job.bitrate):'192';
  const af=`silenceremove=start_periods=1:start_threshold=${th}dB:start_silence=0.1:stop_periods=-1:stop_threshold=${th}dB:stop_silence=0.3`;
  return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vn','-af',af,'-b:a',br+'k',o],'out.mp3','audio/mpeg',baseOf(job.file.name)+'_nosilence.mp3');
}

/* 波形画像生成: showwavespicで波形PNG */
async function convertWaveform(job){
  const sizes={'1280x360':[1280,360],'1920x540':[1920,540],'800x240':[800,240]};
  const [W,H]=sizes[job.waveSize]||[1280,360];
  const color=/^#[0-9a-f]{6}$/i.test(job.waveColor||'')?job.waveColor.slice(1):'2563eb';
  const bg=/^#[0-9a-f]{6}$/i.test(job.waveBg||'')?job.waveBg.slice(1):'ffffff';
  return cpFfmpegSimple(job,(i,o)=>['-i',i,'-filter_complex',`[0:a]aformat=channel_layouts=mono,showwavespic=s=${W}x${H}:colors=0x${color}[fg];color=c=0x${bg}:s=${W}x${H}[bg];[bg][fg]overlay=format=auto`,'-frames:v','1',o],'out.png','image/png',baseOf(job.file.name)+'_waveform.png');
}

/* 動画逆再生: reverse＋areverse（音声なし動画は無音で再試行） */
/* ===== バッチ5: 油絵・水彩風 / グリッチ / ブーメラン / 8Dオーディオ ===== */
async function convertOil(job){
  const bmp=await loadBitmap(job.file);
  let w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const sc=Math.min(1,1000/Math.max(w,h));w=Math.max(2,Math.round(w*sc));h=Math.max(2,Math.round(h*sc));
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  const mode=job.oilMode==='watercolor'?'watercolor':'oil';
  const strength=cpClamp(job.oilStrength,1,10,5);
  if(mode==='watercolor'){
    ctx.filter='saturate(1.25) contrast(1.05) brightness(1.04) blur('+(1+strength*0.35)+'px)';
    ctx.drawImage(bmp,-4,-4,w+8,h+8);
    ctx.filter='none';
    const img=ctx.getImageData(0,0,w,h),d=img.data,levels=14;
    for(let i=0;i<d.length;i+=4){
      for(let ch=0;ch<3;ch++){
        const v=d[i+ch]/255;
        d[i+ch]=Math.round(Math.round(v*(levels-1))/(levels-1)*255*0.82+v*255*0.18);
      }
      const grain=(Math.random()-0.5)*10;
      d[i]+=grain;d[i+1]+=grain;d[i+2]+=grain;
    }
    ctx.putImageData(img,0,0);
  }else{
    ctx.filter='saturate(1.35) contrast(1.12)';
    ctx.drawImage(bmp,0,0,w,h);
    ctx.filter='none';
    // 簡易Kuwaharaフィルタ（積分画像で4象限の平均・分散を高速計算）
    const src=ctx.getImageData(0,0,w,h),d=src.data;
    const r=Math.max(2,Math.round(2+strength*0.7));
    const W=w+1;
    const sum=[new Float64Array(W*(h+1)),new Float64Array(W*(h+1)),new Float64Array(W*(h+1))];
    const sq=new Float64Array(W*(h+1));
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=(y*w+x)*4,ii=(y+1)*W+(x+1);
      const lum=0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2];
      for(let ch=0;ch<3;ch++)sum[ch][ii]=d[i+ch]+sum[ch][ii-1]+sum[ch][ii-W]-sum[ch][ii-W-1];
      sq[ii]=lum*lum+sq[ii-1]+sq[ii-W]-sq[ii-W-1];
    }
    const rect=(arr,x0,y0,x1,y1)=>arr[y1*W+x1]-arr[y0*W+x1]-arr[y1*W+x0]+arr[y0*W+x0];
    const out=ctx.createImageData(w,h),o=out.data;
    const quads=[[0,0],[1,0],[0,1],[1,1]];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      let best=null,bestVar=Infinity;
      for(const [qx,qy] of quads){
        const x0=Math.max(0,qx?x:x-r),x1=Math.min(w,(qx?x+r:x)+1);
        const y0=Math.max(0,qy?y:y-r),y1=Math.min(h,(qy?y+r:y)+1);
        const n=(x1-x0)*(y1-y0);if(!n)continue;
        const meanLum=(0.2126*rect(sum[0],x0,y0,x1,y1)+0.7152*rect(sum[1],x0,y0,x1,y1)+0.0722*rect(sum[2],x0,y0,x1,y1))/n;
        const variance=rect(sq,x0,y0,x1,y1)/n-meanLum*meanLum;
        if(variance<bestVar){bestVar=variance;best=[rect(sum[0],x0,y0,x1,y1)/n,rect(sum[1],x0,y0,x1,y1)/n,rect(sum[2],x0,y0,x1,y1)/n];}
      }
      const i=(y*w+x)*4;
      o[i]=best[0];o[i+1]=best[1];o[i+2]=best[2];o[i+3]=d[i+3];
    }
    ctx.putImageData(out,0,0);
  }
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:baseOf(job.file.name)+(mode==='watercolor'?'_watercolor.png':'_oil.png')}];
}
async function convertGlitch(job){
  const bmp=await loadBitmap(job.file);
  let w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const sc=Math.min(1,2000/Math.max(w,h));w=Math.max(2,Math.round(w*sc));h=Math.max(2,Math.round(h*sc));
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(bmp,0,0,w,h);
  const amt=cpClamp(job.glitchAmt,1,10,5);
  const src=ctx.getImageData(0,0,w,h),d=src.data;
  const out=ctx.createImageData(w,h),o=out.data;
  const shift=Math.max(1,Math.round(w*0.004*amt));
  // 行バンドごとの横ずれ量を決める
  const bandShift=new Int32Array(h);
  let y=0;
  while(y<h){
    const bh=2+Math.floor(Math.random()*Math.max(3,h/40));
    const s=Math.random()<0.45?Math.round((Math.random()-0.5)*2*shift*3):0;
    for(let yy=y;yy<Math.min(h,y+bh);yy++)bandShift[yy]=s;
    y+=bh;
  }
  for(let yy=0;yy<h;yy++)for(let x=0;x<w;x++){
    const i=(yy*w+x)*4,bs=bandShift[yy];
    const xr=Math.max(0,Math.min(w-1,x+bs-shift));
    const xg=Math.max(0,Math.min(w-1,x+bs));
    const xb=Math.max(0,Math.min(w-1,x+bs+shift));
    o[i]=d[(yy*w+xr)*4];
    o[i+1]=d[(yy*w+xg)*4+1];
    o[i+2]=d[(yy*w+xb)*4+2];
    o[i+3]=d[i+3];
    if(Math.random()<0.0015*amt){const n=Math.random()*255;o[i]=n;o[i+1]=n;o[i+2]=n;}
  }
  ctx.putImageData(out,0,0);
  // スキャンライン風の暗い横線と色ブロック
  ctx.fillStyle='rgba(0,0,0,0.16)';
  for(let yy=0;yy<h;yy+=3)ctx.fillRect(0,yy,w,1);
  const blocks=Math.round(amt*1.5);
  for(let b=0;b<blocks;b++){
    ctx.fillStyle=['rgba(255,0,80,0.25)','rgba(0,229,255,0.25)','rgba(255,255,0,0.2)'][b%3];
    ctx.fillRect(Math.random()*w*0.8,Math.random()*h,w*(0.05+Math.random()*0.25),2+Math.random()*8);
  }
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:baseOf(job.file.name)+'_glitch.png'}];
}
async function convertBoomerang(job){
  const fc='[0:v]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p,setpts=PTS-STARTPTS[fv];'
    +'[0:v]reverse,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p,setpts=PTS-STARTPTS[rv];'
    +'[fv][rv]concat=n=2:v=1:a=0[v];'
    +'[0:a]asetpts=PTS-STARTPTS[fa];[0:a]areverse,asetpts=PTS-STARTPTS[ra];[fa][ra]concat=n=2:v=0:a=1[a]';
  try{
    return await cpFfmpegSimple(job,(i,o)=>['-i',i,'-filter_complex',fc,'-map','[v]','-map','[a]','-c:v','libx264','-preset','fast','-crf','23','-c:a','aac','-movflags','+faststart',o],'out.mp4','video/mp4',baseOf(job.file.name)+'_boomerang.mp4');
  }catch(e){
    const fcSilent='[0:v]scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p,setpts=PTS-STARTPTS[fv];'
      +'[0:v]reverse,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p,setpts=PTS-STARTPTS[rv];'
      +'[fv][rv]concat=n=2:v=1:a=0[v]';
    return cpFfmpegSimple(job,(i,o)=>['-i',i,'-filter_complex',fcSilent,'-map','[v]','-an','-c:v','libx264','-preset','fast','-crf','23','-movflags','+faststart',o],'out.mp4','video/mp4',baseOf(job.file.name)+'_boomerang.mp4');
  }
}
async function convertAudio8d(job){
  const sec=[4,8,16].includes(Number(job.panSec))?Number(job.panSec):8;
  const hz=(1/sec).toFixed(4);
  const br=['128','192','320'].includes(String(job.bitrate))?String(job.bitrate):'192';
  const af='aformat=channel_layouts=stereo,apulsator=hz='+hz+':amount=0.9,alimiter=limit=0.95';
  return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vn','-af',af,'-b:a',br+'k',o],'out.mp3','audio/mpeg',baseOf(job.file.name)+'_8d.mp3');
}
async function convertVideoReverse(job){
  try{
    return await cpFfmpegSimple(job,(i,o)=>['-i',i,'-vf','reverse,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-af','areverse','-c:v','libx264','-preset','fast','-crf','23','-c:a','aac','-movflags','+faststart',o],'out.mp4','video/mp4',baseOf(job.file.name)+'_reversed.mp4');
  }catch(e){
    return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vf','reverse,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-an','-c:v','libx264','-preset','fast','-crf','23','-movflags','+faststart',o],'out.mp4','video/mp4',baseOf(job.file.name)+'_reversed.mp4');
  }
}

/* 字幕焼き付け: SRTをASSに変換してsubtitlesフィルタで焼き込む。
   ffmpeg.wasm同梱フォントは日本語グリフを持たない場合があるため、
   日本語字幕は文字化け・豆腐になる可能性がある（ページ側で明記） */
function cpSrtToAss(srt){
  const blocks=String(srt).replace(/\r\n?/g,'\n').split(/\n\n+/);
  const ev=[];
  const toAss=t=>{
    const m=t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if(!m)return null;
    const cs=Math.round(parseInt(m[4].padEnd(3,'0').slice(0,3),10)/10);
    return `${+m[1]}:${m[2]}:${m[3]}.${String(cs).padStart(2,'0')}`;
  };
  for(const b of blocks){
    const lines=b.split('\n').filter(x=>x.trim()!=='');
    const ti=lines.findIndex(x=>x.includes('-->'));
    if(ti<0)continue;
    const [s,e]=lines[ti].split('-->').map(toAss);
    if(!s||!e)continue;
    const text=lines.slice(ti+1).join('\\N').replace(/\{[^}]*\}/g,'').replace(/<[^>]+>/g,'');
    if(text)ev.push(`Dialogue: 0,${s},${e},Default,,0,0,0,,${text}`);
  }
  if(!ev.length)throw new Error('SRTファイルから字幕を読み取れませんでした');
  return '[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,sans-serif,42,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,3,1,2,40,40,36,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n'+ev.join('\n')+'\n';
}
async function convertSubtitle(job){
  if(!job.subtitleFile)throw new Error('SRT字幕ファイルを選択してください');
  const srtText=await job.subtitleFile.text();
  const ass=cpSrtToAss(srtText);
  const data=new TextEncoder().encode(ass);
  return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vf','subtitles=subs.ass,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libx264','-preset','fast','-crf','23','-c:a','aac','-movflags','+faststart',o],'out.mp4','video/mp4',baseOf(job.file.name)+'_subtitled.mp4',[{name:'subs.ass',data}]);
}

/* PDF分割: 1ページずつPDFに分けて連番出力（ZIP保存可） */
async function convertPdfSplit(job){
  const {PDFDocument}=await getPdfLib();
  const src=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const n=src.getPageCount();
  if(n<2)throw new Error('このPDFは1ページだけのため分割できません');
  if(n>500)throw new Error('ページ数が多すぎます（500ページまで）');
  const results=[];
  for(let i=0;i<n;i++){
    const out=await PDFDocument.create();
    const [page]=await out.copyPages(src,[i]);
    out.addPage(page);
    const bytes=await out.save();
    results.push({blob:new Blob([bytes],{type:'application/pdf'}),name:`${baseOf(job.file.name)}_${String(i+1).padStart(3,'0')}.pdf`});
    job.progress=(i+1)/n;cpProgress(job);
  }
  return results;
}

/* PDFメタデータ表示・編集: 現在値を返す/設定して保存 */
async function convertPdfMeta(job){
  const {PDFDocument}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  if(job.metaReadOnly){
    const info={
      title:doc.getTitle()||'',author:doc.getAuthor()||'',subject:doc.getSubject()||'',
      keywords:(doc.getKeywords()||''),creator:doc.getCreator()||'',producer:doc.getProducer()||'',
      pages:doc.getPageCount(),
    };
    return[{blob:new Blob([JSON.stringify(info)],{type:'application/json'}),name:'metadata.json',meta:info}];
  }
  if(job.metaTitle!=null)doc.setTitle(String(job.metaTitle));
  if(job.metaAuthor!=null)doc.setAuthor(String(job.metaAuthor));
  if(job.metaSubject!=null)doc.setSubject(String(job.metaSubject));
  if(job.metaKeywords!=null)doc.setKeywords(String(job.metaKeywords).split(/[,、]/).map(s=>s.trim()).filter(Boolean));
  const bytes=await doc.save({useObjectStreams:true});
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_metadata.pdf'}];
}


/* ===== バッチ2: 画像シャープ/デュオトーン/ドット絵/アスキー ===== */
function cpHexRgb(hex,fb){const m=/^#?([0-9a-f]{6})$/i.exec(hex||'');if(!m)return fb;const n=parseInt(m[1],16);return[(n>>16)&255,(n>>8)&255,n&255]}
async function convertSharpen(job){
  const bmp=await loadBitmap(job.file);
  let w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const sc=Math.min(1,4000/Math.max(w,h));w=Math.round(w*sc);h=Math.round(h*sc);
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(bmp,0,0,w,h);
  const amt=cpClamp(job.sharpenAmt,0,300,100)/100;
  const src=ctx.getImageData(0,0,w,h),out=ctx.createImageData(w,h);
  const d=src.data,o=out.data;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    const xm=Math.max(0,x-1),xp=Math.min(w-1,x+1),ym=Math.max(0,y-1),yp=Math.min(h-1,y+1);
    for(let ch=0;ch<3;ch++){
      const center=d[i+ch];
      const blur=(d[(y*w+xm)*4+ch]+d[(y*w+xp)*4+ch]+d[(ym*w+x)*4+ch]+d[(yp*w+x)*4+ch])/4;
      o[i+ch]=Math.max(0,Math.min(255,center+(center-blur)*amt));
    }
    o[i+3]=d[i+3];
  }
  ctx.putImageData(out,0,0);
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:baseOf(job.file.name)+'_sharpen.png'}];
}
async function convertDuotone(job){
  const bmp=await loadBitmap(job.file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(bmp,0,0,w,h);
  const dark=cpHexRgb(job.duoDark,[30,27,75]),light=cpHexRgb(job.duoLight,[254,243,199]);
  const img=ctx.getImageData(0,0,w,h),d=img.data;
  for(let i=0;i<d.length;i+=4){
    const lum=(0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2])/255;
    d[i]=dark[0]+(light[0]-dark[0])*lum;
    d[i+1]=dark[1]+(light[1]-dark[1])*lum;
    d[i+2]=dark[2]+(light[2]-dark[2])*lum;
  }
  ctx.putImageData(img,0,0);
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:baseOf(job.file.name)+'_duotone.png'}];
}
async function convertPixel(job){
  const bmp=await loadBitmap(job.file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const dots=Math.round(cpClamp(job.pixelDots,8,400,64));
  const dh=Math.max(1,Math.round(dots*h/w));
  const small=document.createElement('canvas');small.width=dots;small.height=dh;
  small.getContext('2d').drawImage(bmp,0,0,dots,dh);
  const scale=Math.max(1,Math.round(Math.min(1600,w)/dots));
  const c=document.createElement('canvas');c.width=dots*scale;c.height=dh*scale;
  const ctx=c.getContext('2d');ctx.imageSmoothingEnabled=false;
  ctx.drawImage(small,0,0,c.width,c.height);
  const blob=await cpCanvasBlob(c,'image/png');
  return[{blob,name:baseOf(job.file.name)+'_pixel.png'}];
}
async function convertAscii(job){
  const bmp=await loadBitmap(job.file);
  const w=bmp.width||bmp.naturalWidth,h=bmp.height||bmp.naturalHeight;
  const cols=Math.round(cpClamp(job.asciiCols,20,240,100));
  const rows=Math.max(1,Math.round(cols*h/w*0.5));
  const small=document.createElement('canvas');small.width=cols;small.height=rows;
  const sctx=small.getContext('2d',{willReadFrequently:true});
  sctx.fillStyle='#fff';sctx.fillRect(0,0,cols,rows);
  sctx.drawImage(bmp,0,0,cols,rows);
  const d=sctx.getImageData(0,0,cols,rows).data;
  const chars=job.asciiInvert?' .:-=+*#%@':'@%#*+=-:. ';
  const lines=[];
  for(let y=0;y<rows;y++){
    let line='';
    for(let x=0;x<cols;x++){
      const i=(y*cols+x)*4;
      const lum=(0.2126*d[i]+0.7152*d[i+1]+0.0722*d[i+2])/255;
      line+=chars[Math.min(chars.length-1,Math.floor(lum*chars.length))];
    }
    lines.push(line.replace(/\s+$/,''));
  }
  const text=lines.join('\n');
  const fs=12,cw=7.2,lh=12;
  const c=document.createElement('canvas');c.width=Math.ceil(cols*cw)+16;c.height=rows*lh+16;
  const ctx=c.getContext('2d');
  ctx.fillStyle=job.asciiInvert?'#111827':'#ffffff';ctx.fillRect(0,0,c.width,c.height);
  ctx.fillStyle=job.asciiInvert?'#f9fafb':'#111827';
  ctx.font=fs+'px monospace';ctx.textBaseline='top';
  lines.forEach((ln,i)=>ctx.fillText(ln,8,8+i*lh));
  const png=await cpCanvasBlob(c,'image/png');
  return[
    {blob:new Blob([text],{type:'text/plain'}),name:baseOf(job.file.name)+'_ascii.txt'},
    {blob:png,name:baseOf(job.file.name)+'_ascii.png'},
  ];
}
async function convertGifHq(job){
  const fps=[8,10,12,15,20,24].includes(Number(job.gifFps))?Number(job.gifFps):12;
  const width=[320,480,640,800,960].includes(Number(job.gifWidth))?Number(job.gifWidth):640;
  const vf=`fps=${fps},scale='min(${width},iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5`;
  return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vf',vf,'-loop','0',o],'out.gif','image/gif',baseOf(job.file.name)+'_hq.gif');
}
async function convertAudioEq(job){
  const presets={
    bass:'bass=g=10:f=100:w=0.6,treble=g=-2:f=8000',
    treble:'treble=g=8:f=8000:w=0.6,bass=g=-2:f=100',
    voice:'highpass=f=120,equalizer=f=1000:width_type=o:width=2:g=4,equalizer=f=3000:width_type=o:width=2:g=5,treble=g=3:f=8000',
    flat:'equalizer=f=60:width_type=o:width=2:g=3,equalizer=f=8000:width_type=o:width=2:g=3',
  };
  const af=presets[job.eqPreset]||presets.bass;
  const br=['128','192','320'].includes(String(job.bitrate))?String(job.bitrate):'192';
  return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vn','-af',af+',alimiter=limit=0.95','-b:a',br+'k',o],'out.mp3','audio/mpeg',baseOf(job.file.name)+'_eq.mp3');
}
async function convertReverb(job){
  const presets={
    small:'aecho=0.8:0.85:40|70:0.35|0.25',
    hall:'aecho=0.8:0.9:90|150|230:0.4|0.3|0.2',
    echo:'aecho=0.8:0.9:400:0.45',
    cave:'aecho=0.8:0.95:180|320|520:0.5|0.4|0.3',
  };
  const af=presets[job.reverbPreset]||presets.hall;
  const br=['128','192','320'].includes(String(job.bitrate))?String(job.bitrate):'192';
  return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vn','-af',af+',alimiter=limit=0.95','-b:a',br+'k',o],'out.mp3','audio/mpeg',baseOf(job.file.name)+'_reverb.mp3');
}
function cpVideoDuration(file){
  return new Promise(resolve=>{
    try{
      const v=document.createElement('video');v.preload='metadata';
      const url=URL.createObjectURL(file);
      const done=d=>{URL.revokeObjectURL(url);resolve(d)};
      v.onloadedmetadata=()=>done(isFinite(v.duration)?v.duration:0);
      v.onerror=()=>done(0);
      setTimeout(()=>done(0),5000);
      v.src=url;
    }catch(e){resolve(0)}
  });
}
async function convertVideoFade(job){
  const fin=cpClamp(job.fadeIn,0,10,1),fout=cpClamp(job.fadeOut,0,10,1);
  const dur=await cpVideoDuration(job.file);
  const vfParts=[];
  if(fin>0)vfParts.push(`fade=t=in:st=0:d=${fin}`);
  if(fout>0&&dur>0)vfParts.push(`fade=t=out:st=${Math.max(0,dur-fout).toFixed(2)}:d=${fout}`);
  const vf=(vfParts.length?vfParts.join(',')+',':'')+'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p';
  const afParts=[];
  if(fin>0)afParts.push(`afade=t=in:st=0:d=${fin}`);
  if(fout>0&&dur>0)afParts.push(`afade=t=out:st=${Math.max(0,dur-fout).toFixed(2)}:d=${fout}`);
  try{
    const args=(i,o)=>['-i',i,'-vf',vf,...(afParts.length?['-af',afParts.join(',')]:[]),'-c:v','libx264','-preset','fast','-crf','23','-c:a','aac','-movflags','+faststart',o];
    return await cpFfmpegSimple(job,args,'out.mp4','video/mp4',baseOf(job.file.name)+'_fade.mp4');
  }catch(e){
    return cpFfmpegSimple(job,(i,o)=>['-i',i,'-vf',vf,'-an','-c:v','libx264','-preset','fast','-crf','23','-movflags','+faststart',o],'out.mp4','video/mp4',baseOf(job.file.name)+'_fade.mp4');
  }
}
async function convertPdfBooklet(job){
  const {PDFDocument}=await getPdfLib();
  const src=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const n=src.getPageCount();
  if(n<4)throw new Error('小冊子面付けには4ページ以上のPDFが必要です');
  const total=Math.ceil(n/4)*4;
  const order=[];
  for(let i=0;i<total/2;i+=2)order.push(total-i,i+1,i+2,total-i-1);
  const out=await PDFDocument.create();
  if(job.bookletMode==='2up'){
    const embedded=await out.embedPdf(await job.file.arrayBuffer(),Array.from({length:n},(_,i)=>i));
    const W=841.89,H=595.28;
    for(let s=0;s<order.length;s+=2){
      const page=out.addPage([W,H]);
      [order[s],order[s+1]].forEach((pnum,side)=>{
        if(pnum>n)return;
        const ep=embedded[pnum-1];
        const scale=Math.min((W/2)/ep.width,H/ep.height);
        const dw=ep.width*scale,dh=ep.height*scale;
        page.drawPage(ep,{x:side*(W/2)+(W/2-dw)/2,y:(H-dh)/2,width:dw,height:dh});
      });
      job.progress=(s+2)/order.length;cpProgress(job);
    }
  }else{
    for(let k=0;k<order.length;k++){
      const pnum=order[k];
      if(pnum<=n){
        const [page]=await out.copyPages(src,[pnum-1]);
        out.addPage(page);
      }else{
        const ref=src.getPage(0).getSize();
        out.addPage([ref.width,ref.height]);
      }
      job.progress=(k+1)/order.length;cpProgress(job);
    }
  }
  const bytes=await out.save();
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_booklet.pdf'}];
}
async function convertPdfCrop(job){
  const {PDFDocument}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const L=cpClamp(job.cropL,0,45,5)/100,R=cpClamp(job.cropR,0,45,5)/100;
  const T=cpClamp(job.cropT,0,45,5)/100,B=cpClamp(job.cropB,0,45,5)/100;
  if(L+R>=0.95||T+B>=0.95)throw new Error('切り取り量が大きすぎます');
  const pages=doc.getPages();
  pages.forEach((page,i)=>{
    const box=page.getCropBox();
    const x=box.x+box.width*L,y=box.y+box.height*B;
    const w=box.width*(1-L-R),h=box.height*(1-T-B);
    page.setCropBox(x,y,w,h);
    page.setMediaBox(x,y,w,h);
    job.progress=(i+1)/pages.length;cpProgress(job);
  });
  const bytes=await doc.save({useObjectStreams:true});
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_cropped.pdf'}];
}


/* ===== バッチ3: PDF内画像抽出 / 白紙ページ追加・削除 ===== */
function cpProg(job,v){job.progress=v;if(typeof cpProgress==='function')cpProgress(job);else if(typeof notifyProgress==='function')notifyProgress(job)}
async function convertPdfImages(job){
  // pdf-libで埋め込み画像XObjectを走査し、JPEG(DCTDecode)はそのまま、FlateDecodeは生ピクセルからPNG化
  const {PDFDocument,PDFName,PDFRawStream,PDFArray}=await getPdfLib();
  const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
  const results=[];const seen=new Set();
  const pages=doc.getPages();
  for(let pi=0;pi<pages.length;pi++){
    const res=pages[pi].node.Resources();
    const xobj=res&&res.lookup(PDFName.of('XObject'));
    if(xobj){
      for(const key of xobj.keys()){
        let obj;try{obj=xobj.lookup(key)}catch(e){continue}
        if(!(obj instanceof PDFRawStream))continue;
        const dict=obj.dict;
        const sub=dict.lookup(PDFName.of('Subtype'));
        if(!sub||sub.toString()!=='/Image')continue;
        const ref=key.toString()+'@'+pi;
        const w=dict.lookup(PDFName.of('Width')),h=dict.lookup(PDFName.of('Height'));
        const W=w?w.asNumber():0,H=h?h.asNumber():0;
        if(!W||!H||W<8||H<8)continue;
        const filter=dict.lookup(PDFName.of('Filter'));
        const fstr=filter?filter.toString():'';
        const n=results.length+1;
        if(fstr.includes('DCTDecode')){
          results.push({blob:new Blob([obj.contents],{type:'image/jpeg'}),name:baseOf(job.file.name)+'_img'+String(n).padStart(2,'0')+'.jpg'});
        }else if(fstr.includes('FlateDecode')||fstr===''){
          // 展開済みピクセル（DeviceRGB/Gray想定）からPNG生成
          try{
            const {decodePDFRawStream}=await getPdfLib();
            const data=decodePDFRawStream(obj).decode();
            const cs=dict.lookup(PDFName.of('ColorSpace'));
            const csStr=cs?cs.toString():'';
            const bpcObj=dict.lookup(PDFName.of('BitsPerComponent'));
            const bpc=bpcObj?bpcObj.asNumber():8;
            if(bpc!==8)continue;
            const comps=csStr.includes('Gray')?1:csStr.includes('CMYK')?4:3;
            if(data.length<W*H*comps)continue;
            const c=document.createElement('canvas');c.width=W;c.height=H;
            const ctx=c.getContext('2d');const img=ctx.createImageData(W,H);
            for(let i=0,p=0;i<W*H;i++,p+=comps){
              const o=i*4;
              if(comps===1){img.data[o]=img.data[o+1]=img.data[o+2]=data[p]}
              else if(comps===4){img.data[o]=255-Math.min(255,data[p]+data[p+3]);img.data[o+1]=255-Math.min(255,data[p+1]+data[p+3]);img.data[o+2]=255-Math.min(255,data[p+2]+data[p+3])}
              else{img.data[o]=data[p];img.data[o+1]=data[p+1];img.data[o+2]=data[p+2]}
              img.data[o+3]=255;
            }
            ctx.putImageData(img,0,0);
            const blob=await new Promise(r=>c.toBlob(r,'image/png'));
            if(blob)results.push({blob,name:baseOf(job.file.name)+'_img'+String(n).padStart(2,'0')+'.png'});
          }catch(e){/* 対応外の符号化はスキップ */}
        }
        if(results.length>=100)break;
      }
    }
    cpProg(job,(pi+1)/pages.length);
    if(results.length>=100)break;
  }
  if(!results.length)throw new Error('抽出できる埋め込み画像が見つかりませんでした（ベクター描画のみのPDFや対応外の圧縮形式の可能性があります）');
  return results;
}
async function convertPdfBlank(job){
  const {PDFDocument}=await getPdfLib();
  const mode=job.blankMode||'remove';
  if(mode==='add'){
    const doc=await PDFDocument.load(await job.file.arrayBuffer(),{ignoreEncryption:true});
    const count=Math.max(1,Math.min(50,Math.round(Number(job.blankCount)||1)));
    const first=doc.getPage(0);const {width,height}=first?first.getSize():{width:595,height:842};
    const pos=job.blankPos||'end';
    for(let i=0;i<count;i++){
      if(pos==='start')doc.insertPage(i,[width,height]);
      else if(pos==='each')doc.insertPage(Math.min(doc.getPageCount(),(i+1)*2-1),[width,height]);
      else doc.addPage([width,height]);
    }
    const bytes=await doc.save({useObjectStreams:true});
    return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_blank.pdf'}];
  }
  // 空白ページ検出削除: pdf.jsで描画して白ピクセル率で判定
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.2.67/build/pdf.worker.min.mjs';
  const data=await job.file.arrayBuffer();
  const view=await pdfjs.getDocument({data:data.slice(0)}).promise;
  const keep=[];
  for(let i=1;i<=view.numPages;i++){
    const page=await view.getPage(i);
    const vp=page.getViewport({scale:0.5});
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(vp.width));c.height=Math.max(1,Math.round(vp.height));
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
    await page.render({canvasContext:ctx,viewport:vp}).promise;
    const d=ctx.getImageData(0,0,c.width,c.height).data;
    let nonWhite=0,total=0;
    for(let p=0;p<d.length;p+=4){total++;if(d[p]<240||d[p+1]<240||d[p+2]<240)nonWhite++}
    if(nonWhite/total>0.0003)keep.push(i-1);
    cpProg(job,i/view.numPages*0.8);
  }
  if(!keep.length)throw new Error('全ページが空白と判定されました。削除は行いません');
  if(keep.length===view.numPages)throw new Error('空白ページは見つかりませんでした');
  const src=await PDFDocument.load(data,{ignoreEncryption:true});
  const out=await PDFDocument.create();
  const copied=await out.copyPages(src,keep);
  for(const p of copied)out.addPage(p);
  const bytes=await out.save({useObjectStreams:true});
  return[{blob:new Blob([bytes],{type:'application/pdf'}),name:baseOf(job.file.name)+'_noblank.pdf'}];
}

/* file: File, target: 変換先キー, opts: {onProgress, onStatus, mergeFiles}
   戻り値: [{blob, name}] */
/* ===== 推定出力サイズ =====
   入力ファイルのメタデータ（尺・寸法・ページ数）と変換先・パラメータから
   出力サイズを概算する。あくまで目安（表示は「推定 ~○○」）。 */
const _estProbeCache=new WeakMap();
function _estExt(file){return (file.name.split('.').pop()||'').toLowerCase()}
function _estProbe(file){
  if(_estProbeCache.has(file))return _estProbeCache.get(file);
  const ext=_estExt(file);
  const p=(async()=>{
    const meta={};
    try{
      if(['mp4','webm','mov','mkv','avi','m4v','3gp','wmv','flv','mpeg','mpg','mp3','wav','ogg','m4a','flac','aac','opus','wma','aiff'].includes(ext)){
        const url=URL.createObjectURL(file);
        const el=document.createElement(['mp3','wav','ogg','m4a','flac','aac','opus','wma','aiff'].includes(ext)?'audio':'video');
        await new Promise(res=>{
          const to=setTimeout(res,3000);
          el.onloadedmetadata=()=>{clearTimeout(to);res()};
          el.onerror=()=>{clearTimeout(to);res()};
          el.preload='metadata';el.src=url;
        });
        if(isFinite(el.duration)&&el.duration>0)meta.duration=el.duration;
        if(el.videoWidth){meta.width=el.videoWidth;meta.height=el.videoHeight}
        URL.revokeObjectURL(url);
      }else if(['png','jpg','jpeg','webp','gif','bmp','avif','svg'].includes(ext)){
        try{
          const bmp=await createImageBitmap(file);
          meta.width=bmp.width;meta.height=bmp.height;bmp.close&&bmp.close();
        }catch(e){
          const url=URL.createObjectURL(file);
          await new Promise(res=>{
            const img=new Image();const to=setTimeout(res,3000);
            img.onload=()=>{clearTimeout(to);meta.width=img.naturalWidth;meta.height=img.naturalHeight;res()};
            img.onerror=()=>{clearTimeout(to);res()};
            img.src=url;
          });
          URL.revokeObjectURL(url);
        }
      }else if(ext==='pdf'&&file.size<60000000){
        const buf=await file.arrayBuffer();
        const text=new TextDecoder('latin1').decode(buf);
        const m=text.match(/\/Type\s*\/Page(?![a-zA-Z])/g);
        if(m&&m.length)meta.pages=m.length;
        else{const c=text.match(/\/Count\s+(\d+)/);if(c)meta.pages=parseInt(c[1],10)}
      }
    }catch(e){}
    return meta;
  })();
  _estProbeCache.set(file,p);
  return p;
}
async function estimateOutputSize(file,target,opts){
  opts=opts||{};
  const meta=await _estProbe(file);
  return estimateOutputSizeSync(file,target,opts,meta);
}
function estimateOutputSizeSync(file,target,opts,meta){
  opts=opts||{};meta=meta||{};
  const ext=_estExt(file),size=file.size||0;
  const num=(v,d)=>{const n=Number(v);return isFinite(n)&&n>0?n:d};
  let dur=meta.duration||0;
  // 尺が変わる加工
  if(['vtrim','atrim'].includes(target)){const s=Math.max(0,Number(opts.start)||0),e=Number(opts.end);if(e>s)dur=e-s}
  if(target==='speed')dur=dur/1.5;
  if(['vspeed','gifspeed','speedpitch'].includes(target))dur=dur/num(opts.rate,1.5);
  if(target==='vloop')dur=dur*num(opts.loopCount,2);
  if(target==='boomerang')dur=dur*2;
  if(target==='silence')dur=dur*0.85;
  const br=num(opts.bitrate,192)*1000/8; // bytes/sec
  const audioOut=['mp3','m4a','ogg','denoise','volume','voladj','speed','atrim','normalize','fade','pitch','areverse','asplit','silence','audioeq','reverb','speedpitch','channel','audio8d','amerge'];
  // 音声出力: ビットレート×尺
  if(audioOut.includes(target)&&!(target==='voladj'&&meta.width)){
    if(dur>0)return Math.max(1024,br*dur);
    return size*(ext==='wav'?0.12:ext==='flac'?0.3:0.9);
  }
  if(target==='wav')return dur>0?44100*4*dur:size*6;
  if(target==='flac')return dur>0?44100*4*dur*0.55:size*0.7;
  if(['ocr','pdftext'].includes(target))return Math.max(1024,size*0.02);
  if(target==='transcribe')return dur>0?Math.max(1024,dur*16):Math.max(1024,size*0.005);
  if(target==='zipmake')return size*0.98;
  if(target==='extract')return size*1.6;
  if(['thumb','snapshot'].includes(target))return meta.width?meta.width*meta.height*1.1:600*1024;
  if(target==='waveform'){const w=parseInt(String(opts.waveSize||'1280x360').split('x')[0],10)||1280;return w*360*0.08}
  if(target==='ascii')return Math.max(2048,(num(opts.asciiCols,100)*60)*1.5);
  // 動画圧縮: 解像度×CRF係数
  if(['v720','v1080','v480'].includes(target)){
    const h={v1080:1080,v720:720,v480:480}[target];
    const crf=num(opts.crf,28);
    let mbps={1080:4.2,720:2.1,480:1.0}[h]*(crf<=18?2.3:crf>=35?0.45:1);
    if(meta.height&&meta.height<h)mbps*=Math.pow(meta.height/h,1.6);
    if(dur>0)return Math.min(size||Infinity,(mbps*1e6/8+16000)*dur);
    return size*(target==='v480'?0.18:target==='v720'?0.32:0.55)*(crf<=18?1.9:crf>=35?0.55:1);
  }
  // GIF出力
  if(['gif','gifhq','gifcompress','imggif'].includes(target)){
    const w=num(opts.gifWidth,target==='gif'?640:480),fps=num(opts.gifFps,12);
    const ar=meta.width&&meta.height?meta.height/meta.width:0.5625;
    const frames=Math.max(1,(dur||3)*fps);
    let est=w*w*ar*0.06*frames;
    if(target==='gifcompress')est=Math.min(est,size*0.7);
    if(target==='imggif')est=size*0.8;
    return Math.max(10240,est);
  }
  // 動画形式変換・加工: 入力比
  const vidRatio={mp4:0.9,webm:0.68,mov:1.0,mute:0.92,vtrim:0,vrotate:0.95,vreverse:0.95,boomerang:1.8,videofade:0.95,subtitle:0.95,vmeta:1.0,voladj:0.95,mp4fromgif:1.2};
  if(['mp4','webm','mov','mute','vrotate','vreverse','boomerang','videofade','subtitle','vmeta'].includes(target)||(target==='voladj'&&meta.width)){
    let r=vidRatio[target]||0.9;
    if(target==='mp4'&&ext==='gif')r=1.2;
    if(target==='mp4'&&['mkv','avi','wmv','flv'].includes(ext))r=0.78;
    return size*r;
  }
  if(target==='vtrim')return dur>0&&meta.duration?size*Math.min(1,dur/meta.duration)*0.95:size*0.5;
  if(target==='vspeed')return size/num(opts.rate,1.5)*0.95;
  if(target==='vloop')return size*num(opts.loopCount,2)*0.95;
  if(target==='vcrop'){
    const ratio=String(opts.ratio||'9:16');
    const area={'9:16':0.32,'1:1':0.56,'16:9':0.9}[ratio]||0.6;
    return size*area;
  }
  // PDF
  if(ext==='pdf'||['merge','pdfpages','pdfcompress','pdfrotate','pdfwm','pdfpagenum','pdfsplit','pdfmeta','pdfbooklet','pdfcrop','pdfimages','pdfblank','pdfredact'].includes(target)){
    const pages=meta.pages||Math.max(1,Math.round(size/180000));
    if(target==='png')return pages*850*1024;
    if(target==='jpg')return pages*260*1024;
    if(target==='pdfcompress')return size*0.85;
    if(target==='pdfpages'){
      const spec=String(opts.pages||'1');
      let cnt=0;for(const part of spec.split(',')){const m=part.trim().match(/^(\d+)\s*-\s*(\d+)$/);if(m)cnt+=Math.abs(+m[2]-+m[1])+1;else if(/^\d+$/.test(part.trim()))cnt++}
      return size*Math.min(1,Math.max(1,cnt)/pages);
    }
    if(target==='pdfimages')return size*0.7;
    if(target==='pdfredact')return pages*420*1024;
    return size*1.0;
  }
  // 画像出力: 寸法×形式係数×複雑さ（入力のbytes/pxから推定）
  const imgTargets=['png','jpg','webp','bmp','ico','pdf','bgremove','compress','resize','iresize','icrop','mono','rotate','noexif','blur','imgtext','imgfilter','watermark','imground','upscale','mosaic','facemosaic','border','imgadjust','imgsplit','collage','vignette','thumbnail','sharpen','duotone','pixel','rotfree','flip','partcolor','tone','oil','glitch','svgtopng','svg'];
  if(imgTargets.includes(target)){
    let w=meta.width||0,h=meta.height||0;
    if(!w||!h)return size*({jpg:0.35,webp:0.28,png:1.6,bmp:4,ico:0.05,pdf:0.5,compress:0.45,bgremove:1.4,upscale:3.2,resize:0.6}[target]||1.1);
    const inBpp=size/(w*h);
    const typical={jpg:0.3,jpeg:0.3,png:1.2,webp:0.22,bmp:3,gif:0.5,heic:0.18,heif:0.18,avif:0.15,svg:0.05}[ext]||0.4;
    const complexity=Math.max(0.12,Math.min(2.2,inBpp/typical));
    let px=w*h;
    if(target==='resize'&&w>1280)px*=Math.pow(1280/w,2);
    if(['iresize','svgtopng'].includes(target)){const tw=num(opts.width,1280);px*=Math.pow(tw/w,2)}
    if(target==='icrop'){const r=String(opts.ratio||'1:1');px*={'1:1':0.7,'16:9':0.85,'4:3':0.9}[r]||0.8}
    if(target==='upscale')px*=Math.pow(num(opts.scale,2),2);
    if(target==='thumbnail'){const m=String(opts.thumbSize||'1280x720').match(/(\d+)x(\d+)/);px=m?(+m[1])*(+m[2]):1280*720;return px*0.55}
    if(target==='pixel'){const d=num(opts.pixelDots,64);px=d*d*(h/w);return Math.max(4096,px*1.2)}
    if(target==='compress'){
      if(opts.compMode==='lossless')return px*1.05*complexity*0.92;
      const q=num(opts.quality,75)/100;
      const coef=(opts.compFormat==='webp'?0.75:1)*(0.02+Math.pow(q,2)*0.42);
      return px*coef*complexity;
    }
    const outFmt=target==='noexif'?(opts.format==='png'?'png':'jpg'):target==='iresize'?(opts.fmt==='jpg'||opts.format==='jpg'?'jpg':'png'):target;
    const bpp={jpg:0.3,webp:0.2,png:1.15,bmp:3,ico:0.08,pdf:0.28,svg:1.6}[outFmt]||1.0;
    if(target==='svg'&&Math.max(w,h)>1024)px*=Math.pow(1024/Math.max(w,h),2);
    let est=px*bpp*complexity;
    if(target==='bgremove')est*=0.75;
    if(target==='mono')est*=0.55;
    if(target==='blur'||target==='mosaic')est*=0.6;
    if(target==='oil')est*=0.85;
    if(target==='border')est*=1.15;
    if(target==='imgsplit'||target==='collage')est*=0.95;
    return Math.max(4096,est);
  }
  return size;
}
export async function convertFile(file,target,opts={}){
  // 歯車（詳細設定）の保存値: 個別ページ用。明示optsが優先
  try{const adv=JSON.parse(localStorage.getItem('cp-adv-settings')||'{}');
    if(['jpg','png','webp','bmp','mp3','m4a','ogg','aac','opus','mp4','webm','mov','gif','mute'].includes(target)){
      for(const k of ['imgQuality','maxWidth','bgColor','stripMeta','maxHeight','crf','bitrate','advGifFps','advGifWidth'])if(opts[k]===undefined&&adv[k]!==undefined)opts[k]=adv[k];
    }}catch(e){}
  statusMsg=opts.onStatus||(()=>{});
  progressCb=opts.onProgress||(()=>{});
  const ext=extOf(file.name);
  const job={file,ext,target,progress:0,start:opts.start,end:opts.end,pages:opts.pages,direction:opts.direction,width:opts.width,format:opts.format,rate:opts.rate,ratio:opts.ratio,ratioW:opts.ratioW,ratioH:opts.ratioH,interval:opts.interval,angle:opts.angle,zipName:opts.zipName,imageFile:opts.imageFile,compMode:opts.compMode,quality:opts.quality,compFormat:opts.compFormat,crf:opts.crf,bitrate:opts.bitrate,text:opts.text,textPos:opts.textPos,textColor:opts.textColor,textSize:opts.textSize,textStroke:opts.textStroke,filter:opts.filter,opacity:opts.opacity,gifFps:opts.gifFps,gifWidth:opts.gifWidth,fadeIn:opts.fadeIn,fadeOut:opts.fadeOut,pitch:opts.pitch,shape:opts.shape,radius:opts.radius,scale:opts.scale,loopCount:opts.loopCount,wmText:opts.wmText,wmOpacity:opts.wmOpacity,wmColor:opts.wmColor,mosaicMode:opts.mosaicMode,mosaicSize:opts.mosaicSize,splitSec:opts.splitSec,signImage:opts.signImage,signPos:opts.signPos,signSize:opts.signSize,bgMode:opts.bgMode,bgTolerance:opts.bgTolerance,bgSharp:opts.bgSharp,bgModel:opts.bgModel,faceMode:opts.faceMode,faceStrength:opts.faceStrength,faceBoxes:opts.faceBoxes,asrModel:opts.asrModel,asrLang:opts.asrLang,volPercent:opts.volPercent,borderMode:opts.borderMode,borderColor:opts.borderColor,borderWidth:opts.borderWidth,pageNumPos:opts.pageNumPos,pageNumStart:opts.pageNumStart,pageNumFormat:opts.pageNumFormat,adjBrightness:opts.adjBrightness,adjContrast:opts.adjContrast,adjSaturate:opts.adjSaturate,adjTemp:opts.adjTemp,splitCols:opts.splitCols,splitRows:opts.splitRows,collageCols:opts.collageCols,collageGap:opts.collageGap,collageBg:opts.collageBg,vigMode:opts.vigMode,vigStrength:opts.vigStrength,thumbText:opts.thumbText,thumbSize:opts.thumbSize,thumbBg:opts.thumbBg,thumbColor:opts.thumbColor,thumbFont:opts.thumbFont,thumbPos:opts.thumbPos,thumbDim:opts.thumbDim,silenceDb:opts.silenceDb,waveSize:opts.waveSize,waveColor:opts.waveColor,waveBg:opts.waveBg,subtitleFile:opts.subtitleFile,metaReadOnly:opts.metaReadOnly,metaTitle:opts.metaTitle,metaAuthor:opts.metaAuthor,metaSubject:opts.metaSubject,metaKeywords:opts.metaKeywords,sharpenAmt:opts.sharpenAmt,duoDark:opts.duoDark,duoLight:opts.duoLight,pixelDots:opts.pixelDots,asciiCols:opts.asciiCols,asciiInvert:opts.asciiInvert,eqPreset:opts.eqPreset,reverbPreset:opts.reverbPreset,bookletMode:opts.bookletMode,cropL:opts.cropL,cropR:opts.cropR,cropT:opts.cropT,cropB:opts.cropB,rotBg:opts.rotBg,flipDir:opts.flipDir,partX:opts.partX,partY:opts.partY,partR:opts.partR,gamma:opts.gamma,channelMode:opts.channelMode,blankMode:opts.blankMode,blankCount:opts.blankCount,blankPos:opts.blankPos,metaTitle:opts.metaTitle,metaArtist:opts.metaArtist,metaComment:opts.metaComment,metaDesc:opts.metaDesc,metaClear:opts.metaClear,loopTimes:opts.loopTimes,oilMode:opts.oilMode,oilStrength:opts.oilStrength,glitchAmt:opts.glitchAmt,panSec:opts.panSec,imgQuality:opts.imgQuality,maxWidth:opts.maxWidth,bgColor:opts.bgColor,stripMeta:opts.stripMeta,maxHeight:opts.maxHeight,advGifFps:opts.advGifFps,advGifWidth:opts.advGifWidth};
  mergeGroup=(opts.mergeFiles||[file]).map(f=>({file:f}));
  if(target==='bgremove')return convertBgRemove(job);
  if(target==='facemosaic')return convertFaceMosaic(job);
  if(target==='transcribe')return convertTranscribe(job);
  if(target==='ocr')return convertOcr(job);
  if(target==='merge')return convertPdfMerge(job);
  if(target==='pdfpages')return convertPdfExtract(job);
  if(target==='pdfcompress')return convertPdfCompress(job);
  if(target==='imggif')return convertImagesToGif(job);
  if(target==='pdfrotate')return convertPdfRotate(job);
  if(target==='zipmake')return convertZipCreate(job);
  if(target==='audiovideo')return convertAudioToVideo(job);
  if(target==='denoise')return convertDenoise(job);
  if(target==='amerge')return convertAudioMerge(job);
  if(target==='pdftext')return convertPdfText(job);
  if(target==='pdfwm')return convertPdfWatermark(job);
  if(target==='pdfpagenum')return convertPdfPageNum(job);
  if(target==='pdfsign')return convertPdfSign(job);
  if(target==='asplit')return convertAudioSplit(job);
  if(target==='imgadjust')return convertImgAdjust(job);
  if(target==='imgsplit')return convertImgSplit(job);
  if(target==='collage')return convertCollage(job);
  if(target==='vignette')return convertVignette(job);
  if(target==='thumbnail')return convertThumbnail(job);
  if(target==='silence')return convertSilence(job);
  if(target==='waveform')return convertWaveform(job);
  if(target==='vreverse')return convertVideoReverse(job);
  if(target==='oil')return convertOil(job);
  if(target==='glitch')return convertGlitch(job);
  if(target==='boomerang')return convertBoomerang(job);
  if(target==='audio8d')return convertAudio8d(job);
  if(target==='subtitle')return convertSubtitle(job);
  if(target==='pdfsplit')return convertPdfSplit(job);
  if(target==='pdfmeta')return convertPdfMeta(job);
  if(target==='sharpen')return convertSharpen(job);
  if(target==='duotone')return convertDuotone(job);
  if(target==='pixel')return convertPixel(job);
  if(target==='ascii')return convertAscii(job);
  if(target==='gifhq')return convertGifHq(job);
  if(target==='audioeq')return convertAudioEq(job);
  if(target==='reverb')return convertReverb(job);
  if(target==='videofade')return convertVideoFade(job);
  if(target==='pdfbooklet')return convertPdfBooklet(job);
  if(target==='pdfcrop')return convertPdfCrop(job);
  if(target==='pdfimages')return convertPdfImages(job);
  if(target==='pdfblank')return convertPdfBlank(job);
  if(ext==='gif'&&(target==='mp4'||target==='gifcompress'||target==='gifspeed'))return convertMedia(job);
  if(['png','jpg','jpeg','webp','gif','bmp','heic','heif','svg','avif','tiff','tif','tga','ppm','pgm','pbm','ico','cur','dds','pcx','wbmp','jfif'].includes(ext))return convertImage(job);
  if(['docx','xlsx','xls','csv','md','markdown','txt','epub','odt','rtf','json','tsv','pptx','ods','odp','cbz'].includes(ext)){
    const extMod=await loadExtModule();
    return extMod.convertDoc(job);
  }
  if(['ttf','otf','woff','woff2'].includes(ext)){
    const extMod=await loadExtModule();
    return extMod.convertFont(job);
  }
  if(['tar','gz','tgz','bz2','xz'].includes(ext)){
    const extMod=await loadExtModule();
    return extMod.extractArchive(job.file);
  }
  if(ext==='pdf')return convertPdf(job);
  if(ext==='html'||ext==='htm'){
    if(!window.CPExt)await new Promise((res,rej)=>{const sc=document.createElement('script');sc.src=new URL('./ext-convert.js',import.meta.url).href;sc.onload=res;sc.onerror=()=>rej(new Error('変換モジュールの読み込みに失敗しました'));document.head.appendChild(sc)});
    return window.CPExt.convertDoc(job);
  }
  if(ext==='zip')return extractZip(job);
  return convertMedia(job);
}
export {extOf,baseOf,detectFaces,mosaicFacesBlob,estimateOutputSize,estimateOutputSizeSync};
