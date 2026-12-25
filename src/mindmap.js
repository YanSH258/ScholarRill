// R4: a mind map drawn locally from a deep-reading result. No model call, no external library.
const Mindmap=(()=>{
  const S="http://www.w3.org/2000/svg";
  const GAPX=76,VGAP=10,PAD=18,LEAF_MAX=30;
  function groups(data){
    const m=new Map();
    for(const f of data.items){if(!m.has(f.topic))m.set(f.topic,[]);m.get(f.topic).push(f);}
    return [...m].map(([topic,items])=>({topic,items:items.slice(0,LEAF_MAX)}));
  }
  function draw(host,title,data,{folded=new Set(),onLeaf=()=>{},onToggle=()=>{},U}){
    const d=host.ownerDocument;
    U=U||LRUI.for(d.defaultView);
    const {h}=U;
    host.replaceChildren();
    const svg=d.createElementNS(S,"svg");
    svg.style.cssText="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible";
    const layer=h("div",null,svg);
    layer.style.cssText="position:relative;min-width:100%;min-height:100%";
    host.append(layer);
    // In a narrow side panel three columns cannot fit: the map grows downwards as an outline instead.
    const width0=host.clientWidth||400,narrow=width0<620,leafMax=narrow?Math.max(190,width0-PAD*2-40):320;
    const gs=groups(data),count=data.items.length;
    const root=h("div",{class:"node root",style:{left:PAD+"px",top:"0"}},U.short(title,22),h("small",null,count+" 条要点 · "+gs.length+" 个主题"));
    layer.append(root);
    const rows=gs.map(g=>{
      const topic=h("div",{class:"node topic",title:"点击折叠或展开",style:{left:"0",top:"0"}},U.short(g.topic,16),
        h("small",{class:"muted medium",style:{fontWeight:400}},g.items.length));
      topic.style.cursor="pointer";
      topic.addEventListener("click",()=>onToggle(g.topic));
      layer.append(topic);
      const open=!folded.has(g.topic);
      const leaves=g.items.map(f=>{
        const located=typeof f.page==="number";
        const leaf=h("div",{class:"node leaf"+(located?"":" muted"),style:{left:"0",top:"0",maxWidth:leafMax+"px",display:open?"":"none"}},
          U.short(f.claim,48),h("small",{class:located?"accent":"muted",style:{marginTop:"2px"}},located?"PDF p."+f.page+" ↗":"原文未定位"));
        if(located)leaf.addEventListener("click",()=>onLeaf(f));
        else leaf.title="原句未能在该页核对，请人工查找";
        layer.append(leaf);
        return {f,leaf};
      });
      return {...g,topic,leaves,open};
    });
    const rect=n=>({w:n.offsetWidth,h:n.offsetHeight});
    const rootR=rect(root),links=[];
    let leafW=0,topicW=0;
    for(const r of rows){const t=rect(r.topic);r.w=t.w;topicW=Math.max(topicW,t.w);for(const l of r.leaves)leafW=Math.max(leafW,rect(l.leaf).w);}
    let width,height,off=0;
    if(narrow){
      // root on top, then each topic and its points, indented down the panel
      const xT=PAD+16,xL=xT+18;
      let y=rootR.h+VGAP*2;
      for(const r of rows){
        const hT=rect(r.topic).h;
        r.x=xT;r.top=y;
        links.push([PAD+10,rootR.h,xT,y+hT/2]);
        y+=hT+VGAP/2;
        if(r.open)for(const l of r.leaves){
          const hh=rect(l.leaf).h;l.x=xL;l.top=y;
          links.push([xT+r.w,y+hh/2,xL,y+hh/2]);
          y+=hh+VGAP/2;
        }
        y+=VGAP*1.5;
      }
      const total=y-VGAP*1.5;
      width=Math.max(PAD+rootR.w,xT+topicW,xL+leafW)+PAD;
      off=Math.max(0,((host.clientHeight||0)-total)/2);
      root.style.top=off+"px";
      for(const r of rows){r.topic.style.left=r.x+"px";r.topic.style.top=r.top+off+"px";for(const l of r.leaves){l.leaf.style.left=l.x+"px";l.leaf.style.top=l.top+off+"px";}}
      height=Math.max(total+PAD,host.clientHeight||0);
    }else{
      const xTopic=PAD+rootR.w+GAPX,xLeaf=xTopic+topicW+GAPX;
      let y=PAD;
      for(const r of rows){
        const hT=rect(r.topic).h;
        const hs=r.open?r.leaves.map(l=>rect(l.leaf).h):[];
        const block=hs.length?hs.reduce((a,b)=>a+b,0)+VGAP*(hs.length-1):0;
        r.h=Math.max(hT,block);
        const top=y;
        r.x=xTopic;r.top=top+(r.h-hT)/2;
        let ly=top+Math.max(0,(r.h-block)/2);
        if(r.open)r.leaves.forEach((l,i)=>{
          l.x=xLeaf;l.top=ly;
          links.push([xTopic+r.w,top+(r.h-hT)/2+hT/2,xLeaf,ly+hs[i]/2]);
          ly+=hs[i]+VGAP;
        });
        r.cy=top+r.h/2;
        y+=r.h+VGAP;
      }
      const total=Math.max(y-VGAP,PAD*2+rootR.h);
      for(const r of rows)links.unshift([PAD+rootR.w,total/2,xTopic,r.cy]);
      width=xLeaf+leafW+PAD;
      off=Math.max(0,((host.clientHeight||0)-total)/2);
      root.style.top=(total-rootR.h)/2+off+"px";
      for(const r of rows){r.topic.style.left=r.x+"px";r.topic.style.top=r.top+off+"px";for(const l of r.leaves){l.leaf.style.left=l.x+"px";l.leaf.style.top=l.top+off+"px";}}
      height=Math.max(total+PAD,host.clientHeight||0);
    }
    layer.style.width=width+"px";layer.style.height=height+"px";
    svg.setAttribute("width",width);svg.setAttribute("height",height);
    svg.setAttribute("viewBox","0 0 "+width+" "+height);
    for(const [x0,y0,x1,y1] of links){
      const p=d.createElementNS(S,"path"),mx=(x0+x1)/2,a=y0+off,b=y1+off;
      p.setAttribute("d","M "+x0+" "+a+" C "+mx+" "+a+", "+mx+" "+b+", "+x1+" "+b);
      p.setAttribute("fill","none");p.setAttribute("stroke","var(--accent)");p.setAttribute("stroke-width","1.8");p.setAttribute("opacity","0.65");
      svg.append(p);
    }
    return {width,height};
  }
  // Static SVG for export: text is wrapped by an estimated width (CJK 12px, other 6.6px at 12px).
  const cjk=c=>/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(c);
  const wide=s=>[...s].reduce((a,c)=>a+(cjk(c)?12:6.6),0);
  const finish=(out,lines,cut)=>{
    if(!out.length)return [cut&&lines>0?["…"]:[""]];
    const kept=out.slice(0,lines),last=kept[kept.length-1];
    if((cut||out.length>lines)&&!last.endsWith("…"))kept[kept.length-1]=last.length>1?last.slice(0,-1)+"…":"…";
    return kept;
  };
  // Words wrap at spaces; a single word wider than the line is broken rather than overflow.
  function wrap(text,max,lines){
    const out=[];
    let line="",cut=false;
    const flush=()=>{
      if(!line.trim()){line="";return;}
      if(out.length===lines){cut=true;line="";return;}
      out.push(line.trim());line="";
    };
    for(const part of String(text).split(/(\s+)/)){
      if(!part)continue;
      if(/^\s+$/.test(part)){if(line)line+=" ";continue;}
      let rest=part;
      while(rest&&!cut){
        const room=max-wide(line);
        if(room<=0){flush();continue;}
        let n=0,w=0;
        while(n<rest.length&&w+wide(rest[n])<=room){w+=wide(rest[n]);n++;}
        if(!n){if(line.trim()){flush();continue;}n=1;}
        line+=rest.slice(0,n);
        rest=rest.slice(n);
        if(rest)flush();
      }
      if(cut)break;
    }
    flush();
    return finish(out,lines,cut);
  }
  function toSvg(title,data,{folded=new Set()}={}){
    const esc=Notes.esc,gs=groups(data);
    const W={root:170,topic:190,leaf:300},LH=16;
    const text=(x,y,lines,fill,weight)=>{
      return `<text x="${x}" y="${y}" font-size="12" font-weight="${weight||400}" fill="${fill}" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',system-ui,sans-serif">`+
        lines.map((l,i)=>`<tspan x="${x}" dy="${i?LH:0}">${esc(l)}</tspan>`).join("")+`</text>`;
    };
    const node=(x,y,w,h,kind)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${kind==="root"?"#0D7A5F":"#FFFFFF"}" stroke="${kind==="root"?"#0D7A5F":"rgba(0,0,0,.12)"}"/>`;
    const card=(kind,content,sub)=>{
      const lines=wrap(content,W[kind],kind==="leaf"?2:1),subLines=sub?wrap(sub,W[kind],1):[];
      return {lines,subLines,h:lines.length*LH+(subLines.length?subLines.length*LH+2:0)+16};
    };
    const root=card("root",title,data.items.length+" 条要点 · "+gs.length+" 个主题");
    const rows=gs.map(g=>{const open=!folded.has(g.topic);return {...g,open,t:card("topic",g.topic,""),leaves:open?g.items.map(f=>({f,c:card("leaf",f.claim,typeof f.page==="number"?"PDF p."+f.page:"原文未定位")})):[]};});
    const xTopic=W.root+GAPX,xLeaf=xTopic+W.topic+GAPX;
    let y=PAD;const parts=[],links=[];
    for(const r of rows){
      const block=r.leaves.length?r.leaves.reduce((a,l)=>a+l.c.h,0)+VGAP*(r.leaves.length-1):0;
      r.h=Math.max(r.t.h,block);const top=y;
      parts.push(node(xTopic,top+(r.h-r.t.h)/2,W.topic,r.t.h,"topic")+text(xTopic+10,top+(r.h-r.t.h)/2+15,r.t.lines,"#1D1D1F",600));
      let ly=top+Math.max(0,(r.h-block)/2);
      for(const l of r.leaves){
        parts.push(node(xLeaf,ly,W.leaf,l.c.h,"leaf")+text(xLeaf+10,ly+15,l.c.lines,"#1D1D1F",500)+text(xLeaf+10,ly+15+l.c.lines.length*LH+2,l.c.subLines,"#6E6E73",400));
        links.push([xTopic,top+(r.h-r.t.h)/2+r.t.h/2,xLeaf,ly+l.c.h/2]);
        ly+=l.c.h+VGAP;
      }
      r.cy=top+r.h/2;y+=r.h+VGAP;
    }
    const total=Math.max(y-VGAP,PAD*2+root.h),width=xLeaf+W.leaf+PAD;
    parts.unshift(node(PAD,(total-root.h)/2,W.root,root.h,"root")+text(PAD+10,(total-root.h)/2+15,root.lines,"#FFFFFF",600)+text(PAD+10,(total-root.h)/2+15+root.lines.length*LH+2,root.subLines,"#D7F5EC",400));
    for(const r of rows)links.unshift([PAD+W.root,total/2,xTopic,r.cy]);
    const path=([x0,y0,x1,y1])=>{const mx=(x0+x1)/2;return `<path d="M ${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}" fill="none" stroke="#0D7A5F" stroke-width="1.8" opacity="0.65"/>`;};
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${total+PAD}" viewBox="0 0 ${width} ${total+PAD}" font-family="-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',system-ui,sans-serif">${links.map(path).join("")}${parts.join("")}</svg>`;
  }
  return {draw,toSvg,groups,wrap,wide};
})();
