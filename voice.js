// One negotiated Opus audio transceiver per peer. No renegotiation.
export class Voice {
 constructor(host){this.host=host;this.links=new Map();this.mic=null;this.ctx=null;this.muted=false;this.closed=false;this.requesting=false;}
 async activate(){if(this.closed)throw Error('Room closed');if(!this.ctx)this.ctx=new AudioContext();const ctx=this.ctx;await ctx.resume();if(this.closed||this.ctx!==ctx)throw Error('Room closed');for(const p of this.links.values())this.wire(p);}
 add(id,sender){if(this.closed||!sender||this.links.has(id))return;this.links.set(id,{id,sender,remote:null,source:null,dest:null});if(this.ctx)this.wire(this.links.get(id));}
 remote(id,track){const p=this.links.get(id);if(this.closed||!p||track.kind!=='audio'||p.remote)return;p.remote=track;if(this.ctx)this.wire(p);}
 wire(p){if(this.closed||!this.ctx||!p)return;
  if(this.host&&!p.dest){p.dest=this.ctx.createMediaStreamDestination();p.sender.replaceTrack(p.dest.stream.getAudioTracks()[0]).catch(()=>{});}
  if(p.remote&&!p.source){p.source=this.ctx.createMediaStreamSource(new MediaStream([p.remote]));p.monitor=this.ctx.createGain();p.monitor.gain.value=this.muted?0:1;p.source.connect(p.monitor);p.monitor.connect(this.ctx.destination);}
  this.rebuild();}
 rebuild(){if(this.closed||!this.ctx)return;for(const p of this.links.values()){if(p.source){p.source.disconnect();p.source.connect(p.monitor);if(this.host)for(const q of this.links.values())if(q!==p&&q.dest)p.source.connect(q.dest);}}if(this.micSource){this.micSource.disconnect();if(this.host)for(const p of this.links.values())if(p.dest)this.micSource.connect(p.dest);}}
 async toggleMic(){if(this.closed||this.requesting)throw Error('Microphone unavailable');this.requesting=true;let acquired=null;try{await this.activate();if(this.mic){this.mic.getTracks().forEach(t=>t.stop());this.mic=null;this.micSource?.disconnect();this.micSource=null;if(!this.host)for(const p of this.links.values())await p.sender.replaceTrack(null);return false;}
  acquired=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});if(this.closed)throw Error('Room closed');this.mic=acquired;
  if(this.host){this.micSource=this.ctx.createMediaStreamSource(acquired);this.rebuild()}else for(const p of this.links.values())await p.sender.replaceTrack(acquired.getAudioTracks()[0]);if(this.closed)throw Error('Room closed');return true;
 }catch(e){acquired?.getTracks().forEach(t=>t.stop());if(this.mic===acquired)this.mic=null;this.micSource?.disconnect();this.micSource=null;throw e}finally{this.requesting=false;}}
 toggleSound(){this.muted=!this.muted;for(const p of this.links.values())if(p.monitor)p.monitor.gain.value=this.muted?0:1;return this.muted;}
 remove(id){const p=this.links.get(id);if(!p)return;p.source?.disconnect();p.monitor?.disconnect();p.dest?.stream.getTracks().forEach(t=>t.stop());this.links.delete(id);this.rebuild();}
 close(){if(this.closed)return;this.closed=true;for(const id of [...this.links.keys()])this.remove(id);this.mic?.getTracks().forEach(t=>t.stop());this.micSource?.disconnect();this.ctx?.close().catch(()=>{});this.mic=null;this.micSource=null;this.ctx=null;}
}
