import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,move,view,suggest,score,applyTribute,cardOf,strength,modes} from '../engine.js';
import {validateSDP,decode,encode,randomToken,guestMessage,hostMessage,guard,send} from '../network.js';
import {Voice} from '../voice.js';
const fp='a=fingerprint:sha-256 '+Array(32).fill('AB').join(':')+'\r\n';
const data='v=0\r\n'+fp+'m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const audio='m=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n';
test('SDP structural rejects unsupported media, codecs, transport, relay and resource overflow',()=>{
 assert.equal(validateSDP(data),data);assert.equal(validateSDP(data+audio),data+audio);
 for(const bad of [data+audio.replace('opus/48000/2','PCMU/8000'),data+audio.replace('111\r\n','111 0\r\n'),data+audio+'m=video 9 UDP/TLS/RTP/SAVPF 96\r\n',data+data, data.replace('UDP/DTLS/SCTP','TCP/DTLS/SCTP'),data+'a=candidate:1 1 UDP 123 192.0.2.1 10000 typ relay\r\n',data+'a=candidate:1 1 UDP 123 192.0.2.1 65536 typ host\r\n',data+'a=x:'+ 'x'.repeat(1025)+'\r\n',data+'a=crypto:1 bad\r\n',data.replace('sha-256','sha-1'),data+fp.replaceAll('AB','CD'),data+'a=x\r\n'.repeat(200)])assert.throws(()=>validateSDP(bad));
});
test('invitation exact envelope, wrong direction, expiration, malformed base64 and size',t=>{
 const now=1700000000000;
 t.mock.method(Date,'now',()=>now);
 const o={v:2,kind:'offer',token:randomToken(),expires:now+10000,sdp:data};
 assert.deepEqual(decode(encode(o),'offer'),o);
 const cases=[
  ['short token',{...o,token:'a'.repeat(63)}],
  ['expired invitation',{...o,expires:now-1}],
  ['over maximum lifetime',{...o,expires:now+1200001}],
  ['unexpected field',{...o,extra:1}],
  ['video SDP',{...o,sdp:data+'m=video 9 UDP/TLS/RTP/SAVPF 96\r\n'}]
 ];
 for(const [label,x] of cases)assert.throws(()=>decode(encode(x),'offer'),undefined,label);
 assert.deepEqual(decode(encode({...o,expires:now+1200000}),'offer'),{...o,expires:now+1200000});
 assert.throws(()=>decode(encode(o),'answer'),undefined,'wrong direction');
 assert.throws(()=>decode('GD2.****','offer'),undefined,'invalid base64');
 assert.throws(()=>decode('GD2.'+'a'.repeat(48001),'offer'),undefined,'oversized code');
});
test('strict guest and host schemas reject nested extra properties and malformed fields',()=>{let s=view(newGame('four',[]),0),wire=x=>JSON.stringify({type:'state',state:x});assert(hostMessage(wire(s)));for(const bad of [{...s,hand:[999]},{...s,extra:1},{...s,mode:'six'},{...s,finish:[0,0]},{...s,turnId:-1},{...s,players:[...s.players.slice(0,3),{...s.players[3],hand:[1]}]},{...s,tribute:[{from:0,to:1,give:1,back:1}]}])assert.equal(hostMessage(wire(bad)),null);assert.equal(hostMessage(JSON.stringify({type:'lobby',mode:'four',players:[]})),null);assert.equal(guestMessage('{"type":"move","ids":[1],"turnId":1,"__proto__":{}}'),null);});
test('bounded protocol fuzz corpus never throws or accepts junk',()=>{let seed=12345;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);for(let i=0;i<5000;i++){let x=String.fromCharCode(...Array.from({length:Math.floor(rand()*150)},()=>Math.floor(rand()*256)));assert.doesNotThrow(()=>{assert.equal(guestMessage(x),null);assert.equal(hostMessage(x),null);try{decode(x,'offer');assert.fail('unexpected decode')}catch(e){if(e.code==='ERR_ASSERTION')throw e}})}for(const x of [null,0,true,[],{}, {type:'state',state:null},{type:'state',state:[]},{type:'hello',token:randomToken(),name:[]},JSON.parse('{"__proto__":{"admin":true}}')]){assert.equal(guestMessage(JSON.stringify(x)),null);assert.equal(hostMessage(JSON.stringify(x)),null)}});
test('flood and handler error fail closed, backpressure blocks send',()=>{let c={},n=0,bad=0;guard(c,()=>n++,()=>bad++,3);for(let i=0;i<10;i++)c.onmessage({data:'x'});assert.equal(n,3);assert.equal(bad,1);c={};guard(c,()=>{throw Error('bad')},()=>bad++);c.onmessage({data:'x'});c.onmessage({data:'x'});assert.equal(bad,2);assert(!send({readyState:'open',bufferedAmount:128001,send:()=>assert.fail()},{}));assert(!send({readyState:'closed'},{}));assert(!send({readyState:'open',bufferedAmount:0,send:()=>assert.fail()}, {data:'x'.repeat(24001)}));});
test('mic permission arriving after leave stops all captured tracks',async()=>{let resolve,requestStarted,stopped=0;const waiting=new Promise(r=>requestStarted=r);globalThis.AudioContext=class{resume(){return Promise.resolve()}close(){return Promise.resolve()}};Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia(){requestStarted();return new Promise(r=>resolve=r)}}}});const v=new Voice(true);let promise=v.toggleMic();await waiting;v.close();resolve({getTracks:()=>[{stop:()=>stopped++}]});await assert.rejects(promise,/Room closed/);assert.equal(stopped,1);assert.equal(v.mic,null);assert.equal(v.ctx,null);});
test('four-player double down, active level and match win',()=>{let g=newGame('four',[],[13,2]);g.finish=[0,2];score(g);assert(g.done);assert.deepEqual(g.levels,[14,2]);let next=newGame('four',[],undefined,g);assert.equal(next.level,14);assert(next.turnId>g.turnId);next.finish=[0,2];score(next);assert.equal(next.matchWinner,0);let reset=newGame('four',[],undefined,next);assert.equal(reset.level,2);assert.deepEqual(reset.levels,[2,2]);assert(reset.turnId>next.turnId);});
test('three failed A attempts reset and do not pass A with last-place teammate',()=>{let g=newGame('four',[],[14,2]);g.aAttempts=[2,0];g.finish=[0,1,3,2];score(g);assert.equal(g.matchWinner,null);assert.deepEqual(g.levels,[2,2]);assert.equal(g.aAttempts[0],0);});
test('tribute conservation and resistance for single/double down',()=>{for(const finish of [[0,2,1,3],[0,1,2,3]]){for(let i=0;i<60;i++){let g=newGame('four',[],[4,2]);const donors=finish[1]===2?[1,3]:[3];const resist=donors.flatMap(s=>g.players[s].hand).filter(id=>cardOf(id).r===16).length===2;let before=g.players.map(p=>p.hand.slice());applyTribute(g,{finish,matchWinner:null});assert.equal(g.tribute.length,resist?0:donors.length);assert.equal(new Set(g.players.flatMap(p=>p.hand)).size,108);assert(g.players.every(p=>p.hand.length===27));if(resist){assert.equal(g.turn,0);assert.deepEqual(g.players.map(p=>p.hand),before);}else {assert(donors.includes(g.turn));for(const t of g.tribute){assert(before[t.from].includes(t.give));assert(before[t.to].includes(t.back));assert(g.players[t.to].hand.includes(t.give));assert(g.players[t.from].hand.includes(t.back));assert.equal(strength(cardOf(t.give).r,g.level),Math.max(...before[t.from].filter(id=>!(cardOf(id).s===1&&cardOf(id).r===g.level)).map(id=>strength(cardOf(id).r,g.level))));}}}}});
for(const mode of Object.keys(modes))test(`12 consecutive deals in ${mode}, all public projections and card accounting`,()=>{let prev=null;for(let deal=0;deal<12;deal++){const g=newGame(mode,[],undefined,prev);let steps=0;if(prev)assert(g.turnId>prev.turnId);while(!g.done&&steps++<2000){const seat=g.turn,ids=suggest(g,seat),before=g.players.reduce((n,p)=>n+p.hand.length,0);if(!move(g,seat,ids,g.turnId))assert(move(g,seat,g.last?[]:[g.players[seat].hand[0]],g.turnId));const after=g.players.reduce((n,p)=>n+p.hand.length,0);assert(after<=before);for(let i=0;i<g.n;i++){const s=view(g,i);assert(hostMessage(JSON.stringify({type:'state',state:s})));assert(s.players.every(p=>!Object.hasOwn(p,'hand')));assert.deepEqual(s.hand,g.players[i].hand);}}assert(g.done);prev=g;}});
test('host audio routing is mix-minus; mute is local; removing a peer stops its output',async()=>{
 class Node{constructor(){this.outputs=new Set();this.gain={value:1}}connect(x){this.outputs.add(x);return x}disconnect(){this.outputs.clear()}}
 class Destination extends Node{constructor(){super();this.track={kind:'audio',stopped:false,stop(){this.stopped=true}};this.stream={getAudioTracks:()=>[this.track],getTracks:()=>[this.track]}}}
 globalThis.MediaStream=class{constructor(tracks){this.tracks=tracks}};
 globalThis.AudioContext=class{constructor(){this.destination=new Node()}resume(){return Promise.resolve()}close(){return Promise.resolve()}createMediaStreamDestination(){return new Destination()}createMediaStreamSource(){return new Node()}createGain(){return new Node()}};
 const v=new Voice(true),sent=[];for(let i=1;i<=3;i++){v.add(i,{replaceTrack:async t=>sent.push(t)});v.remote(i,{kind:'audio'});}await v.activate();const links=[...v.links.values()];assert.equal(sent.length,3);
 for(const p of links){assert(p.source.outputs.has(p.monitor));assert(!p.source.outputs.has(p.dest));for(const q of links)if(q!==p)assert(p.source.outputs.has(q.dest))}
 v.toggleSound();assert(links.every(p=>p.monitor.gain.value===0));assert(links[0].source.outputs.has(links[1].dest));const removed=links[2];v.remove(3);assert(removed.dest.track.stopped);assert(links[0].source.outputs.has(links[1].dest));assert(!links[0].source.outputs.has(removed.dest));v.close();assert(links.every(p=>p.dest.track.stopped));
});
