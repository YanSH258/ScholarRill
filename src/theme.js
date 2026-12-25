// Apple-style design tokens and components. Plain CSS only: no external stylesheets or scripts.
const LRTheme=(()=>{
  const lightTokens=`--bg:#F5F5F7;--sidebar:rgba(238,238,242,.85);--card:#FFFFFF;--subtle:#F2F2F7;--seg-bg:rgba(118,118,128,.12);--seg-active:#FFFFFF;--text:#1D1D1F;--muted:#6E6E73;--tertiary:#86868B;--border:rgba(0,0,0,.07);--border-strong:rgba(0,0,0,.12);--accent:#0D7A5F;--accent-soft:rgba(13,122,95,.10);--blue:#0066CC;--blue-soft:rgba(0,102,204,.09);--amber:#B25E09;--amber-soft:rgba(255,149,0,.12);--glass:rgba(255,255,255,.82);--shadow-card:0 1px 3px rgba(0,0,0,.03),0 6px 20px rgba(0,0,0,.035);--shadow-pop:0 12px 36px rgba(0,0,0,.12),0 2px 6px rgba(0,0,0,.06);--shadow-seg:0 1px 3px rgba(0,0,0,.10),0 1px 1px rgba(0,0,0,.06);--primary:#0D7A5F;`;
  const darkTokens=`--bg:#161618;--sidebar:rgba(32,32,36,.88);--card:#222226;--subtle:#2C2C31;--seg-bg:rgba(118,118,128,.28);--seg-active:#3A3A40;--text:#F5F5F7;--muted:#A1A1A6;--tertiary:#7C7C82;--border:rgba(255,255,255,.08);--border-strong:rgba(255,255,255,.15);--accent:#2AC39B;--accent-soft:rgba(42,195,155,.15);--blue:#4DA3FF;--blue-soft:rgba(77,163,255,.15);--amber:#FFB340;--amber-soft:rgba(255,179,64,.15);--glass:rgba(38,38,42,.82);--shadow-card:0 2px 12px rgba(0,0,0,.25);--shadow-pop:0 16px 40px rgba(0,0,0,.50);--shadow-seg:0 1px 3px rgba(0,0,0,.35);--primary:#12987A;`;
  const css=`
.lr-ui{${lightTokens}color-scheme:light;font:12px/1.5 -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;letter-spacing:-.008em;color:var(--text);min-height:100%;display:flex;flex-direction:column}
.lr-ui.dark{${darkTokens}color-scheme:dark}
.lr-ui *,.lr-ui *::before,.lr-ui *::after{box-sizing:border-box}
.lr-ui [hidden]{display:none!important}
.lr-ui :focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.lr-ui ::-webkit-scrollbar{width:9px;height:9px}
.lr-ui ::-webkit-scrollbar-thumb{background:var(--border-strong);border-radius:9px;border:2px solid transparent;background-clip:content-box}
.lr-ui ::-webkit-scrollbar-track{background:transparent}
.lr-ui ::selection{background:var(--accent-soft)}
h1,h2,h3,p{margin:0}h1{font-size:18px;font-weight:600;letter-spacing:-.02em}h2{font-size:14px;font-weight:600}h3{font-size:14px;font-weight:600;line-height:1.4}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}
.card{background:var(--card);border:1px solid var(--border);box-shadow:var(--shadow-card);border-radius:12px}
.popover{background:var(--glass);backdrop-filter:blur(24px);border:1px solid var(--border-strong);box-shadow:var(--shadow-pop);border-radius:14px}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}.row.tight{gap:4px}.row.between{justify-content:space-between}.row.top{align-items:flex-start}.row.end{justify-content:flex-end}
.stack{display:flex;flex-direction:column;gap:10px;min-width:0}.stack.sm{gap:6px}.stack.lg{gap:16px}
.grow{flex:1;min-width:0}.fit{flex:none}
.muted{color:var(--muted)}.tertiary{color:var(--tertiary)}.accent{color:var(--accent)}.blue{color:var(--blue)}.amber{color:var(--amber)}
.semibold{font-weight:600}.medium{font-weight:500}.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.94em}
.ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.wrap{overflow-wrap:anywhere}.center{text-align:center}.small{font-size:12px}.lead{font-size:13px;line-height:1.55}
.seg{display:inline-flex;align-items:center;gap:2px;padding:2.5px;border-radius:9px;background:var(--seg-bg);max-width:100%;overflow-x:auto}
.seg>button{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border:0;border-radius:7px;background:transparent;color:var(--muted);font:inherit;font-size:12px;font-weight:500;white-space:nowrap;cursor:pointer;transition:all .18s cubic-bezier(.25,.1,.25,1)}
.seg>button:hover{color:var(--text)}
.seg>button.active{background:var(--seg-active);color:var(--text);box-shadow:var(--shadow-seg);font-weight:600}
.seg.wide{display:flex;width:100%}.seg.wide>button{flex:1;justify-content:center}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:6px 12px;border-radius:8px;border:1px solid transparent;background:var(--card);color:var(--text);font:inherit;font-size:12px;font-weight:500;white-space:nowrap;cursor:pointer;transition:all .15s ease;text-decoration:none}
.btn:hover{filter:brightness(1.06)}.btn:disabled{opacity:.45;cursor:default;filter:none}
.btn.primary{background:var(--primary);color:#fff;box-shadow:0 1px 2px rgba(13,122,95,.22),inset 0 1px 0 rgba(255,255,255,.15)}
.btn.secondary{background:var(--card);border-color:var(--border-strong);box-shadow:0 1px 1px rgba(0,0,0,.03)}.btn.secondary:hover{background:var(--subtle);filter:none}
.btn.ghost{background:transparent;border-color:transparent;color:var(--muted)}.btn.ghost:hover{background:var(--subtle);color:var(--text);filter:none}
.btn.link{background:none;border:0;color:var(--accent);padding:0;font-weight:500}.btn.link:hover{text-decoration:underline;filter:none}
.btn.sm{padding:4px 9px;font-size:12px}.btn.xs{padding:2px 7px;font-size:12px;border-radius:6px}
.btn.icon{width:26px;height:26px;padding:0;border-radius:8px}
.btn.round{width:28px;height:28px;padding:0;border-radius:50%;box-shadow:0 1px 2px rgba(0,0,0,.12)}
.input{background:var(--card);border:1px solid var(--border-strong);border-radius:8px;color:var(--text);font:inherit;padding:6px 10px;min-width:0;max-width:100%;transition:border-color .15s,box-shadow .15s}
.input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.input::placeholder{color:var(--tertiary)}
textarea.input{width:100%;resize:vertical;line-height:1.55}textarea.input.auto{resize:none;overflow:hidden;min-height:34px;max-height:180px}
select.input{cursor:pointer;padding-right:6px}
input[type=checkbox]{accent-color:var(--primary);width:14px;height:14px;margin:0;cursor:pointer;flex:none}
.switch{position:relative;display:inline-block;width:34px;height:20px;flex:none}
.switch input{position:absolute;opacity:0;width:0;height:0}
.switch i{position:absolute;inset:0;border-radius:999px;background:var(--seg-bg);transition:.2s;cursor:pointer}
.switch i:before{content:"";position:absolute;height:16px;width:16px;left:2px;bottom:2px;background:#fff;border-radius:50%;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:.2s}
.switch input:checked+i{background:var(--primary)}.switch input:checked+i:before{transform:translateX(14px)}
.switch input:focus-visible+i{outline:2px solid var(--accent);outline-offset:2px}
.pill{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:500;white-space:nowrap;background:var(--subtle);color:var(--muted);cursor:default}
.pill.accent,.pill.soft{background:var(--accent-soft);color:var(--accent)}.pill.blue{background:var(--blue-soft);color:var(--blue)}.pill.amber{background:var(--amber-soft);color:var(--amber)}
.pill.metric{border-radius:6px;background:var(--subtle);color:var(--muted);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.pill.score{background:var(--accent-soft);color:var(--accent);font-weight:600;font-variant-numeric:tabular-nums;padding:3px 10px}
.pill.solid{background:var(--card);color:var(--accent);border:1px solid var(--border);cursor:pointer}
.pill.dot:before{content:"";width:8px;height:8px;border-radius:50%;background:var(--accent)}
.pill button{border:0;background:none;padding:0;color:inherit;cursor:pointer;font:inherit;line-height:1}
.side{background:var(--sidebar);backdrop-filter:blur(20px);border-right:1px solid var(--border);padding:12px;display:flex;flex-direction:column;gap:22px;flex:none}
.side .group{display:flex;flex-direction:column;gap:2px}
.side .group>label{padding:0 10px;margin-bottom:6px;color:var(--tertiary);font-size:12px;font-weight:600}
.side button.item{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:var(--text);font:inherit;font-size:12px;font-weight:500;cursor:pointer;text-align:left;transition:all .12s}
.side button.item:hover{opacity:.8}.side button.item.active{background:var(--accent-soft);color:var(--accent);font-weight:600}
.side button.item .count{margin-left:auto;background:var(--accent-soft);color:var(--accent);padding:1px 8px;border-radius:999px;font-weight:600;font-variant-numeric:tabular-nums}
.side .foot{margin-top:auto;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:2px}
.brand{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:8px;background:var(--primary);color:#fff;font-weight:600;font-size:12px;flex:none}
.topbar{background:var(--sidebar);backdrop-filter:blur(20px);border-bottom:1px solid var(--border);padding:9px 16px}
.grp{background:var(--card);border:1px solid var(--border);border-radius:12px;overflow:hidden;box-shadow:var(--shadow-card)}
.grp>div{padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--border)}
.grp>div:first-child{border-top:0}
.kpi{background:var(--subtle);border-radius:10px;padding:14px;text-align:center}.kpi b{display:block;font-size:18px;font-weight:600;font-variant-numeric:tabular-nums}
.field{display:flex;flex-direction:column;gap:5px}.field>span{color:var(--muted)}
.paper{padding:16px 18px;display:flex;flex-direction:column;gap:10px;transition:transform .15s ease,box-shadow .15s ease}
.paper:hover{transform:translateY(-1px)}
.inset{background:var(--subtle);border-radius:10px;padding:10px 12px}
.bubble{max-width:90%;padding:9px 14px;border-radius:18px;line-height:1.65;overflow-wrap:anywhere;font-size:13px}
.bubble.user{align-self:flex-end;background:var(--primary);color:#fff;border-bottom-right-radius:5px;box-shadow:0 1px 2px rgba(0,0,0,.08);white-space:pre-wrap}
.bubble.bot{align-self:flex-start;background:var(--subtle);border-top-left-radius:6px}
.bubble.bot.thinking{color:var(--muted)}
.cite{display:inline-flex;align-items:center;gap:3px;padding:0 8px;border-radius:999px;background:var(--card);color:var(--accent);border:1px solid var(--border);font:inherit;font-size:12px;font-weight:500;cursor:pointer;vertical-align:baseline;margin:0 2px}
.cite:hover{background:var(--accent-soft)}
.evidence{color:var(--muted);margin-top:8px}.evidence summary{cursor:pointer;font-weight:500}.evidence p{margin:4px 0 0;font-style:italic;font-family:Georgia,"Times New Roman",serif}
.evidence .cite{font-style:normal;font-family:inherit}
.dot{width:8px;height:8px;border-radius:50%;background:var(--accent);display:inline-block;flex:none}
.token{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:var(--subtle);color:var(--muted);font-weight:500;white-space:nowrap}
.token.accent{background:var(--accent-soft);color:var(--accent)}
.token button{border:0;background:none;padding:0;color:inherit;cursor:pointer;font:inherit;line-height:1;opacity:.7}
.spin{width:12px;height:12px;border:2px solid var(--border-strong);border-top-color:var(--accent);border-radius:50%;display:inline-block;flex:none;animation:lr-spin .8s linear infinite}
@keyframes lr-spin{to{transform:rotate(360deg)}}
details.fold>summary{cursor:pointer;font-weight:500;color:var(--muted);list-style:none;display:flex;align-items:center;gap:6px}
details.fold>summary::-webkit-details-marker{display:none}
details.fold>summary:before{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 1.6px 1.6px 0;transform:rotate(-90deg);transition:transform .15s;margin-right:-2px}
details.fold[open]>summary:before{transform:rotate(45deg)}
.sheet{flex:1;min-height:0;overflow:auto;padding:18px 22px}
.sheet>*+*{margin-top:14px}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--card);border:1px solid var(--border);font-size:12px;font-weight:500;max-width:100%}
.chip .label{color:var(--tertiary)}
.chip.soft{background:var(--accent-soft);color:var(--accent);border-color:transparent}
.chip button{border:0;background:none;padding:0 2px;color:var(--tertiary);cursor:pointer;font:inherit;line-height:1}
.chip input{border:0;background:none;font:inherit;color:var(--text);padding:0;min-width:60px;outline:none}
.node{position:absolute;background:var(--card);border:1px solid var(--border-strong);border-radius:10px;padding:7px 10px;font-size:12px;line-height:1.35;max-width:100%;overflow-wrap:anywhere}
.node.root{background:var(--primary);border-color:var(--primary);color:#fff;font-weight:600}
.node.root small{display:block;color:#D7F5EC;font-weight:400;font-size:12px}
.node.topic{font-weight:600}.node.leaf{cursor:pointer}.node.leaf:hover{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
.node.muted{color:var(--muted);font-weight:400}
.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;align-items:start}
.grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.tabular{font-variant-numeric:tabular-nums}
hr.rule{border:0;border-top:1px solid var(--border);margin:2px 0}
@media(max-width:860px){.cols,.grid3{grid-template-columns:minmax(0,1fr)}}
@media(prefers-reduced-motion:reduce){.lr-ui *{transition:none!important;animation:none!important}}
`;
  const paths={
    search:"<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/>",
    reader:"<path d=\"M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z\"/><path d=\"M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z\"/>",
    library:"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2.5\"/><path d=\"M3 9.5h18M9 9.5V20\"/>",
    gear:"<path d=\"M12 3v3m0 12v3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M3 12h3m12 0h3M5.6 18.4l2.1-2.1m8.6-8.6 2.1-2.1\"/><circle cx=\"12\" cy=\"12\" r=\"3.5\"/>",
    cite:"<circle cx=\"6\" cy=\"6\" r=\"2.5\"/><circle cx=\"18\" cy=\"6\" r=\"2.5\"/><circle cx=\"12\" cy=\"18\" r=\"2.5\"/><path d=\"M7.8 7.8 10.6 16m5.6-8.2L13.4 16\"/>",
    star:"<polygon points=\"12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2\"/>",
    inbox:"<polyline points=\"22 12 16 12 14 15 10 15 8 12 2 12\"/><path d=\"M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z\"/>",
    send:"<path d=\"M12 19V5M5 12l7-7 7 7\"/>",
    moon:"<path d=\"M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z\"/>",
    close:"<path d=\"M18 6 6 18M6 6l12 12\"/>",
    check:"<path d=\"m5 12 5 5L20 7\"/>",
    copy:"<rect x=\"9\" y=\"9\" width=\"13\" height=\"13\" rx=\"2\"/><path d=\"M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1\"/>",
    external:"<path d=\"M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/><path d=\"M15 3h6v6M10 14 21 3\"/>",
    refresh:"<path d=\"M21 12a9 9 0 1 1-2.64-6.36\"/><path d=\"M21 3v6h-6\"/>",
    plus:"<path d=\"M12 5v14M5 12h14\"/>",
    trash:"<path d=\"M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\"/>",
    translate:"<path d=\"m5 8 6 6\"/><path d=\"m4 14 6-6 2-3\"/><path d=\"M2 5h12M7 2h1\"/><path d=\"m22 22-5-10-5 10M14 18h6\"/>",
    chat:"<path d=\"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z\"/>",
    map:"<circle cx=\"12\" cy=\"5\" r=\"2.5\"/><circle cx=\"5\" cy=\"19\" r=\"2.5\"/><circle cx=\"19\" cy=\"19\" r=\"2.5\"/><path d=\"M12 7.5v4m0 0L6.3 17M12 11.5l5.7 5.5\"/>",
    sparkle:"<path d=\"M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z\"/>",
    jump:"<path d=\"m15 10 5 5-5 5\"/><path d=\"M4 4v7a4 4 0 0 0 4 4h12\"/>",
    file:"<path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"/><path d=\"M14 2v6h6\"/>",
    note:"<path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"/><path d=\"M14 2v6h6M16 13H8M16 17H8M10 9H8\"/>",
    tag:"<path d=\"M20.59 13.41 12 22 2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z\"/><circle cx=\"7\" cy=\"7\" r=\"1.2\"/>",
    clock:"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>",
    down:"<path d=\"m6 9 6 6 6-6\"/>",
    back:"<path d=\"m15 18-6-6 6-6\"/>",
    stop:"<rect x=\"6\" y=\"6\" width=\"12\" height=\"12\" rx=\"2\"/>",
    shield:"<path d=\"M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z\"/>",
    database:"<ellipse cx=\"12\" cy=\"5\" rx=\"9\" ry=\"3\"/><path d=\"M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3\"/>",
    sliders:"<path d=\"M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6M9 8h6m2 8h6\"/>",
    bolt:"<path d=\"M13 2 3 14h9l-1 8 10-12h-9z\"/>"
  };
  const X="http://www.w3.org/1999/xhtml",SVG="http://www.w3.org/2000/svg";
  const live=new Set(),watched=new WeakSet(),subscribers=new Set();
  function isDark(win){return !!win?.matchMedia?.("(prefers-color-scheme: dark)").matches;}
  // watch(fn) runs fn whenever the appearance changes, so host controls that mirror it stay in step
  const watch=fn=>{subscribers.add(fn);return ()=>subscribers.delete(fn);};
  function apply(){
    const on=dark();
    for(const ui of [...live]){if(!ui.isConnected)live.delete(ui);else ui.classList.toggle("dark",on);}
    for(const fn of [...subscribers])try{fn(on);}catch(e){console.error("[ScholarRill] appearance",e);}
  }
  // appearance: "auto" follows Zotero's own light/dark setting
  const mode=()=>{try{return Services.prefs.getStringPref("extensions.leafread.appearance","auto");}catch{return "auto";}};
  const setMode=v=>Services.prefs.setStringPref("extensions.leafread.appearance",["auto","light","dark"].includes(v)?v:"auto");
  const dark=()=>{const m=mode();return m==="dark"||m!=="light"&&isDark(Zotero.getMainWindow?.());};
  function attach(host){
    const d=host.ownerDocument;
    const root=host.attachShadow({mode:"open"});
    const style=d.createElementNS(X,"style");style.textContent=css;
    const win=d.defaultView;
    const ui=d.createElementNS(X,"div");ui.className="lr-ui"+(dark()?" dark":"");
    root.append(style,ui);live.add(ui);
    if(win?.matchMedia&&!watched.has(win)){watched.add(win);win.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",apply);}
    return {root,ui};
  }
  function icon(name,size=14,stroke=1.8,doc){
    const s=(doc||Zotero.getMainWindow().document).createElementNS(SVG,"svg");
    for(const [k,v] of Object.entries({viewBox:"0 0 24 24",width:size,height:size,fill:"none",stroke:"currentColor","stroke-width":stroke,"stroke-linecap":"round","stroke-linejoin":"round"}))s.setAttribute(k,v);
    s.innerHTML=paths[name]||"";
    s.style.flex="none";s.setAttribute("aria-hidden","true");
    return s;
  }
  // A 16x16 SR tile as a data URI, for host surfaces that only take an icon URL.
  const badge=(fill,fg)=>"data:image/svg+xml;utf8,"+encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\"><rect width=\"16\" height=\"16\" rx=\"4\" fill=\""+fill+"\"/><text x=\"8\" y=\"11.4\" text-anchor=\"middle\" font-family=\"Segoe UI,Arial,sans-serif\" font-size=\"8\" font-weight=\"700\" fill=\""+fg+"\">SR</text></svg>");
  return {attach,icon,apply,watch,isDark,mode,setMode,dark,logo:{light:badge("#0D7A5F","#fff"),dark:badge("#2AC39B","#161618")}};
})();
