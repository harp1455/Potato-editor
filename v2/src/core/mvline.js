// Original typography layout for MV; compared with the existing uninterrupted kerning path by tests.
export const customLayout = o => o.mvFlow==='vertical' || !!o.mvSpacing || (o.mvLeading!=null && o.mvLeading!==1.25);
export const graphemes = l => typeof Intl.Segmenter === 'function' ?
  [...new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(l)].map(x=>x.segment) : Array.from(l);
export const textLayout = (o, text, fs, pad, measure) => {
  const vertical=o.mvFlow==='vertical', tracking=(o.mvSpacing||0)*fs, line=(o.mvLeading||1.25)*fs;
  // Avoid unbounded canvases for pasted scripts. The generic horizontal path isn't affected.
  let left=512;
  const rows=text.split('\n').slice(0,Math.max(1,Math.floor(8000/line))).map(s=>{
    const chars=graphemes(s.slice(0,1600)).slice(0,left);
    left-=chars.length;
    return chars.map(ch=>({ch,w:measure(ch)}));
  }).slice(0,Math.max(1,Math.floor(8000/line)));
  const width = r => r.reduce((a,q) => a + Math.max(q.w*.2,q.w+tracking),0);
  const step = Math.max(.5*fs,fs+tracking);
  const W=Math.ceil(Math.min(8192,pad*2+(vertical?fs+(rows.length-1)*line:Math.max(1,...rows.map(width)))));
  const H=Math.ceil(Math.min(8192,pad*2+(vertical?fs*.25+Math.max(1,...rows.map(r=>r.length))*step:fs*1.25+(rows.length-1)*line)));
  const list=[];
  rows.forEach((r,li)=>{
    let x=(W-width(r))/2, j=0;
    r.forEach((q,ci)=>{
      const u=vertical?W-pad-fs*.5-li*line:x+q.w/2;
      const v=vertical?(H-r.length*step)/2+(ci+.5)*step:pad+fs*.62+li*line;
      if(q.ch.trim() && u>0 && u<W && v>0 && v<H)list.push({ch:q.ch,w:q.w,x:u,y:v,li,j:j++});
      x+=Math.max(q.w*.2,q.w+tracking);
    });
  });
  return { W,H,list };
};
