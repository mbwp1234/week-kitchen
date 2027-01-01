/* ---------- shopping list from the plan ----------
   Pick which planned meals to shop for; ingredients are combined (same item + same unit add up),
   sorted by store section, with pantry basics listed separately to check at home.
   Shared by the page and server.mjs (which keeps the house's grocery list in step with it), so it
   holds no page code: LIB is the only thing it reads from outside. */
const FR={"½":.5,"¼":.25,"¾":.75,"⅓":1/3,"⅔":2/3,"⅛":.125};
const UNITS=["packages","package","lb","lbs","oz","cups","cup","tbsp","tsp","cans","can","bags","bag","jars","jar","heads","head","bunches","bunch","packs","pack","pinch"];
const UNIT1={packages:"package",lbs:"lb",cups:"cup",cans:"can",bags:"bag",jars:"jar",heads:"head",bunches:"bunch",packs:"pack"};
const SECTIONS=[
 ["Frozen",/\b(frozen|tater tot)/],
 ["Canned & dry goods",/\b(coconut milk|breadcrumb|crushed tomato|diced tomato|tomato sauce|tomato paste|spaghetti|bbq sauce|barbecue sauce|salsa|marinara|pizza sauce|fish sauce|worcestershire|hoisin|enchilada sauce|curry paste|(chicken|beef|vegetable|bone) broth|applesauce|gnocchi|cornstarch|nutritional yeast|instant yeast|chopped peanut|peanut butter|raisin|sprinkle|taco shell)/],
 ["Produce",/\b(onion|garlic|carrot|celery|lemon|lime|potato|avocado|broccoli|scallion|green onion|cucumber|bell pepper|apple|banana|cilantro|parsley|basil|lettuce|spinach|ginger|mushroom|zucchini|cabbage|fresh|tomato|berr|blueberr|strawberr|asparagu|asparagus|cauliflower|kale|squash|pear|orange|peach|mango|pineapple|melon|watermelon|grape|radish|beet|eggplant|leek|shallot|jalape|arugula|coleslaw mix|green bean|snap pea|snow pea|fruit)/],
 ["Meat & seafood",/\b(chicken thigh|chicken breast|beef|pork|sausage|shrimp|salmon|turkey|bacon|steak|ground)/],
 ["Dairy & eggs",/\b(egg|milk|butter|yogurt|cheese|cream|cheddar|mozzarella|parmesan|feta)/],
 ["Bread & tortillas",/\b(tortilla|bread|bun|pita|wrap)/],
 ["Canned & dry goods",/\b(can|beans|broth|stock|rice|orzo|pasta|penne|noodle|lentil|flour|oats|tomato)/],
];
const PANTRY=/\b(salt|black pepper|^pepper\b|oil|spray|cumin|chili powder|thyme|paprika|oregano|red pepper flakes|soy sauce|mayo|vinegar|honey|sugar|cinnamon|garlic powder|onion powder|sriracha|hot sauce|seasoning|curry powder|baking powder|baking soda|vanilla|sesame seed|maple syrup|pickle|ketchup|mustard|syrup)/;
const SKIP=/\bwater\b|\(from |leftover/;
function num(s){s=s.trim();let m=s.match(/^(\d+)?\s*([½¼¾⅓⅔⅛])?/);if(!m||(!m[1]&&!m[2]))return null;return(+(m[1]||0))+(m[2]?FR[m[2]]:0)}
function fmtNum(n){const w=Math.floor(n),f=n-w;let best="",d=1;for(const[k,v]of Object.entries(FR))if(Math.abs(f-v)<d){d=Math.abs(f-v);best=k}
  if(f<.06)return String(w);if(f>.94)return String(w+1);return(w?w:"")+best}
function parseIng(raw){
  let s=raw.replace(/^for [a-z]+:\s*/i,"").replace(/\([^)]*\)/g,"").replace(/\s+/g," ").trim();
  s=s.replace(/\b(bone-in|boneless|skin-on|skinless),\s+/gi,"$1 ");   // "bone-in, skin-on chicken thighs" is one thing
  let note="";const c=s.indexOf(",");if(c>0){note=s.slice(c+1).trim();s=s.slice(0,c).trim()}
  const m=s.match(/^((?:\d+\s*)?[½¼¾⅓⅔⅛]?)(?:\s*[–-]\s*((?:\d+\s*)?[½¼¾⅓⅔⅛]?))?\s+(.*)$/);
  let qty=null,unit="",name=s;
  if(m&&(m[1].trim())){qty=num(m[2]&&m[2].trim()?m[2]:m[1]);name=m[3];
    const w=name.split(" ")[0].toLowerCase();if(UNITS.includes(w)){unit=UNIT1[w]||w;name=name.slice(w.length).trim()}}
  name=name.replace(/^of\s+/,"").replace(/\s+for (the |adult |serving).*$/i,"").trim();name=name.charAt(0).toUpperCase()+name.slice(1);
  const sing=w=>/oes$/.test(w)?w.slice(0,-2):/ies$/.test(w)?w.slice(0,-3)+"y":/(ch|sh|ss|x)es$/.test(w)?w.slice(0,-2):/ss$/.test(w)?w:/s$/.test(w)&&w.length>3?w.slice(0,-1):w;
  const key=name.toLowerCase().replace(/\b(large|medium|small|raw|plain|full-fat|unsweetened|low-sodium|burrito-size|long-grain|cold)\b/g,"").replace(/[^a-z0-9 -]/g,"").split(/\s+/).filter(Boolean).map(sing).join(" ");
  return{qty,unit,name,key,note};
}
function sectionOf(key,name){const t=(key+" "+name).toLowerCase();if(PANTRY.test(t))return"Check the pantry";
  for(const[s,re]of SECTIONS)if(re.test(t))return s;return"Other"}
/* "A + B" and "A; B" are two things to buy, but not inside brackets: "(about 2 carrots + 1 zucchini)"
   is a note on one thing, and splitting there leaves half a bracket on each side. */
function splitIng(line){const out=[];let d=0,cur="";
  for(let i=0;i<line.length;i++){const c=line[i];if(c==="(")d++;else if(c===")")d=Math.max(0,d-1);
    if(!d&&c===";"){out.push(cur);cur="";while(line[i+1]===" ")i++;continue}
    if(!d&&c===" "&&line[i+1]==="+"&&line[i+2]===" "){out.push(cur);cur="";i+=2;continue}
    cur+=c}
  out.push(cur);return out}
/* `extras` are things people put on the list by hand, by name. One that a meal also needs is the
   same line, and asking for a pantry basic by hand means it has run out: it is something to buy.
   `ids` has a recipe once per planned night, so one planned twice is bought twice. `bought` is
   shop.json's {item: {recipe: nights covered}}: on a line that is part bought, only the rest counts. */
function buildList(ids,extras,bought){
  const items={},nth={};
  ids.forEach(id=>{const r=LIB[id];if(!r)return;const turn=nth[id]=(nth[id]||0)+1;
    r.ing.forEach(line=>splitIng(line).forEach(part=>{if(!part.trim()||SKIP.test(part.toLowerCase()))return;
      const p=parseIng(part);if(!p.key)return;const sec=sectionOf(p.key,p.name);
      const it=items[p.key]||(items[p.key]={key:p.key,name:p.name,names:new Set(),sec,amt:{},loose:false,meals:new Set(),need:{},parts:[]});it.names.add(p.name);
      it.need[id]=turn;it.parts.push({...p,meal:r.short||r.name,had:turn<=((((bought||{})[p.key])||{})[id]||0)})}))});
  Object.values(items).forEach(it=>{const left=it.parts.filter(p=>!p.had);it.part=left.length>0&&left.length<it.parts.length;
    (left.length?left:it.parts).forEach(p=>{if(p.qty!=null)it.amt[p.unit]=(it.amt[p.unit]||0)+p.qty;else it.loose=true;it.meals.add(p.meal)});
    it.short=left.length>0;delete it.parts});
  (extras||[]).forEach(n=>{const p=parseIng(n);if(!p.key)return;
    const it=items[p.key]||(items[p.key]={key:p.key,name:p.name,names:new Set([p.name]),sec:sectionOf(p.key,p.name),amt:{},loose:true,meals:new Set(),need:{}});
    if(p.qty!=null&&!it.meals.size)it.amt[p.unit]=p.qty;
    if(it.sec==="Check the pantry")it.sec="Other";it.hand=true});
  return Object.values(items).map(it=>({...it,name:shopName(it)}));
}
/* One display name per merged line: "Full-fat oat milk" + "Plain oat milk" read as "Oat milk";
   "Large egg" + "Large eggs" with 24 of them read as "Large eggs". */
function shopName(it){const ns=[...it.names],plural=Object.entries(it.amt).some(([u,q])=>!u&&q>1);
  if(ns.length<2)return ns[0]||it.name;
  const base=new Set(ns.map(n=>n.toLowerCase().replace(/s$/,"")));
  if(base.size===1)return ns.find(n=>/s$/.test(n)===plural)||ns[0];
  const k=it.key.charAt(0).toUpperCase()+it.key.slice(1);return plural&&!/s$/.test(k)?k+"s":k}
const PL={cup:"cups",can:"cans",bag:"bags",jar:"jars",head:"heads",bunch:"bunches",pack:"packs"};
function amountText(it){if(it.sec==="Check the pantry")return"";
  return Object.entries(it.amt).map(([u,q])=>fmtNum(q)+(u?" "+(q>1&&PL[u]?PL[u]:u):"")).join(" + ")}
/* What a meal is, for the planner's groups: its first real meat line, else a snack by name, else Other.
   A recipe can say it outright with "group". */
const MEATS=[["Chicken",/\bchicken\b/],["Pork",/\b(pork|bacon|ham|chorizo|sausages?|prosciutto)\b/],["Turkey",/\bturkey\b/],["Beef",/\b(beef|steaks?|sirloin|chuck)\b/],["Fish",/\b(salmon|shrimp|tilapia|cod|tuna|fish|crab)\b/]];
const meat=t=>{const m=MEATS.find(x=>x[1].test(t));return m?m[0]:null};
function mealGroup(r){
  if(MEATS.some(m=>m[0]===r.group)||r.group==="Snacks"||r.group==="Other")return r.group;
  for(const x of r.ing||[]){const raw=typeof x==="string"?x:x.item||x.name||x.t||"";
    const t=raw.toLowerCase().replace(/\([^)]*\)/g," ");
    if(/broth|stock|bouillon|sauce|powder|seasoning|topping|\bbuns?\b|optional/.test(t))continue;
    const g=meat(t);if(g)return g}
  const n=(r.name||"").toLowerCase();return/\b(bites|muffins?|cookies?|bars?)\b/.test(n)?"Snacks":meat(n)||"Other"}
