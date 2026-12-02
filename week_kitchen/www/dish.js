/* Week Kitchen dish art: the one renderer for every picture of a meal.
   Loaded by the page (www/index.html) AND by the server, which renders tonight's and
   tomorrow's dish into the dashboard sensors — so a new SHAPE or HERO added here shows up
   on the dashboard with no other change. Pure functions of their arguments: no DOM, no
   page state. The page's scenes (SCENES, kindOf) are only reached for a recipe with no
   `art`, which the server never renders. dish(r, {uid}) takes a fixed clipPath id; without
   one it numbers them, because the page can show the same dish twice. */
const W="#fff";
function face(cx,cy,mood){
  const eyes=mood==="sleep"
    ?`<path d="M${cx-13} ${cy} q4 4 8 0 M${cx+5} ${cy} q4 4 8 0" stroke="var(--ink)" stroke-width="2.4" fill="none" stroke-linecap="round"/>`
    :`<g class="a-blink"><circle cx="${cx-9}" cy="${cy}" r="3.6" fill="var(--ink)"/><circle cx="${cx+9}" cy="${cy}" r="3.6" fill="var(--ink)"/>
      <circle cx="${cx-8}" cy="${cy-1.4}" r="1.2" fill="${W}"/><circle cx="${cx+10}" cy="${cy-1.4}" r="1.2" fill="${W}"/></g>`;
  const mouth=mood==="wow"?`<ellipse cx="${cx}" cy="${cy+9}" rx="3.6" ry="4.4" fill="var(--ink)"/>`
    :mood==="sleep"?`<path d="M${cx-3} ${cy+9} q3 2 6 0" stroke="var(--ink)" stroke-width="2.2" fill="none" stroke-linecap="round"/>`
    :`<path d="M${cx-6} ${cy+7} q6 6 12 0" stroke="var(--ink)" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  return eyes+mouth+`<ellipse cx="${cx-17}" cy="${cy+6}" rx="5" ry="3" fill="var(--h4)" opacity=".55"/><ellipse cx="${cx+17}" cy="${cy+6}" rx="5" ry="3" fill="var(--h4)" opacity=".55"/>`;
}
function steam(n,fast){let o="";for(let i=0;i<n;i++){const x=72+i*(56/(n-1||1));o+=`<path class="a-steam ${fast?"f":""} d${i%4+1}" d="M${x} 52 q-6 -8 0 -16 q6 -8 0 -16" stroke="var(--muted)" stroke-width="3" fill="none" stroke-linecap="round"/>`}return o}
/* ---------- meal previews ----------
   Each recipe can carry `art`, a little description of its dish that draws a custom preview:
   { vessel: "pot" | "bowl" | "shallow" | "plate",   color: "flame" | "kid" | "hot" | "h1".."h5" | "ink",
     level: "flat" (soup, chili) | "heap" (rice, pasta),   fill: "#hex" (the food's base color),
     hero: "wrap" (optional, a big food item with the face, for plates),
     steam: true | false,
     items: [{ k: shape, c: "#hex", n: count, s: scale }]   shapes: bean cube crumble pea grain penne shrimp floret
            egg chunk lemon leaf ring flake slice tot     (lemon/leaf go on top as garnish) } */
const SHAPE={
 bean:c=>`<ellipse rx="3.4" ry="2.2" fill="${c}"/><ellipse cx="-1" cy="-.8" rx="1.3" ry=".6" fill="#fff" opacity=".35"/>`,
 cube:c=>`<rect x="-3.4" y="-3.4" width="6.8" height="6.8" rx="1.8" fill="${c}"/><rect x="-2.2" y="-2.6" width="3" height="1.6" rx=".8" fill="#fff" opacity=".28"/>`,
 crumble:c=>`<circle r="2.8" fill="${c}"/><circle cx="2.2" cy="1.2" r="1.9" fill="${c}"/><circle cx="-1.8" cy="1.6" r="1.5" fill="${c}"/>`,
 pea:c=>`<circle r="2.4" fill="${c}"/><circle cx="-.8" cy="-.8" r=".8" fill="#fff" opacity=".5"/>`,
 grain:c=>`<ellipse rx="2.8" ry="1.2" fill="${c}"/>`,
 penne:c=>`<rect x="-6.5" y="-2.5" width="13" height="5" rx="1.4" fill="${c}"/><path d="M-3.5 -2.5 l1.5 5 M0 -2.5 l1.5 5 M3.5 -2.5 l1.5 5" stroke="#000" stroke-opacity=".14" stroke-width=".8"/><ellipse cx="-6.3" cy="0" rx="1" ry="2.3" fill="#000" fill-opacity=".18"/>`,
 shrimp:c=>`<path d="M-5 2.5 a5.2 5.2 0 1 1 8.6 -3.4" stroke="${c}" stroke-width="4.4" fill="none" stroke-linecap="round"/><path d="M-3.2 -1.8 l1.6 2 M.2 -4.2 l.4 2.6 M3.4 -3.4 l-.8 2.4" stroke="#fff" stroke-width=".9" opacity=".75"/><path d="M-5 2.5 l-3 2.6 l3.6 .6z" fill="#E0613A"/>`,
 floret:c=>`<rect x="-1.2" y="0" width="2.6" height="5.4" rx="1" fill="#8DC063"/><circle cx="-2.8" cy="-.8" r="3" fill="${c}"/><circle cx="2.8" cy="-.8" r="3" fill="${c}"/><circle cx="0" cy="-3.4" r="3.2" fill="${c}"/>`,
 egg:c=>`<path d="M-5.4 .4 q.6 -4 4.8 -3.4 q4.4 -1.6 5.6 2 q.4 4 -4.6 3.6 q-4.8 1.6 -5.8 -2.2z" fill="${c}"/><path d="M-2 -1.6 q2 -1 3.6 .2" stroke="#fff" stroke-width="1" opacity=".5" fill="none"/>`,
 chunk:c=>`<path d="M-4.4 -1.8 q2.2 -3.4 6.4 -1.4 q3.4 2.2 1.2 5.2 q-3.2 2.2 -6.4 .2 q-3 -1.2 -1.2 -4z" fill="${c}"/><path d="M-2 -1.4 l2.6 .4" stroke="#000" stroke-opacity=".12" stroke-width="1"/>`,
 lemon:()=>`<path d="M-8 0 a8 8 0 0 0 16 0z" fill="#F3C623"/><path d="M-6.4 0 a6.4 6.4 0 0 0 12.8 0z" fill="#FCEB8C"/><path d="M0 .4 v5.6 M0 .4 l-4.2 4.2 M0 .4 l4.2 4.2" stroke="#F3C623" stroke-width="1"/>`,
 leaf:c=>`<path d="M-3.6 0 q3.6 -4.6 7.2 0 q-3.6 4.6 -7.2 0z" fill="${c}"/><path d="M-3 0 h6" stroke="#fff" stroke-opacity=".4" stroke-width=".6"/>`,
 ring:c=>`<circle r="2.2" fill="none" stroke="${c}" stroke-width="1.6"/>`,
 flake:c=>`<rect x="-1.1" y="-.55" width="2.2" height="1.1" rx=".4" fill="${c}"/>`,
 slice:c=>`<ellipse rx="2.8" ry="2.1" fill="${c}" stroke="#E2CF9E" stroke-width=".6"/>`,
 tot:c=>`<rect x="-4.4" y="-3.2" width="8.8" height="6.4" rx="2.6" fill="${c}"/><circle cx="-1.6" cy="-1" r=".7" fill="#A86A1E"/><circle cx="1.8" cy="1" r=".7" fill="#A86A1E"/><circle cx="2" cy="-1.4" r=".5" fill="#A86A1E"/>`
};
Object.assign(SHAPE,{
 drumstick:c=>`<ellipse cx="-2.5" cy="0" rx="7.5" ry="5.2" fill="${c}"/><path d="M-7 -2 q3 -2.6 7 -.6" stroke="#fff" stroke-opacity=".3" stroke-width="1.2" fill="none"/><rect x="4" y="-1.4" width="7" height="2.8" rx="1.4" fill="#F4E9D6"/><circle cx="11" cy="-1.7" r="1.9" fill="#F4E9D6"/><circle cx="11" cy="1.7" r="1.9" fill="#F4E9D6"/>`,
 wedge:c=>`<path d="M-5.5 2 a5.5 5.5 0 0 1 11 0z" fill="${c}"/><path d="M-4.2 2 a4.2 4.2 0 0 1 8.4 0z" fill="#F6D88A"/><circle cx="-1.2" cy="-.4" r=".6" fill="#C98A3A"/>`,
 coin:c=>`<circle r="3.4" fill="${c}"/><circle r="1.7" fill="#fff" opacity=".28"/>`,
 friedegg:()=>`<path d="M-7 -.5 q0 -6 6 -6 q7 -1 8 4.5 q1 6 -6 7 q-8 1.2 -8 -5.5z" fill="#FFFFFF"/><circle cx=".5" cy="-.3" r="3" fill="#F7B21B"/><circle cx="-.4" cy="-1.3" r=".9" fill="#fff" opacity=".6"/>`,
 dumpling:c=>`<path d="M-7.5 2.2 q0 -8.5 7.5 -8.5 q7.5 0 7.5 8.5z" fill="${c}"/><path d="M-5 -3 l1 2 M-1.8 -5 l.5 2.4 M1.6 -5 l-.2 2.4 M4.6 -3.4 l-.8 2.2" stroke="#000" stroke-opacity=".15" stroke-width=".8"/><path d="M-7.5 2.2 h15" stroke="#C98A3A" stroke-width="1.8" stroke-linecap="round"/>`,
 meatball:c=>`<circle r="5.4" fill="${c}"/><circle cx="-1.8" cy="-1.8" r="1.6" fill="#fff" opacity=".22"/><circle cx="1.6" cy="1.4" r=".7" fill="#000" opacity=".2"/><circle cx="-1" cy="2" r=".6" fill="#000" opacity=".2"/>`,
 noodle:c=>`<path d="M-9 0 q3 -4 6 0 t6 0 t6 0" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
 sauce:c=>`<path d="M-8 0 q1 -6 8 -5 q8 -1 8 5 q-1 6 -8 5 q-8 1 -8 -5z" fill="${c}"/>`,
 fillet:c=>`<path d="M-10 0 q4 -5.5 13 -3 l4 -2.5 l-1 5.5 l1 5.5 l-4 -2.5 q-9 2.5 -13 -3z" fill="${c}"/><path d="M-5 -1.6 q2 1.6 0 3.2 M-1 -2.4 q2 2 0 4.4 M3 -2.2 q2 2 0 4" stroke="#D99A4A" stroke-width=".9" fill="none"/><circle cx="-6" cy="-.6" r=".5" fill="#C0392B"/><circle cx="0" cy="1" r=".5" fill="#C0392B"/>`
});
const GARNISH=new Set(["lemon","leaf"]);
function seeded(str){let h=2166136261;for(const ch of str)h=Math.imul(h^ch.charCodeAt(0),16777619);
  return()=>{h^=h<<13;h^=h>>>17;h^=h<<5;return((h>>>0)%100000)/100000}}
let dishN=0;
function dishFace(cx,cy,sc){sc=sc||1;return `<g transform="translate(${cx} ${cy}) scale(${sc})"><ellipse rx="30" ry="17" fill="var(--panel)"/>${face(0,-3,"happy")}</g>`}
function dish(r,opts){
  const a=r&&r.art;opts=opts||{};
  if(!a)return `<svg viewBox="0 0 200 156" aria-hidden="true">${(SCENES[kindOf((r&&r.steps||[]).find(s=>s.heat&&s.heat!=="OFF")||{h:"",x:""})]||SCENES.serve)()}</svg>`;
  const id=opts.uid||("dc"+(++dishN)),rand=seeded(r.id||r.name||"x"),col=`var(--${a.color||"flame"})`,heap=a.level==="heap";
  const v=a.vessel||"bowl";
  const S={pot:{cx:100,cy:74,rx:60,ry:14},bowl:{cx:100,cy:74,rx:60,ry:14},shallow:{cx:100,cy:78,rx:70,ry:15},plate:{cx:100,cy:108,rx:62,ry:15},tray:{cx:100,cy:86,rx:68,ry:15},skillet:{cx:100,cy:80,rx:66,ry:14}}[v];
  const fx=S.rx-5,fy=S.ry-3,top=S.cy-(heap?(v==="shallow"?26:32):0);
  const foodPath=heap?`M${S.cx-fx} ${S.cy} Q${S.cx} ${2*top-S.cy} ${S.cx+fx} ${S.cy} A${fx} ${fy} 0 0 1 ${S.cx-fx} ${S.cy}Z`
                     :`M${S.cx-fx} ${S.cy} A${fx} ${fy} 0 0 1 ${S.cx+fx} ${S.cy} A${fx} ${fy} 0 0 1 ${S.cx-fx} ${S.cy}Z`;
  function spot(){for(let i=0;i<30;i++){const x=S.cx+(rand()*2-1)*(fx-6),dx=(x-S.cx)/fx,bot=S.cy+fy*Math.sqrt(Math.max(0,1-dx*dx))-2;
      const u=(x-(S.cx-fx))/(2*fx),tp=heap?S.cy-4*(S.cy-top)*u*(1-u)+4:S.cy-fy*Math.sqrt(Math.max(0,1-dx*dx))+2;
      if(bot>tp)return[x,tp+rand()*(bot-tp)]}return[S.cx,S.cy]}
  const pts=[],gar=[];
  (a.items||[]).forEach(it=>{const f=SHAPE[it.k];if(!f)return;for(let i=0;i<(it.n||1);i++){const [x,y]=spot();
    const g=`<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${Math.round(rand()*360)}) scale(${(it.s||1)*(heap?1.08:1)})">${f(it.c)}</g>`;
    (GARNISH.has(it.k)?gar:pts).push([y,g])}});
  pts.sort((p,q)=>p[0]-q[0]);
  const food=`<defs><clipPath id="${id}"><path d="${foodPath}"/></clipPath></defs><path d="${foodPath}" fill="${a.fill||"#E9C58A"}"/>
    <path d="${foodPath}" fill="#000" fill-opacity=".07" transform="translate(0 3)" clip-path="url(#${id})"/>
    <g clip-path="url(#${id})">${pts.map(p=>p[1]).join("")}</g>${gar.map(p=>p[1]).join("")}`;
  const st=a.steam!==false&&v!=="plate"?`${steam(3)}`:"";
  let body="";
  if(v==="pot")body=`<rect x="30" y="80" width="12" height="16" rx="6" fill="${col}"/><rect x="158" y="80" width="12" height="16" rx="6" fill="${col}"/>
    <path d="M40 74 h120 v40 a18 18 0 0 1 -18 18 h-84 a18 18 0 0 1 -18 -18z" fill="${col}"/>
    <ellipse cx="100" cy="74" rx="60" ry="14" fill="${col}"/><ellipse cx="100" cy="74" rx="60" ry="14" fill="#000" fill-opacity=".18"/>${food}${dishFace(100,108,.9)}`;
  else if(v==="bowl")body=`<rect x="78" y="124" width="44" height="10" rx="5" fill="${col}"/><path d="M40 74 h120 a60 54 0 0 1 -120 0z" fill="${col}"/>
    <ellipse cx="100" cy="74" rx="60" ry="14" fill="${col}"/><ellipse cx="100" cy="74" rx="60" ry="14" fill="#000" fill-opacity=".18"/>${food}${dishFace(100,104,.85)}`;
  else if(v==="shallow")body=`<path d="M30 78 h140 a70 40 0 0 1 -140 0z" fill="${col}"/><rect x="74" y="114" width="52" height="8" rx="4" fill="${col}"/>
    <ellipse cx="100" cy="78" rx="70" ry="15" fill="${col}"/><ellipse cx="100" cy="78" rx="70" ry="15" fill="#000" fill-opacity=".18"/>${food}${dishFace(100,100,.72)}`;
  else if(v==="tray")body=`<rect x="24" y="68" width="152" height="38" rx="8" fill="${col}"/><rect x="29" y="71" width="142" height="32" rx="5" fill="#DCE1E5"/>
    <path d="M32 76 h136 M32 88 h136 M32 100 h136" stroke="#fff" stroke-opacity=".45" stroke-width="1"/>${food}
    <path d="M20 102 h160 l-10 22 a6 6 0 0 1 -6 4 h-128 a6 6 0 0 1 -6 -4z" fill="${col}"/>${dishFace(100,114,.5)}`;
  else if(v==="skillet")body=`<rect x="158" y="74" width="40" height="11" rx="5.5" fill="${col}"/><path d="M34 80 h132 a66 32 0 0 1 -132 0z" fill="${col}"/>
    <ellipse cx="100" cy="80" rx="66" ry="14" fill="${col}"/><ellipse cx="100" cy="80" rx="66" ry="14" fill="#000" fill-opacity=".18"/>${food}${dishFace(100,99,.66)}`;
  else body=`<ellipse cx="100" cy="114" rx="84" ry="24" fill="${col}"/><ellipse cx="100" cy="110" rx="84" ry="22" fill="var(--panel)"/><ellipse cx="100" cy="110" rx="62" ry="15" fill="none" stroke="${col}" stroke-width="2" opacity=".5"/>
    ${a.hero&&HEROES[a.hero]?HEROES[a.hero]():""}<g>${gar.map(p=>p[1]).join("")}</g>`;
  if(v==="plate"&&!a.hero)body=body.replace("<g>",food+"<g>");
  return `<svg class="dish-svg" viewBox="0 0 200 156" role="img" aria-label="${esc(r.name||"Dish")}">${st}${body}</svg>`;
}
const HEROES={wrap:()=>wrapHero(),
 eggmuffins:()=>{const M=(x,y,s,fc)=>{const r=(n,c,dx,dy)=>`<rect x="${dx-1.6}" y="${dy-1.2}" width="3.2" height="2.4" rx=".8" fill="${c}"/>`;
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-14 0 l3 14 h22 l3 -14z" fill="#E9B44C"/><path d="M-12 2 v10 M-6 2 v11 M0 2 v11 M6 2 v11 M12 2 v10" stroke="#C98A3A" stroke-width="1"/>
     <path d="M-16 1 q0 -15 16 -15 q16 0 16 15 q-16 4 -32 0z" fill="#F6CF4E"/><path d="M-10 -8 q6 -4 12 -2" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" fill="none"/>
     ${r(0,"#3F8F3A",-8,-4)}${r(0,"#D9452B",-2,-8)}${r(0,"#3F8F3A",5,-3)}${r(0,"#D9452B",9,-6)}${r(0,"#3F8F3A",1,-1)}${r(0,"#D9452B",-9,-9)}
     ${fc?`<g transform="translate(0 6) scale(.36)"><ellipse rx="28" ry="15" fill="var(--panel)"/>${face(0,-3,"happy")}</g>`:""}</g>`};
   return M(66,98,1.15,false)+M(134,98,1.15,false)+M(100,104,1.45,true)},
 dumplings:()=>{const D=(x,y,s,r)=>`<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${SHAPE.dumpling("#F2DDB4")}</g>`;
   const E=[[136,108],[146,104],[142,113],[152,111],[132,114],[148,118],[158,106]].map(([x,y],i)=>`<g transform="translate(${x} ${y}) rotate(${i*37}) scale(1.7)">${SHAPE.bean("#7CC05A")}</g>`).join("");
   return `<ellipse cx="56" cy="110" rx="14" ry="6" fill="#5A3A2A"/><ellipse cx="56" cy="109" rx="11" ry="4" fill="#3A2418"/>`+D(70,104,2.6,-8)+D(118,104,2.6,8)+E+D(94,100,3.1,0)+
     `<g transform="translate(94 96) scale(.4)"><ellipse rx="28" ry="15" fill="var(--panel)"/>${face(0,-3,"happy")}</g>`}, 
 pancakes:()=>{let s="";[104,95,86].forEach((y,i)=>{s+=`<ellipse cx="96" cy="${y+4}" rx="44" ry="11" fill="#C98A3A"/><ellipse cx="96" cy="${y}" rx="44" ry="11" fill="#EDBE6E"/>`});
   s+=`<path d="M62 84 q34 -12 68 0 q-4 8 -8 4 q-2 10 -6 2 q-12 8 -26 0 q-6 9 -9 0 q-10 3 -19 -6z" fill="#B5651D" opacity=".9"/>
   <circle cx="88" cy="80" r="5.5" fill="#FBF0C9"/><circle cx="88" cy="80" r="2.2" fill="#EADBA0"/><circle cx="102" cy="78" r="5.5" fill="#FBF0C9"/><circle cx="102" cy="78" r="2.2" fill="#EADBA0"/>
   <g transform="translate(96 103) scale(.5)"><ellipse rx="28" ry="15" fill="var(--panel)"/>${face(0,-3,"happy")}</g>
   <rect x="138" y="96" width="30" height="10" rx="5" fill="#9A5A32" transform="rotate(-12 153 101)"/><rect x="140" y="108" width="30" height="10" rx="5" fill="#8A4E2A" transform="rotate(6 155 113)"/>
   <circle cx="46" cy="110" r="4.2" fill="#3F51B5"/><circle cx="54" cy="114" r="4.2" fill="#4B5FC1"/><circle cx="44" cy="118" r="4.2" fill="#3949AB"/>`;return s},
 burger:()=>`<g transform="translate(-12 0)">
   <path d="M60 106 h64 a6 6 0 0 1 -6 8 h-52 a6 6 0 0 1 -6 -8z" fill="#E7A95A"/>
   <rect x="58" y="94" width="68" height="12" rx="6" fill="#6B3420"/>
   <path d="M56 94 q6 -6 12 0 q6 -6 12 0 q6 -6 12 0 q6 -6 12 0 q6 -6 12 0 q6 -6 12 0z" fill="#6FBF4A"/>
   <rect x="62" y="86" width="60" height="5" rx="2.5" fill="#D9452B"/>
   <path d="M56 88 a36 30 0 0 1 72 0z" fill="#EDB461"/><path d="M58 88 h68" stroke="#C98A3A" stroke-width="2"/>
   <ellipse cx="78" cy="66" rx="2" ry="1.2" fill="#FFF3D6"/><ellipse cx="92" cy="61" rx="2" ry="1.2" fill="#FFF3D6"/><ellipse cx="106" cy="66" rx="2" ry="1.2" fill="#FFF3D6"/><ellipse cx="98" cy="72" rx="2" ry="1.2" fill="#FFF3D6"/>
   <g transform="translate(92 78) scale(.42)"><ellipse rx="28" ry="15" fill="var(--panel)"/>${face(0,-3,"happy")}</g></g>
   <path d="M136 112 l6 -30 h24 l6 30z" fill="#D9452B"/>
   ${[142,148,154,160,146,152,158].map((x,i)=>`<rect x="${x}" y="${66+(i%3)*4}" width="5" height="26" rx="2" fill="#F6C94C" transform="rotate(${(i%2?6:-6)} ${x} 92)"/>`).join("")}
   <path d="M136 112 l6 -30 h24 l6 30z" fill="#D9452B" opacity=".001"/><rect x="138" y="88" width="32" height="8" fill="#D9452B"/>`
};
function wrapHero(){
  const half=(x,y,flip)=>`<g transform="translate(${x} ${y}) scale(${flip?-.95:.95} .95)">
    <rect x="-44" y="-17" width="80" height="34" rx="17" fill="#EED39B"/><circle cx="-26" cy="-8" r="2.4" fill="#C9944A" opacity=".55"/><circle cx="-8" cy="8" r="2" fill="#C9944A" opacity=".55"/><circle cx="10" cy="-10" r="1.8" fill="#C9944A" opacity=".55"/>
    <path d="M-30 -17 q6 17 0 34" stroke="#D9B577" stroke-width="1.6" fill="none"/>
    <ellipse cx="36" cy="0" rx="12" ry="17" fill="#EED39B"/><ellipse cx="36" cy="0" rx="9.5" ry="14" fill="#F6D44A"/>
    <rect x="31" y="-8" width="7" height="5" rx="2" fill="#D99A3A"/><circle cx="39" cy="4" r="2.4" fill="#7A4A2E"/><circle cx="33" cy="6" r="2" fill="#7A4A2E"/><rect x="36" y="-2" width="6" height="4" rx="2" fill="#D99A3A"/><path d="M28 -10 q8 -4 14 0" stroke="#E0613A" stroke-width="1.6" fill="none"/></g>`;
  return half(122,84,true)+half(84,104,false)+`<g transform="translate(66 104) scale(.6)"><ellipse rx="28" ry="17" fill="var(--panel)" opacity=".9"/>${face(0,-3,"happy")}</g>`;
}

