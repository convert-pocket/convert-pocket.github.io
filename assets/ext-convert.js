/* 変換ポケット 拡張形式モジュール
   TIFF/TGA/PPM/PGM/PBM/ICO 画像デコード、TAR/GZ アーカイブ展開、
   DOCX/XLSX/CSV/Markdown/TXT/EPUB/ODT 文書変換、フォント変換。
   すべてブラウザ内で処理され、ファイルが送信されることはない。
   利用ライブラリ（すべて遅延読み込み）:
   - UTIF.js (MIT) https://github.com/photopea/UTIF.js
   - fflate (MIT) https://github.com/101arrowz/fflate
   - mammoth.js (BSD-2-Clause) https://github.com/mwilliamson/mammoth.js
   - SheetJS Community Edition (Apache-2.0) https://sheetjs.com
   - fonteditor-core (MIT) https://github.com/kekee000/fonteditor-core
   - html2canvas (MIT) https://github.com/niklasvh/html2canvas
   - seek-bzip (MIT) / xz-decompress (MIT) / woff2-encoder (MIT, Google woff2のWASMビルド)
   - JSZip (MIT) はページ側で読み込み済みのものを使う */
(function(){
'use strict';
const CDN={
  utif:'https://cdn.jsdelivr.net/npm/utif@3.1.0/UTIF.js',
  fflate:'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js',
  mammoth:'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js',
  xlsx:'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  html2canvas:'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
  jspdf:'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
};
const loaded={};
function loadScript(url){
  if(!loaded[url])loaded[url]=new Promise((res,rej)=>{
    const s=document.createElement('script');s.src=url;
    s.onload=()=>res();s.onerror=()=>rej(new Error('ライブラリの読み込みに失敗しました'));
    document.head.appendChild(s);
  });
  return loaded[url];
}
const baseOf=name=>name.replace(/\.[^.]+$/,'');
const extOf=name=>(name.split('.').pop()||'').toLowerCase();
function canvasFromRGBA(w,h,rgba){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d');
  const img=ctx.createImageData(w,h);img.data.set(rgba);ctx.putImageData(img,0,0);
  return c;
}

/* ===== 画像デコード（TIFF/TGA/PPM/PGM/PBM/ICO） ===== */
async function decodeTiff(file){
  await loadScript(CDN.utif);
  const buf=await file.arrayBuffer();
  const ifds=window.UTIF.decode(buf);
  if(!ifds.length)throw new Error('TIFFを読み取れませんでした');
  window.UTIF.decodeImage(buf,ifds[0]);
  const rgba=window.UTIF.toRGBA8(ifds[0]);
  return canvasFromRGBA(ifds[0].width,ifds[0].height,rgba);
}
async function decodeTga(file){
  const b=new Uint8Array(await file.arrayBuffer());
  if(b.length<18)throw new Error('TGAを読み取れませんでした');
  const idLen=b[0],cmapType=b[1],type=b[2];
  const cmapLen=b[5]|(b[6]<<8),cmapDepth=b[7];
  const w=b[12]|(b[13]<<8),h=b[14]|(b[15]<<8),depth=b[16],desc=b[17];
  if(!w||!h||![1,2,3,9,10,11].includes(type))throw new Error('未対応のTGA形式です');
  let p=18+idLen;
  let palette=null;
  if(cmapType===1){
    const bytes=Math.ceil(cmapDepth/8);palette=[];
    for(let i=0;i<cmapLen;i++){
      const o=p+i*bytes;
      if(bytes>=3)palette.push([b[o+2],b[o+1],b[o],bytes===4?b[o+3]:255]);
      else{const v=b[o];palette.push([v,v,v,255])}
    }
    p+=cmapLen*bytes;
  }
  const pxBytes=Math.ceil(depth/8);
  const rgba=new Uint8ClampedArray(w*h*4);
  const readPx=(o)=>{
    if(type===3||type===11){const v=b[o];return[v,v,v,255]}
    if(type===1||type===9){const idx=pxBytes===1?b[o]:(b[o]|(b[o+1]<<8));return palette&&palette[idx]?palette[idx]:[0,0,0,255]}
    if(depth===32)return[b[o+2],b[o+1],b[o],b[o+3]];
    if(depth===24)return[b[o+2],b[o+1],b[o],255];
    if(depth===16){const v=b[o]|(b[o+1]<<8);return[((v>>10)&31)*255/31,((v>>5)&31)*255/31,(v&31)*255/31,(v&0x8000)?255:0]}
    if(depth===8){const v=b[o];return[v,v,v,255]}
    throw new Error('未対応のTGAビット深度です');
  };
  const rle=[9,10,11].includes(type);
  let i=0;const total=w*h;
  while(i<total&&p<b.length){
    if(rle){
      const head=b[p++],count=(head&0x7f)+1;
      if(head&0x80){const px=readPx(p);p+=pxBytes;for(let k=0;k<count&&i<total;k++,i++)rgba.set(px,i*4)}
      else{for(let k=0;k<count&&i<total;k++,i++){rgba.set(readPx(p),i*4);p+=pxBytes}}
    }else{rgba.set(readPx(p),i*4);p+=pxBytes;i++}
  }
  // TGAは通常下から上（desc bit5=0）。上下反転して正しい向きに
  const c=canvasFromRGBA(w,h,rgba);
  if(!(desc&0x20)){
    const f=document.createElement('canvas');f.width=w;f.height=h;
    const ctx=f.getContext('2d');ctx.translate(0,h);ctx.scale(1,-1);ctx.drawImage(c,0,0);
    return f;
  }
  return c;
}
async function decodePnm(file,ext){
  const buf=new Uint8Array(await file.arrayBuffer());
  const text=new TextDecoder('ascii').decode(buf.subarray(0,Math.min(buf.length,4096)));
  const m=text.match(/^(P[1-6])\s+(?:#[^\n]*\n\s*)*(\d+)\s+(\d+)(?:\s+(\d+))?\s/);
  if(!m)throw new Error('PNM形式を読み取れませんでした');
  const kind=m[1],w=+m[2],h=+m[3],maxv=m[4]?+m[4]:1;
  const headerLen=m[0].length;
  const rgba=new Uint8ClampedArray(w*h*4);
  const scale=v=>Math.round(v*255/maxv);
  if(kind==='P1'||kind==='P2'||kind==='P3'){
    const nums=new TextDecoder('ascii').decode(buf.subarray(headerLen)).trim().split(/\s+/).map(Number);
    for(let i=0;i<w*h;i++){
      if(kind==='P3')rgba.set([scale(nums[i*3]||0),scale(nums[i*3+1]||0),scale(nums[i*3+2]||0),255],i*4);
      else{const v=kind==='P1'?(nums[i]?0:255):scale(nums[i]||0);rgba.set([v,v,v,255],i*4)}
    }
  }else if(kind==='P4'){
    const rowBytes=Math.ceil(w/8);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const byte=buf[headerLen+y*rowBytes+(x>>3)]||0;
      const v=(byte>>(7-(x&7)))&1?0:255;
      rgba.set([v,v,v,255],(y*w+x)*4);
    }
  }else{
    const ch=kind==='P6'?3:1,bytes=maxv>255?2:1;
    for(let i=0;i<w*h;i++){
      const o=headerLen+i*ch*bytes;
      const val=k=>bytes===2?((buf[o+k*2]<<8)|buf[o+k*2+1]):buf[o+k];
      if(ch===3)rgba.set([scale(val(0)),scale(val(1)),scale(val(2)),255],i*4);
      else{const v=scale(val(0));rgba.set([v,v,v,255],i*4)}
    }
  }
  return canvasFromRGBA(w,h,rgba);
}
async function decodeIco(file){
  const buf=await file.arrayBuffer();
  const dv=new DataView(buf);
  if(dv.getUint16(0,true)!==0||![1,2].includes(dv.getUint16(2,true)))throw new Error('ICOを読み取れませんでした');
  const count=dv.getUint16(4,true);
  let best=null;
  for(let i=0;i<count;i++){
    const o=6+i*16;
    const w=dv.getUint8(o)||256,h=dv.getUint8(o+1)||256;
    const size=dv.getUint32(o+8,true),off=dv.getUint32(o+12,true);
    if(!best||w*h>best.w*best.h)best={w,h,size,off};
  }
  if(!best)throw new Error('ICOの中身が空です');
  const data=new Uint8Array(buf,best.off,best.size);
  const isPng=data[0]===0x89&&data[1]===0x50;
  if(isPng){
    const url=URL.createObjectURL(new Blob([data],{type:'image/png'}));
    try{
      const img=new Image();
      await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=url});
      const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
      c.getContext('2d').drawImage(img,0,0);return c;
    }finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
  }
  // BMP形式（BITMAPINFOHEADER、高さはマスク込みで2倍）
  const bdv=new DataView(buf,best.off,best.size);
  const headerSize=bdv.getUint32(0,true);
  const bw=bdv.getInt32(4,true),bh=Math.abs(bdv.getInt32(8,true))/2;
  const bpp=bdv.getUint16(14,true);
  if(![24,32].includes(bpp))throw new Error('未対応のICOビット深度です');
  const pxBytes=bpp/8,rowBytes=Math.ceil(bw*pxBytes/4)*4;
  const rgba=new Uint8ClampedArray(bw*bh*4);
  let hasAlpha=false;
  for(let y=0;y<bh;y++){
    const srcY=bh-1-y;
    for(let x=0;x<bw;x++){
      const o=headerSize+srcY*rowBytes+x*pxBytes;
      const a=bpp===32?bdv.getUint8(o+3):255;
      if(a)hasAlpha=true;
      rgba.set([bdv.getUint8(o+2),bdv.getUint8(o+1),bdv.getUint8(o),a],(y*bw+x)*4);
    }
  }
  if(!hasAlpha)for(let i=3;i<rgba.length;i+=4)rgba[i]=255;
  return canvasFromRGBA(bw,bh,rgba);
}
async function decodeImage(file){
  const ext=extOf(file.name);
  if(ext==='tiff'||ext==='tif')return decodeTiff(file);
  if(ext==='tga')return decodeTga(file);
  if(['ppm','pgm','pbm'].includes(ext))return decodePnm(file,ext);
  if(ext==='ico'||ext==='cur')return decodeIco(file);
  if(ext==='dds')return decodeDds(file);
  if(ext==='pcx')return decodePcx(file);
  if(ext==='wbmp')return decodeWbmp(file);
  throw new Error('未対応の画像形式です');
}

/* ===== アーカイブ展開（TAR/GZ/TGZ） ===== */
function parseTar(bytes){
  const files=[];const dec=new TextDecoder('utf-8');
  let p=0;
  while(p+512<=bytes.length){
    const header=bytes.subarray(p,p+512);
    if(header.every(b=>b===0))break;
    const name=dec.decode(header.subarray(0,100)).replace(/\0.*$/,'');
    const prefix=dec.decode(header.subarray(345,500)).replace(/\0.*$/,'');
    const sizeStr=dec.decode(header.subarray(124,136)).replace(/\0.*$/,'').trim();
    const size=parseInt(sizeStr,8)||0;
    const type=String.fromCharCode(header[156]||48);
    const data=bytes.subarray(p+512,p+512+size);
    const full=prefix?prefix+'/'+name:name;
    if((type==='0'||type==='\0')&&name&&!name.endsWith('/'))
      files.push({name:full.split('/').pop(),path:full,blob:new Blob([data.slice()])});
    p+=512+Math.ceil(size/512)*512;
  }
  return files;
}
async function extractArchive(file){
  const ext=extOf(file.name);
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(ext==='tar'){
    const files=parseTar(bytes);
    if(!files.length)throw new Error('TARの中身が空です');
    return files;
  }
  if(ext==='bz2'||ext==='xz'||/\.tar\.(bz2|xz)$/i.test(file.name)){
    let un;
    if(ext==='bz2'||/\.bz2$/i.test(file.name)){
      const mod=await import('https://cdn.jsdelivr.net/npm/seek-bzip@2.0.0/+esm');
      const Bunzip=mod.Bunzip||(mod.default&&mod.default.Bunzip)||mod.default;
      un=new Uint8Array(Bunzip.decode(bytes));
    }else{
      const mod=await import('https://cdn.jsdelivr.net/npm/xz-decompress@0.2.3/+esm');
      const XzReadableStream=(mod.default&&mod.default.XzReadableStream)||mod.XzReadableStream;
      const stream=new XzReadableStream(new Blob([bytes]).stream());
      un=new Uint8Array(await new Response(stream).arrayBuffer());
    }
    if(/\.tar\.(bz2|xz)$/i.test(file.name)){
      const files=parseTar(un);
      if(!files.length)throw new Error('アーカイブの中身が空です');
      return files;
    }
    return[{name:baseOf(file.name)||'extracted',blob:new Blob([un])}];
  }
  await loadScript(CDN.fflate);
  const un=window.fflate.gunzipSync(bytes);
  if(ext==='tgz'||file.name.toLowerCase().endsWith('.tar.gz')){
    const files=parseTar(un);
    if(!files.length)throw new Error('アーカイブの中身が空です');
    return files;
  }
  // 単体GZ: 中身をそのまま1ファイルとして返す
  return[{name:baseOf(file.name)||'extracted',blob:new Blob([un])}];
}
async function createTarGz(jobs){
  await loadScript(CDN.fflate);
  const enc=new TextEncoder();
  const chunks=[];
  const octal=(v,len)=>v.toString(8).padStart(len-1,'0')+'\0';
  for(const job of jobs){
    const data=new Uint8Array(await job.file.arrayBuffer());
    let name=job.file.name;
    if(enc.encode(name).length>100)name=name.slice(-100);
    const header=new Uint8Array(512);
    header.set(enc.encode(name).subarray(0,100),0);
    header.set(enc.encode(octal(0o644,8)),100);
    header.set(enc.encode(octal(0,8)),108);
    header.set(enc.encode(octal(0,8)),116);
    header.set(enc.encode(octal(data.length,12)),124);
    header.set(enc.encode(octal(Math.floor(Date.now()/1000),12)),136);
    header.fill(0x20,148,156);
    header[156]=0x30; // '0'
    header.set(enc.encode('ustar\0'),257);
    let sum=0;for(const b of header)sum+=b;
    header.set(enc.encode(sum.toString(8).padStart(6,'0')+'\0 '),148);
    chunks.push(header,data);
    const pad=(512-data.length%512)%512;
    if(pad)chunks.push(new Uint8Array(pad));
  }
  chunks.push(new Uint8Array(1024));
  const total=chunks.reduce((a,c)=>a+c.length,0);
  const tar=new Uint8Array(total);let p=0;
  for(const c of chunks){tar.set(c,p);p+=c.length}
  const gz=window.fflate.gzipSync(tar,{level:6});
  return[{blob:new Blob([gz],{type:'application/gzip'}),name:'archive.tar.gz'}];
}

/* ===== 文書変換 ===== */
const escHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function mdToHtml(md){
  const lines=md.replace(/\r\n?/g,'\n').split('\n');
  const out=[];let inCode=false,inList=false,inOl=false;
  const inline=s=>escHtml(s)
    .replace(/`([^`]+)`/g,'<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g,'<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,'<a href="$2">$1</a>');
  const closeLists=()=>{if(inList){out.push('</ul>');inList=false}if(inOl){out.push('</ol>');inOl=false}};
  for(const line of lines){
    if(/^```/.test(line)){closeLists();out.push(inCode?'</code></pre>':'<pre><code>');inCode=!inCode;continue}
    if(inCode){out.push(escHtml(line));continue}
    const h=line.match(/^(#{1,6})\s+(.*)$/);
    if(h){closeLists();out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);continue}
    if(/^\s*[-*]\s+/.test(line)){if(!inList){closeLists();out.push('<ul>');inList=true}out.push('<li>'+inline(line.replace(/^\s*[-*]\s+/,''))+'</li>');continue}
    if(/^\s*\d+\.\s+/.test(line)){if(!inOl){closeLists();out.push('<ol>');inOl=true}out.push('<li>'+inline(line.replace(/^\s*\d+\.\s+/,''))+'</li>');continue}
    if(/^\s*(---|\*\*\*)\s*$/.test(line)){closeLists();out.push('<hr>');continue}
    if(/^\s*>\s?/.test(line)){closeLists();out.push('<blockquote>'+inline(line.replace(/^\s*>\s?/,''))+'</blockquote>');continue}
    if(!line.trim()){closeLists();continue}
    closeLists();out.push('<p>'+inline(line)+'</p>');
  }
  if(inCode)out.push('</code></pre>');
  closeLists();
  return out.join('\n');
}
function htmlDoc(title,bodyHtml){
  return '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8"><title>'+escHtml(title)+'</title></head><body>\n'+bodyHtml+'\n</body></html>';
}
function textToPdfBlob(text,title){
  // 日本語フォント埋め込みなしで済むよう、テキストを描画した画像をPDF化する
  const {jsPDF}=window.jspdf;
  const W=1240,H=1754,margin=90,lineH=42,fontPx=30;
  const lines=[];
  const measure=document.createElement('canvas').getContext('2d');
  measure.font=fontPx+'px sans-serif';
  for(const raw of text.replace(/\r\n?/g,'\n').split('\n')){
    if(!raw){lines.push('');continue}
    let cur='';
    for(const ch of raw){
      if(measure.measureText(cur+ch).width>W-margin*2&&cur){lines.push(cur);cur=ch}
      else cur+=ch;
    }
    lines.push(cur);
  }
  const perPage=Math.floor((H-margin*2)/lineH);
  const pdf=new jsPDF({unit:'px',format:[W,H],hotfix:'px_scaling'});
  for(let pg=0;pg*perPage<Math.max(lines.length,1);pg++){
    if(pg>0)pdf.addPage([W,H]);
    const c=document.createElement('canvas');c.width=W;c.height=H;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#111';ctx.font=fontPx+'px sans-serif';ctx.textBaseline='top';
    lines.slice(pg*perPage,(pg+1)*perPage).forEach((l,i)=>ctx.fillText(l,margin,margin+i*lineH));
    pdf.addImage(c.toDataURL('image/jpeg',0.9),'JPEG',0,0,W,H);
  }
  return pdf.output('blob');
}
function parseCsv(text){
  const rows=[];let row=[],cur='',inQ=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(inQ){
      if(ch==='"'){if(text[i+1]==='"'){cur+='"';i++}else inQ=false}
      else cur+=ch;
    }else if(ch==='"')inQ=true;
    else if(ch===','){row.push(cur);cur=''}
    else if(ch==='\n'){row.push(cur);rows.push(row);row=[];cur=''}
    else if(ch!=='\r')cur+=ch;
  }
  if(cur!==''||row.length){row.push(cur);rows.push(row)}
  return rows;
}

/* ===== HTML変換（PDF/PNG/TXT） =====
   外部リソース・スクリプトを除去してから sandbox iframe（スクリプト実行不可）で
   レンダリングし、html2canvas で画像化する。ファイル内容は送信されない。 */
function sanitizeHtml(html){
  const doc=new DOMParser().parseFromString(html,'text/html');
  doc.querySelectorAll('script,iframe,object,embed,link,base,frame,frameset,applet').forEach(el=>el.remove());
  doc.querySelectorAll('meta[http-equiv]').forEach(el=>el.remove());
  doc.querySelectorAll('style').forEach(el=>{
    el.textContent=el.textContent.replace(/@import[^;]+;/gi,'').replace(/url\(\s*['"]?(?:https?:)?\/\/[^)]*\)/gi,'none');
  });
  doc.querySelectorAll('*').forEach(el=>{
    [...el.attributes].forEach(a=>{
      const n=a.name.toLowerCase(),v=a.value.trim();
      if(n.startsWith('on')||n==='srcset'||n==='poster')el.removeAttribute(a.name);
      else if((n==='href'||n==='src'||n==='action'||n==='background'||n==='data')&&
        (/^(?:https?:)?\/\//i.test(v)||/^javascript:/i.test(v)||/^vbscript:/i.test(v)))el.removeAttribute(a.name);
      else if(n==='style')el.setAttribute('style',v.replace(/url\(\s*['"]?(?:https?:)?\/\/[^)]*\)/gi,'none'));
    });
  });
  return '<!DOCTYPE html>\n'+doc.documentElement.outerHTML;
}
async function renderHtmlCanvas(html,scale){
  await loadScript(CDN.html2canvas);
  const clean=sanitizeHtml(html).replace(/<\/head>/i,'<style>html,body{margin:0;padding:0;background:#fff}</style></head>');
  const iframe=document.createElement('iframe');
  iframe.setAttribute('sandbox','allow-same-origin'); // スクリプトは実行されない
  iframe.style.cssText='position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;background:#fff';
  iframe.srcdoc=clean;
  document.body.appendChild(iframe);
  try{
    await new Promise((res,rej)=>{
      const to=setTimeout(()=>rej(new Error('HTMLの読み込みがタイムアウトしました')),15000);
      iframe.onload=()=>{clearTimeout(to);res()};
    });
    const idoc=iframe.contentDocument;
    await new Promise(r=>setTimeout(r,300));
    const h=Math.min(Math.max(idoc.documentElement.scrollHeight,idoc.body?idoc.body.scrollHeight:0,1123),30000);
    iframe.style.height=h+'px';
    await new Promise(r=>setTimeout(r,100));
    return await window.html2canvas(idoc.body,{width:794,height:h,windowWidth:794,windowHeight:h,scale:scale||1.5,logging:false,useCORS:false,backgroundColor:'#ffffff'});
  }finally{iframe.remove()}
}
async function convertHtml(job){
  const base=baseOf(job.file.name),target=job.target;
  const html=await job.file.text();
  if(target==='txt'){
    const doc=new DOMParser().parseFromString(html,'text/html');
    doc.querySelectorAll('script,style,noscript').forEach(el=>el.remove());
    const text=(doc.body?doc.body.innerText||doc.body.textContent:'').replace(/\n{3,}/g,'\n\n').trim();
    return[{blob:new Blob([text],{type:'text/plain'}),name:base+'.txt'}];
  }
  const canvas=await renderHtmlCanvas(html,target==='png'?2:1.5);
  if(target==='png'){
    const blob=await new Promise(r=>canvas.toBlob(r,'image/png'));
    return[{blob,name:base+'.png'}];
  }
  // PDF: A4に合わせて縦に分割
  if(!window.jspdf)await loadScript(CDN.jspdf);
  const {jsPDF}=window.jspdf;
  const pdf=new jsPDF({unit:'pt',format:'a4'});
  const pageW=595.28,pageH=841.89;
  const sliceH=Math.floor(canvas.width*pageH/pageW);
  for(let y=0,page=0;y<canvas.height;y+=sliceH,page++){
    if(page>0)pdf.addPage();
    const h=Math.min(sliceH,canvas.height-y);
    const c=document.createElement('canvas');c.width=canvas.width;c.height=h;
    const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,h);
    ctx.drawImage(canvas,0,y,canvas.width,h,0,0,canvas.width,h);
    pdf.addImage(c.toDataURL('image/jpeg',0.92),'JPEG',0,0,pageW,pageW*h/canvas.width);
  }
  return[{blob:pdf.output('blob'),name:base+'.pdf'}];
}

async function convertDoc(job){
  const ext=extOf(job.file.name),target=job.target,base=baseOf(job.file.name);
  if(ext==='html'||ext==='htm')return convertHtml(job);
  if(ext==='docx'){
    await loadScript(CDN.mammoth);
    const buf=await job.file.arrayBuffer();
    if(target==='html'){
      const r=await window.mammoth.convertToHtml({arrayBuffer:buf});
      return[{blob:new Blob([htmlDoc(base,r.value)],{type:'text/html'}),name:base+'.html'}];
    }
    const r=await window.mammoth.extractRawText({arrayBuffer:buf});
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(r.value,base),name:base+'.pdf'}]}
    return[{blob:new Blob([r.value],{type:'text/plain'}),name:base+'.txt'}];
  }
  if(ext==='xlsx'||ext==='xls'){
    await loadScript(CDN.xlsx);
    const wb=window.XLSX.read(await job.file.arrayBuffer(),{type:'array'});
    const ws=wb.Sheets[wb.SheetNames[0]];
    if(target==='json'){
      const rows=window.XLSX.utils.sheet_to_json(ws,{defval:''});
      return[{blob:new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}),name:base+'.json'}];
    }
    const csv=window.XLSX.utils.sheet_to_csv(ws);
    return[{blob:new Blob(['\ufeff'+csv],{type:'text/csv'}),name:base+'.csv'}];
  }
  if(ext==='csv'){
    const text=await job.file.text();
    const rows=parseCsv(text);
    if(target==='json'){
      const head=rows[0]||[];
      const objs=rows.slice(1).filter(r=>r.some(c=>c!=='')).map(r=>{
        const o={};head.forEach((h,i)=>o[h]=r[i]!==undefined?r[i]:'');return o;
      });
      return[{blob:new Blob([JSON.stringify(objs,null,2)],{type:'application/json'}),name:base+'.json'}];
    }
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(rows.map(r=>r.join('\t')).join('\n'),base),name:base+'.pdf'}]}
    await loadScript(CDN.xlsx);
    const ws=window.XLSX.utils.aoa_to_sheet(rows);
    const wb=window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb,ws,'Sheet1');
    const out=window.XLSX.write(wb,{bookType:'xlsx',type:'array'});
    return[{blob:new Blob([out],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name:base+'.xlsx'}];
  }
  if(ext==='md'||ext==='markdown'){
    const text=await job.file.text();
    if(target==='html')return[{blob:new Blob([htmlDoc(base,mdToHtml(text))],{type:'text/html'}),name:base+'.html'}];
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(text,base),name:base+'.pdf'}]}
    return[{blob:new Blob([text.replace(/[#>*`\-]/g,'')],{type:'text/plain'}),name:base+'.txt'}];
  }
  if(ext==='txt'){
    const text=await job.file.text();
    if(target==='html')return[{blob:new Blob([htmlDoc(base,'<pre>'+escHtml(text)+'</pre>')],{type:'text/html'}),name:base+'.html'}];
    if(!window.jspdf)await loadScript(CDN.jspdf);
    return[{blob:textToPdfBlob(text,base),name:base+'.pdf'}];
  }
  if(ext==='epub'){
    const zip=await window.JSZip.loadAsync(job.file);
    let spine=[];
    const container=zip.file('META-INF/container.xml');
    if(container){
      const cx=await container.async('text');
      const opfPath=(cx.match(/full-path="([^"]+)"/)||[])[1];
      if(opfPath&&zip.file(opfPath)){
        const opf=await zip.file(opfPath).async('text');
        const dir=opfPath.includes('/')?opfPath.slice(0,opfPath.lastIndexOf('/')+1):'';
        const items={};
        for(const m of opf.matchAll(/<item[^>]+id="([^"]+)"[^>]+href="([^"]+)"/g))items[m[1]]=m[2];
        for(const m of opf.matchAll(/<item[^>]+href="([^"]+)"[^>]+id="([^"]+)"/g))items[m[2]]=m[1];
        for(const m of opf.matchAll(/<itemref[^>]+idref="([^"]+)"/g))
          if(items[m[1]])spine.push(dir+decodeURIComponent(items[m[1]]));
      }
    }
    if(!spine.length)
      spine=Object.keys(zip.files).filter(p=>/\.x?html?$/i.test(p)).sort();
    const parts=[];
    for(const path of spine){
      const entry=zip.file(path);
      if(!entry)continue;
      const html=await entry.async('text');
      if(target==='html'){
        const body=(html.match(/<body[^>]*>([\s\S]*)<\/body>/i)||[])[1]||html;
        parts.push(body);
      }else{
        const doc=new DOMParser().parseFromString(html,'text/html');
        parts.push((doc.body?doc.body.textContent:'').replace(/\n{3,}/g,'\n\n').trim());
      }
    }
    if(!parts.length)throw new Error('EPUBの本文を読み取れませんでした');
    if(target==='html')
      return[{blob:new Blob([htmlDoc(base,parts.join('\n<hr>\n'))],{type:'text/html'}),name:base+'.html'}];
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(parts.join('\n\n'),base),name:base+'.pdf'}]}
    return[{blob:new Blob([parts.join('\n\n')],{type:'text/plain'}),name:base+'.txt'}];
  }
  if(ext==='odt'){
    const zip=await window.JSZip.loadAsync(job.file);
    const entry=zip.file('content.xml');
    if(!entry)throw new Error('ODTを読み取れませんでした');
    const xml=await entry.async('text');
    const text=xml
      .replace(/<text:p[^>]*>/g,'\n').replace(/<text:h[^>]*>/g,'\n')
      .replace(/<[^>]+>/g,'')
      .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&')
      .replace(/\n{3,}/g,'\n\n').trim();
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(text,base),name:base+'.pdf'}]}
    return[{blob:new Blob([text],{type:'text/plain'}),name:base+'.txt'}];
  }
  return convertDocExtra(job);
}

/* ===== フォント変換（fonteditor-core） ===== */
async function convertFont(job){
  const ext=extOf(job.file.name),target=job.target,base=baseOf(job.file.name);
  // fonteditor-coreはOTF(CFF)書き出し未対応のため、OTFは入力のみ対応
  if(target==='otf')throw new Error('OTF形式への変換には対応していません。変換先にTTF・WOFF・WOFF2をお選びください');
  if(ext==='woff2'||target==='woff2'){
    const mod=await import('https://cdn.jsdelivr.net/npm/woff2-encoder@2.0.0/+esm');
    const wawoff=mod.default||mod;
    const buf=new Uint8Array(await job.file.arrayBuffer());
    if(target==='woff2'){
      let sfnt=buf;
      if(ext==='woff'){
        // WOFF→SFNTはfonteditor-core経由
        const fe=await import('https://cdn.jsdelivr.net/npm/fonteditor-core@2.6.3/+esm');
        const Font=fe.Font||(fe.default&&fe.default.Font);
        const f=Font.create(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength),{type:'woff'});
        const out=f.write({type:'ttf'});
        sfnt=out instanceof ArrayBuffer?new Uint8Array(out):new Uint8Array(out.buffer||out);
      }
      const comp=await wawoff.compress(sfnt);
      return[{blob:new Blob([comp],{type:'font/woff2'}),name:base+'.woff2'}];
    }
    const dec=await wawoff.decompress(buf);
    const sfnt=dec instanceof Uint8Array?dec:new Uint8Array(dec);
    if(target==='ttf')
      return[{blob:new Blob([sfnt],{type:'font/ttf'}),name:base+'.ttf'}];
    const fe=await import('https://cdn.jsdelivr.net/npm/fonteditor-core@2.6.3/+esm');
    const Font=fe.Font||(fe.default&&fe.default.Font);
    const f=Font.create(sfnt.buffer.slice(sfnt.byteOffset,sfnt.byteOffset+sfnt.byteLength),{type:'ttf'});
    const out=f.write({type:target});
    const bytes=out instanceof ArrayBuffer?new Uint8Array(out):new Uint8Array(out.buffer||out);
    return[{blob:new Blob([bytes],{type:'font/woff'}),name:base+'.'+target}];
  }
  const mod=await import('https://cdn.jsdelivr.net/npm/fonteditor-core@2.6.3/+esm');
  const Font=mod.Font||(mod.default&&mod.default.Font);
  if(!Font)throw new Error('フォントライブラリの読み込みに失敗しました');
  const buf=await job.file.arrayBuffer();
  let font,out;
  try{
    font=Font.create(buf,{type:ext,subset:[],hinting:true,compound2simple:false});
    out=font.write({type:target,hinting:true});
  }catch(e){throw new Error('フォントを変換できませんでした。ファイルが壊れているか、対応していないフォント形式の可能性があります')}
  const bytes=out instanceof ArrayBuffer?new Uint8Array(out):new Uint8Array(out.buffer||out);
  const mime={ttf:'font/ttf',woff:'font/woff'}[target]||'application/octet-stream';
  return[{blob:new Blob([bytes],{type:mime}),name:base+'.'+target}];
}


/* ===== 追加画像デコード（DDS/PCX/CUR/WBMP）・TIFF/ICOエンコード ===== */
async function decodeDds(file){
  const b=new Uint8Array(await file.arrayBuffer());
  if(b.length<128||String.fromCharCode(b[0],b[1],b[2],b[3])!=='DDS ')throw new Error('DDSを読み取れませんでした');
  const dv=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const h=dv.getUint32(12,true),w=dv.getUint32(16,true);
  const pfFlags=dv.getUint32(80,true);
  const fourCC=String.fromCharCode(b[84],b[85],b[86],b[87]);
  if(!w||!h||w>16384||h>16384)throw new Error('DDSの寸法が不正です');
  const rgba=new Uint8ClampedArray(w*h*4);
  if(pfFlags&0x4){ // DDPF_FOURCC
    const blockSize=fourCC==='DXT1'?8:16;
    if(!['DXT1','DXT3','DXT5'].includes(fourCC))throw new Error('未対応のDDS圧縮形式です（'+fourCC+'）');
    const expand565=v=>[((v>>11)&31)*255/31,((v>>5)&63)*255/63,(v&31)*255/31];
    let p=128;
    for(let by=0;by<h;by+=4)for(let bx=0;bx<w;bx+=4){
      let alphas=new Array(16).fill(255);
      if(fourCC==='DXT3'){
        for(let i=0;i<16;i++){const byte=b[p+(i>>1)];alphas[i]=((i&1)?(byte>>4):(byte&15))*17}
        p+=8;
      }else if(fourCC==='DXT5'){
        const a0=b[p],a1=b[p+1];const table=[a0,a1];
        if(a0>a1)for(let i=1;i<7;i++)table.push(Math.round(((7-i)*a0+i*a1)/7));
        else{for(let i=1;i<5;i++)table.push(Math.round(((5-i)*a0+i*a1)/5));table.push(0,255)}
        let bits=0n;for(let i=0;i<6;i++)bits|=BigInt(b[p+2+i])<<BigInt(8*i);
        for(let i=0;i<16;i++)alphas[i]=table[Number((bits>>BigInt(3*i))&7n)];
        p+=8;
      }
      const c0=dv.getUint16(p,true),c1=dv.getUint16(p+2,true);
      const col0=expand565(c0),col1=expand565(c1);
      const cols=[col0,col1];
      if(c0>c1||fourCC!=='DXT1')cols.push(col0.map((v,i)=>Math.round((2*v+col1[i])/3)),col0.map((v,i)=>Math.round((v+2*col1[i])/3)));
      else cols.push(col0.map((v,i)=>Math.round((v+col1[i])/2)),[0,0,0]);
      const idx=dv.getUint32(p+4,true);
      for(let i=0;i<16;i++){
        const x=bx+(i&3),y=by+(i>>2);
        if(x>=w||y>=h)continue;
        const sel=(idx>>(2*i))&3;
        const a=(fourCC==='DXT1'&&c0<=c1&&sel===3)?0:alphas[i];
        rgba.set([cols[sel][0],cols[sel][1],cols[sel][2],a],(y*w+x)*4);
      }
      p+=8;
    }
    return canvasFromRGBA(w,h,rgba);
  }
  // 非圧縮RGB/RGBA
  const bitCount=dv.getUint32(88,true);
  const masks=[dv.getUint32(92,true),dv.getUint32(96,true),dv.getUint32(100,true),dv.getUint32(104,true)];
  if(![24,32].includes(bitCount))throw new Error('未対応のDDSビット深度です');
  const shift=m=>{let s=0;m=m>>>0;while(m&&!(m&1)){m>>>=1;s++}return s};
  const bits=m=>{let n=0;m=m>>>0;while(m){n+=m&1;m>>>=1}return n};
  const pxBytes=bitCount/8;
  for(let i=0;i<w*h;i++){
    const o=128+i*pxBytes;
    let v=0;for(let k=0;k<pxBytes;k++)v|=b[o+k]<<(8*k);
    const ch=m=>m?Math.round(((v&m)>>>shift(m))*255/((1<<bits(m))-1)):255;
    rgba.set([ch(masks[0]),ch(masks[1]),ch(masks[2]),masks[3]?ch(masks[3]):255],i*4);
  }
  return canvasFromRGBA(w,h,rgba);
}
async function decodePcx(file){
  const b=new Uint8Array(await file.arrayBuffer());
  if(b.length<128||b[0]!==0x0A)throw new Error('PCXを読み取れませんでした');
  const dv=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const encoding=b[2],bpp=b[3];
  const xmin=dv.getUint16(4,true),ymin=dv.getUint16(6,true);
  const xmax=dv.getUint16(8,true),ymax=dv.getUint16(10,true);
  const planes=b[65],bytesPerLine=dv.getUint16(66,true);
  const w=xmax-xmin+1,h=ymax-ymin+1;
  if(w<=0||h<=0||w>16384||h>16384)throw new Error('PCXの寸法が不正です');
  const rgba=new Uint8ClampedArray(w*h*4);
  // RLE展開して全プレーン分の生データにする
  const raw=new Uint8Array(bytesPerLine*planes*h);
  let p=128,q=0;
  if(encoding===1){
    while(q<raw.length&&p<b.length){
      const v=b[p++];
      if((v&0xC0)===0xC0){const count=v&0x3F,val=b[p++];for(let i=0;i<count&&q<raw.length;i++)raw[q++]=val}
      else raw[q++]=v;
    }
  }else raw.set(b.subarray(128,128+raw.length));
  // パレット（256色は末尾768バイト、16色はヘッダ内）
  let palette=null;
  if(bpp===8&&planes===1&&b.length>=769&&b[b.length-769]===0x0C){
    palette=[];const o=b.length-768;
    for(let i=0;i<256;i++)palette.push([b[o+i*3],b[o+i*3+1],b[o+i*3+2]]);
  }else if(bpp<=4){
    palette=[];for(let i=0;i<16;i++)palette.push([b[16+i*3],b[17+i*3],b[18+i*3]]);
  }
  for(let y=0;y<h;y++){
    const rowOff=y*bytesPerLine*planes;
    for(let x=0;x<w;x++){
      let r,g,bl,a=255;
      if(bpp===8&&planes>=3){
        r=raw[rowOff+x];g=raw[rowOff+bytesPerLine+x];bl=raw[rowOff+bytesPerLine*2+x];
        if(planes>=4)a=raw[rowOff+bytesPerLine*3+x];
      }else if(bpp===8&&planes===1){
        const idx=raw[rowOff+x];
        const c=palette?palette[idx]:[idx,idx,idx];r=c[0];g=c[1];bl=c[2];
      }else if(bpp===1&&planes>=3){
        const byteIdx=x>>3,bit=7-(x&7);
        let idx=0;
        for(let pl=0;pl<planes;pl++)idx|=((raw[rowOff+pl*bytesPerLine+byteIdx]>>bit)&1)<<pl;
        const c=palette?palette[idx]:[idx*17,idx*17,idx*17];r=c[0];g=c[1];bl=c[2];
      }else if(bpp===1&&planes===1){
        const v=((raw[rowOff+(x>>3)]>>(7-(x&7)))&1)?255:0;r=g=bl=v;
      }else throw new Error('未対応のPCX形式です');
      rgba.set([r,g,bl,a],(y*w+x)*4);
    }
  }
  return canvasFromRGBA(w,h,rgba);
}
async function decodeWbmp(file){
  const b=new Uint8Array(await file.arrayBuffer());
  let p=0;
  const readVar=()=>{let v=0;while(p<b.length){const byte=b[p++];v=(v<<7)|(byte&0x7F);if(!(byte&0x80))break}return v};
  const type=readVar();
  if(type!==0)throw new Error('未対応のWBMP形式です');
  readVar(); // fixed header
  const w=readVar(),h=readVar();
  if(!w||!h||w>16384||h>16384)throw new Error('WBMPの寸法が不正です');
  const rgba=new Uint8ClampedArray(w*h*4);
  const rowBytes=Math.ceil(w/8);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const byte=b[p+y*rowBytes+(x>>3)]||0;
    const v=((byte>>(7-(x&7)))&1)?255:0; // WBMPは1=白
    rgba.set([v,v,v,255],(y*w+x)*4);
  }
  return canvasFromRGBA(w,h,rgba);
}
function encodeTiff(canvas){
  const w=canvas.width,h=canvas.height;
  const ctx=canvas.getContext('2d');
  const data=ctx.getImageData(0,0,w,h).data;
  const headerSize=8,stripOffset=headerSize+2+12*12+4+8; // IFD後ろにBitsPerSample配列
  const total=stripOffset+w*h*4;
  const buf=new ArrayBuffer(total);
  const dv=new DataView(buf);const u8=new Uint8Array(buf);
  u8[0]=0x49;u8[1]=0x49;dv.setUint16(2,42,true);dv.setUint32(4,headerSize,true);
  const entries=[
    [256,4,1,w],[257,4,1,h],[258,3,4,headerSize+2+12*12+4],
    [259,3,1,1],[262,3,1,2],[273,4,1,stripOffset],
    [277,3,1,4],[278,4,1,h],[279,4,1,w*h*4],
    [284,3,1,1],[338,3,1,2],[339,3,4,headerSize+2+12*12+4],
  ];
  dv.setUint16(headerSize,entries.length,true);
  entries.forEach((e,i)=>{
    const o=headerSize+2+i*12;
    dv.setUint16(o,e[0],true);dv.setUint16(o+2,e[1],true);
    dv.setUint32(o+4,e[2],true);
    if(e[1]===3&&e[2]===1)dv.setUint16(o+8,e[3],true);
    else dv.setUint32(o+8,e[3],true);
  });
  dv.setUint32(headerSize+2+entries.length*12,0,true);
  const bpsOff=headerSize+2+entries.length*12+4;
  for(let i=0;i<4;i++)dv.setUint16(bpsOff+i*2,8,true);
  u8.set(data,stripOffset);
  return new Blob([buf],{type:'image/tiff'});
}
async function encodeIco(canvas){
  const size=Math.min(256,Math.max(canvas.width,canvas.height));
  const c=document.createElement('canvas');
  const scale=size/Math.max(canvas.width,canvas.height);
  c.width=Math.max(1,Math.round(canvas.width*scale));
  c.height=Math.max(1,Math.round(canvas.height*scale));
  c.getContext('2d').drawImage(canvas,0,0,c.width,c.height);
  const png=await new Promise(r=>c.toBlob(r,'image/png'));
  const pngBytes=new Uint8Array(await png.arrayBuffer());
  const buf=new ArrayBuffer(6+16+pngBytes.length);
  const dv=new DataView(buf);const u8=new Uint8Array(buf);
  dv.setUint16(0,0,true);dv.setUint16(2,1,true);dv.setUint16(4,1,true);
  u8[6]=c.width>=256?0:c.width;u8[7]=c.height>=256?0:c.height;
  dv.setUint16(10,1,true);dv.setUint16(12,32,true);
  dv.setUint32(14,pngBytes.length,true);dv.setUint32(18,22,true);
  u8.set(pngBytes,22);
  return new Blob([buf],{type:'image/x-icon'});
}

/* ===== 追加文書変換 ===== */
function rtfToText(rtf){
  let s=rtf.replace(/\r\n?/g,'\n');
  s=s.replace(/\{\\\*\\[^{}]*(\{[^{}]*\}[^{}]*)*\}/g,''); // 拡張グループ除去（簡易）
  s=s.replace(/\\'([0-9a-fA-F]{2})/g,(m,h)=>String.fromCharCode(parseInt(h,16)));
  s=s.replace(/\\u(-?\d+)\??/g,(m,n)=>String.fromCharCode(((+n)%65536+65536)%65536));
  s=s.replace(/\\par[d]?\b/g,'\n').replace(/\\line\b/g,'\n').replace(/\\tab\b/g,'\t');
  s=s.replace(/\\[a-zA-Z]+-?\d* ?/g,'').replace(/[{}]/g,'');
  return s.replace(/\n{3,}/g,'\n\n').trim();
}
function xmlTextExtract(xml,paraTags){
  let s=xml;
  for(const t of paraTags)s=s.replace(new RegExp('<'+t+'(\\s[^>]*)?>','g'),'\n');
  s=s.replace(/<[^>]+>/g,'')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')
    .replace(/&apos;/g,"'").replace(/&#(\d+);/g,(m,n)=>String.fromCharCode(+n)).replace(/&amp;/g,'&');
  return s.replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
async function convertDocExtra(job){
  const ext=extOf(job.file.name),target=job.target,base=baseOf(job.file.name);
  if(ext==='rtf'){
    const text=rtfToText(await job.file.text());
    if(target==='html')return[{blob:new Blob([htmlDoc(base,text.split('\n').map(l=>'<p>'+escHtml(l)+'</p>').join('\n'))],{type:'text/html'}),name:base+'.html'}];
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(text,base),name:base+'.pdf'}]}
    return[{blob:new Blob([text],{type:'text/plain'}),name:base+'.txt'}];
  }
  if(ext==='json'){
    const data=JSON.parse(await job.file.text());
    if(target==='csv'){
      const rows=Array.isArray(data)?data:[data];
      const keys=[...new Set(rows.flatMap(r=>r&&typeof r==='object'?Object.keys(r):['value']))];
      const cell=v=>{const s=v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
      const csv=[keys.join(','),...rows.map(r=>keys.map(k=>cell(r&&typeof r==='object'?r[k]:r)).join(','))].join('\n');
      return[{blob:new Blob(['\ufeff'+csv],{type:'text/csv'}),name:base+'.csv'}];
    }
    if(target==='xlsx'){
      await loadScript(CDN.xlsx);
      const ws=window.XLSX.utils.json_to_sheet(Array.isArray(data)?data:[data]);
      const wb=window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb,ws,'Sheet1');
      const out=window.XLSX.write(wb,{bookType:'xlsx',type:'array'});
      return[{blob:new Blob([out],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name:base+'.xlsx'}];
    }
    return[{blob:new Blob([JSON.stringify(data,null,2)],{type:'text/plain'}),name:base+'.txt'}];
  }
  if(ext==='tsv'){
    const text=await job.file.text();
    if(target==='json'){
      const rows=text.replace(/\r\n?/g,'\n').split('\n').filter(l=>l!=='').map(l=>l.split('\t'));
      const head=rows[0]||[];
      const objs=rows.slice(1).map(r=>{const o={};head.forEach((h,i)=>o[h]=r[i]!==undefined?r[i]:'');return o});
      return[{blob:new Blob([JSON.stringify(objs,null,2)],{type:'application/json'}),name:base+'.json'}];
    }
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(text,base),name:base+'.pdf'}]}
    const csv=text.replace(/\r\n?/g,'\n').split('\n').map(l=>l.split('\t').map(c=>/[",]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c).join(',')).join('\n');
    return[{blob:new Blob(['\ufeff'+csv],{type:'text/csv'}),name:base+'.csv'}];
  }
  if(ext==='pptx'||ext==='odp'){
    const zip=await window.JSZip.loadAsync(job.file);
    let text='';
    if(ext==='pptx'){
      const slides=Object.keys(zip.files).filter(p=>/^ppt\/slides\/slide\d+\.xml$/.test(p))
        .sort((a,b)=>(+a.match(/(\d+)/)[1])-(+b.match(/(\d+)/)[1]));
      const parts=[];
      for(const path of slides){
        const xml=await zip.file(path).async('text');
        parts.push(xmlTextExtract(xml,['a:p']));
      }
      text=parts.filter(Boolean).join('\n\n');
    }else{
      const entry=zip.file('content.xml');
      if(!entry)throw new Error('ODPを読み取れませんでした');
      text=xmlTextExtract(await entry.async('text'),['text:p','text:h']);
    }
    if(!text)throw new Error('テキストを読み取れませんでした');
    if(target==='pdf'){if(!window.jspdf)await loadScript(CDN.jspdf);return[{blob:textToPdfBlob(text,base),name:base+'.pdf'}]}
    return[{blob:new Blob([text],{type:'text/plain'}),name:base+'.txt'}];
  }
  if(ext==='ods'){
    const zip=await window.JSZip.loadAsync(job.file);
    const entry=zip.file('content.xml');
    if(!entry)throw new Error('ODSを読み取れませんでした');
    const xml=await entry.async('text');
    const rows=[];
    for(const rowM of xml.matchAll(/<table:table-row[^>]*>([\s\S]*?)<\/table:table-row>/g)){
      const cells=[];
      for(const cellM of rowM[1].matchAll(/<table:table-cell[^>]*?(?:\/>|>([\s\S]*?)<\/table:table-cell>)/g)){
        const inner=cellM[1]||'';
        const val=(inner.match(/office:value="([^"]*)"/)||[])[1];
        cells.push(val!==undefined?val:xmlTextExtract(inner,[]));
      }
      if(cells.some(c=>c!==''))rows.push(cells);
    }
    if(!rows.length)throw new Error('表データを読み取れませんでした');
    if(target==='json'){
      const head=rows[0];
      const objs=rows.slice(1).map(r=>{const o={};head.forEach((h,i)=>o[h]=r[i]!==undefined?r[i]:'');return o});
      return[{blob:new Blob([JSON.stringify(objs,null,2)],{type:'application/json'}),name:base+'.json'}];
    }
    const csv=rows.map(r=>r.map(c=>/[",\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c).join(',')).join('\n');
    return[{blob:new Blob(['\ufeff'+csv],{type:'text/csv'}),name:base+'.csv'}];
  }
  if(ext==='cbz'){
    const zip=await window.JSZip.loadAsync(job.file);
    const pages=Object.keys(zip.files)
      .filter(p=>/\.(png|jpe?g|webp|gif|bmp)$/i.test(p)&&!zip.files[p].dir).sort();
    if(!pages.length)throw new Error('CBZの中に画像が見つかりませんでした');
    if(target==='extract'){
      const out=[];
      for(const path of pages){
        const blob=await zip.file(path).async('blob');
        out.push({blob,name:path.split('/').pop()});
      }
      return out;
    }
    // PDF化
    if(!window.jspdf)await loadScript(CDN.jspdf);
    const {jsPDF}=window.jspdf;
    let pdf=null;
    for(const path of pages){
      const blob=await zip.file(path).async('blob');
      const bmp=await createImageBitmap(blob);
      const landscape=bmp.width>bmp.height;
      if(!pdf)pdf=new jsPDF({orientation:landscape?'landscape':'portrait',unit:'px',format:[bmp.width,bmp.height],hotfix:'px_scaling'});
      else pdf.addPage([bmp.width,bmp.height],landscape?'landscape':'portrait');
      const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
      const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
      ctx.drawImage(bmp,0,0);
      pdf.addImage(c.toDataURL('image/jpeg',0.9),'JPEG',0,0,bmp.width,bmp.height);
    }
    return[{blob:pdf.output('blob'),name:base+'.pdf'}];
  }
  throw new Error('未対応の文書形式です');
}

window.CPExt={decodeImage,extractArchive,createTarGz,convertDoc,convertFont,encodeTiff,encodeIco,
  IMAGE_EXTS:['tiff','tif','tga','ppm','pgm','pbm','ico','cur','dds','pcx','wbmp']};
})();
