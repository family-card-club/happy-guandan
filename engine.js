// Host-only authoritative engine. Six-seat modes use documented house rules.
export const modes={four:{n:4,teams:2},six:{n:6,teams:2},three:{n:6,teams:3}};
export const suits=['♠','♥','♣','♦','★'];
export const rankLabel=r=>({11:'J',12:'Q',13:'K',14:'A',15:'小王',16:'大王'}[r]||String(r));
export const cardOf=id=>{const x=id%54;return x<52?{id,r:2+x%13,s:Math.floor(x/13)}:{id,r:x===52?15:16,s:4}};
const randomInt=n=>{let a=new Uint32Array(1),limit=2**32-(2**32%n);do{crypto.getRandomValues(a)}while(a[0]>=limit);return a[0]%n};
export const deck=n=>{const d=Array.from({length:n/2*54},(_,i)=>i);for(let i=d.length-1;i>0;i--){let j=randomInt(i+1);[d[i],d[j]]=[d[j],d[i]]}return d};
export const strength=(r,level)=>r===level?14.5:r;
const wild=(c,level)=>c.s===1&&c.r===level;
function sequence(rs,len){if(rs.length!==len)return 0;const a=[...rs].sort((a,b)=>a-b);if(a.some(x=>x>14))return 0;if(a.every((x,i)=>x===a[0]+i))return a.at(-1);if(a.at(-1)===14&&a.slice(0,-1).every((x,i)=>x===2+i))return len;return 0}
function plain(cards,level,decks){const n=cards.length,counts=new Map();for(const c of cards)counts.set(c.r,(counts.get(c.r)||0)+1);const rs=[...counts.keys()],ns=[...counts.values()].sort((a,b)=>a-b);const one=rs[0], val=strength(one,level);let k;
 if(n===decks*2&&cards.every(c=>c.r>=15)&&counts.get(15)===decks&&counts.get(16)===decks)return {type:'jokerBomb',n,key:0,power:100};
 if(rs.length===1){if(n===1)return {type:'single',n,key:val,power:0};if(n===2)return {type:'pair',n,key:val,power:0};if(n===3)return {type:'triple',n,key:val,power:0};if(one<=14&&n>=4)return {type:'bomb',n,key:val,power:n<6?n:n+1};}
 if(n===5&&ns.join(',')==='2,3')return {type:'fullHouse',n,key:strength(rs.find(r=>counts.get(r)===3),level),power:0};
 if(n===5&&ns.every(x=>x===1)&&(k=sequence(rs,5)))return cards.every(c=>c.s===cards[0].s)?{type:'straightFlush',n,key:k,power:5.5}:{type:'straight',n,key:k,power:0};
 if(n===6&&ns.join(',')==='2,2,2'&&(k=sequence(rs,3)))return {type:'pairs',n,key:k,power:0};
 if(n===6&&ns.join(',')==='3,3'&&(k=sequence(rs,2)))return {type:'triples',n,key:k,power:0};return null;
}
export function shapes(ids,level,decks){if(!Array.isArray(ids)||!ids.length||ids.length>15||new Set(ids).size!==ids.length||ids.some(i=>!Number.isInteger(i)||i<0||i>=decks*54))return [];const cs=ids.map(cardOf),ws=cs.map((c,i)=>wild(c,level)?i:-1).filter(i=>i>=0),found=new Map();const add=()=>{let p=plain(cs,level,decks);if(p)found.set(`${p.type}:${p.key}:${p.n}`,p)};
 // Wildcards substitute ranks 2-A and may match an existing suit for a straight flush.
 // Non-flush classifications need no suit search; only a common natural suit can yield a flush.
 if(cs.length===1){return [plain(cs,level,decks)]} const natural=cs.filter(c=>!wild(c,level));const flushSuit=natural.length&&natural.every(c=>c.s===natural[0].s)?natural[0].s:null;
 function rec(i){if(i===ws.length){add();return}let idx=ws[i],orig=cs[idx];for(let r=2;r<=14;r++){cs[idx]={...orig,r,s:orig.s};rec(i+1);if(flushSuit!==null&&flushSuit!==orig.s&&cs.length===5){cs[idx]={...orig,r,s:flushSuit};rec(i+1)}}cs[idx]=orig}
 rec(0);return [...found.values()];}
export function beats(a,b){return !b||(a.power||b.power)?(!b||a.power>b.power||(a.power===b.power&&a.power>0&&a.key>b.key)):a.type===b.type&&a.n===b.n&&a.key>b.key}
export function legal(ids,last,level,decks){return shapes(ids,level,decks).filter(x=>beats(x,last)).sort((a,b)=>a.power-b.power||a.key-b.key)[0]||null}
// Four-seat household baseline: automatic tribute/return, anti-tribute, three A attempts.
// Six-seat modes retain explicit house rules (no tribute).
export function applyTribute(g,previous){
 if(g.n!==4||!previous||previous.matchWinner!==null)return;
 const [first,second,,last]=previous.finish;const double=first%2===second%2;
 const donors=double?previous.finish.slice(2):[last],receivers=double?[first,second]:[first];
 if(donors.flatMap(i=>g.players[i].hand).filter(id=>cardOf(id).r===16).length===2){g.turn=first;return;}
 const ordered=donors.map(from=>({from,give:g.players[from].hand.filter(id=>!wild(cardOf(id),g.level)).sort((a,b)=>strength(cardOf(b).r,g.level)-strength(cardOf(a).r,g.level)||a-b)[0]})).sort((a,b)=>strength(cardOf(b.give).r,g.level)-strength(cardOf(a.give).r,g.level)||((a.from-first+4)%4)-((b.from-first+4)%4));
 for(let i=0;i<ordered.length;i++){const {from,give}=ordered[i],to=receivers[i],recipient=g.players[to],donor=g.players[from];const low=recipient.hand.filter(id=>cardOf(id).r<=10&&cardOf(id).r!==g.level).sort((a,b)=>cardOf(a).r-cardOf(b).r||a-b);const back=low[0]??recipient.hand.slice().sort((a,b)=>strength(cardOf(a).r,g.level)-strength(cardOf(b).r,g.level)||a-b)[0];
  donor.hand=donor.hand.filter(id=>id!==give);recipient.hand=recipient.hand.filter(id=>id!==back);donor.hand.push(back);recipient.hand.push(give);g.tribute.push({from,to,give,back});}
 g.turn=ordered[0].from;
}
export function newGame(mode,players,levels,previous){const {n,teams}=modes[mode];const ps=Array.from({length:n},(_,i)=>({name:players[i]?.name||`Bot ${i+1}`,bot:!players[i]||!!players[i].bot,hand:[]}));const continuing=previous&&previous.done&&previous.matchWinner===null;const lv=continuing?previous.levels.slice():levels?.slice()||Array(teams).fill(2),levelTeam=continuing?previous.winner:0,level=lv[levelTeam];deck(n).forEach((id,i)=>ps[i%n].hand.push(id));const g={mode,n,teams,players:ps,levels:lv,level,levelTeam,aAttempts:continuing?previous.aAttempts.slice():Array(teams).fill(0),turn:continuing?previous.finish[0]:randomInt(n),turnId:previous?previous.turnId+1:1,last:null,passed:[],finish:[],done:false,winner:null,matchWinner:null,events:[],tribute:[]};if(continuing)applyTribute(g,previous);return g;}
const active=(g,i)=>g.players[i].hand.length>0;
function next(g,i){for(let k=1;k<=g.n;k++){let j=(i+k)%g.n;if(active(g,j))return j}return i}
function lead(g){const i=g.last.seat;if(active(g,i))return i;for(let k=1;k<g.n;k++){let j=(i+k)%g.n;if(active(g,j)&&j%g.teams===i%g.teams)return j}return next(g,i)}
export function score(g){const remaining=g.players.map((_,i)=>i).filter(i=>!g.finish.includes(i));const doubleDown=g.n===4&&g.finish.length===2&&g.finish[0]%2===g.finish[1]%2;if(remaining.length===1||doubleDown)g.finish.push(...remaining);if(g.finish.length!==g.n)return;g.done=true;const team=g.finish[0]%g.teams;g.winner=team;let mates=g.finish.map((p,i)=>p%g.teams===team?i+1:0).filter(Boolean);let bump=g.n===4?(mates[1]===2?3:mates[1]===3?2:1):Math.max(1,Math.min(3,g.n-Math.max(...mates)+1));
 const atA=g.level===14&&g.levelTeam===team;const qualified=g.n===4?mates[1]<4:Math.max(...mates)<g.n;
 if(atA&&qualified){g.matchWinner=team;return;}
 if(g.level===14){let t=g.levelTeam;if(++g.aAttempts[t]>=3){g.levels[t]=2;g.aAttempts[t]=0;} }
 // A team must actually play its own A; no promotion through A on a non-A deal.
 if(!atA)g.levels[team]=Math.min(14,g.levels[team]+bump);
}
export function move(g,seat,ids,turnId){if(g.done||seat!==g.turn||turnId!==g.turnId||!Array.isArray(ids)||ids.length>15||new Set(ids).size!==ids.length)return false;let p=g.players[seat];if(ids.some(id=>!Number.isInteger(id)||!p.hand.includes(id)))return false;if(!ids.length){if(!g.last)return false;g.passed.push(seat);g.events.push({seat,ids:[]});}else{const shape=legal(ids,g.last?.shape,g.level,g.n/2);if(!shape)return false;p.hand=p.hand.filter(id=>!ids.includes(id));g.last={seat,ids:[...ids],shape};g.passed=[];g.events.push({seat,ids:[...ids]});if(!p.hand.length)g.finish.push(seat);score(g)}
 g.events=g.events.slice(-6);g.turnId++;if(!g.done){const contenders=g.players.map((_,i)=>i).filter(i=>active(g,i)&&i!==g.last?.seat);if(g.last&&contenders.every(i=>g.passed.includes(i))){g.turn=lead(g);g.last=null;g.passed=[]}else g.turn=next(g,seat)}return true;}
export function suggest(g,seat,difficulty='medium'){const hand=g.players[seat].hand.slice().sort((a,b)=>strength(cardOf(a).r,g.level)-strength(cardOf(b).r,g.level)),last=g.last?.shape,groups=new Map();for(const id of hand){const r=cardOf(id).r; if(!groups.has(r))groups.set(r,[]);groups.get(r).push(id)}const options=[];for(const group of groups.values())for(let n=1;n<=group.length&&n<=15;n++)options.push(group.slice(0,n));const jokers=hand.filter(id=>cardOf(id).r>=15);if(jokers.length===g.n)options.push(jokers);for(const a of groups.values())if(a.length>=3)for(const b of groups.values())if(a!==b&&b.length>=2)options.push([...a.slice(0,3),...b.slice(0,2)]);
 for(const [len,count] of [[5,1],[3,2],[2,3]])for(let start=1;start+len-1<=14;start++){const rs=Array.from({length:len},(_,i)=>start+i===1?14:start+i),gs=rs.map(r=>groups.get(r)||[]);if(gs.every(x=>x.length>=count)){options.push(gs.flatMap(x=>x.slice(0,count)));if(count===1)for(let s=0;s<4;s++){const suited=gs.map(x=>x.find(id=>cardOf(id).s===s));if(suited.every(x=>x!==undefined))options.push(suited)}}}
 const valid=options.map(ids=>({ids,p:legal(ids,last,g.level,g.n/2)})).filter(x=>x.p);if(!valid.length)return [];if(difficulty==='easy'){const simple=valid.filter(x=>x.p.power===0&&['single','pair','triple'].includes(x.p.type));const pool=simple.length?simple:valid;pool.sort((a,b)=>a.p.power-b.p.power||a.p.key-b.p.key);return pool[0].ids;}if(last&&g.last.seat%g.teams===seat%g.teams&&g.players[seat].hand.length>6)return [];if(difficulty==='hard'){const cost=x=>{if(x.ids.length===hand.length)return -10000;const split=x.ids.reduce((v,id)=>v+(groups.get(cardOf(id).r)?.length>=4?1:0),0);return (last?0:-x.ids.length*6)+x.p.power*5+x.p.key*.2+split*3;};valid.sort((a,b)=>cost(a)-cost(b));return valid[0].ids;}valid.sort((a,b)=>last?a.p.power-b.p.power||a.p.key-b.p.key:b.ids.length-a.ids.length||a.p.power-b.p.power||a.p.key-b.p.key);return valid[0].ids;}
export function view(g,seat){return {mode:g.mode,n:g.n,teams:g.teams,level:g.level,levels:g.levels,turn:g.turn,turnId:g.turnId,last:g.last,finish:g.finish,done:g.done,winner:g.winner,matchWinner:g.matchWinner,tribute:g.tribute,events:g.events,seat,hand:g.players[seat].hand.slice(),players:g.players.map((p,i)=>({name:p.name,bot:p.bot,count:p.hand.length,team:i%g.teams}))}}

// Preserve the user's local card order as public game updates arrive.
export function mergeHand(previous,hand,level){const allowed=new Set(hand);const out=[...new Set(previous)].filter(id=>allowed.has(id));const seen=new Set(out);const added=hand.filter(id=>!seen.has(id)).sort((a,b)=>strength(cardOf(a).r,level)-strength(cardOf(b).r,level)||cardOf(a).s-cardOf(b).s);return [...out,...added];}
export function reorderHand(hand,id,target,after=false){if(id===target||!hand.includes(id)||!hand.includes(target))return hand.slice();const next=hand.filter(x=>x!==id);next.splice(next.indexOf(target)+(after?1:0),0,id);return next;}
