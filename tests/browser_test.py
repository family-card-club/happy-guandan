"""Real browser integration suite. Requires an unrestricted *test* environment.
No browser policies are changed. Fake microphones generate test audio only.
No STUN/TURN or public network is used; a temporary localhost static server serves assets.
"""
import os, time, json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
from functools import partial
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
# Instrumentation belongs only to the test harness, never to the published game.
INIT="""(() => {
 window.testPCs=[]; window.testChannels=[]; window.testTracks=[];
 const Native=window.RTCPeerConnection;
 window.RTCPeerConnection=class extends Native {
   constructor(...args){super(...args);testPCs.push(this);this.addEventListener('datachannel',e=>testChannels.push(e.channel));}
   createDataChannel(...args){const c=super.createDataChannel(...args);testChannels.push(c);return c;}
 };
 const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
 navigator.mediaDevices.getUserMedia=async (...args)=>{const s=await gum(...args);testTracks.push(...s.getTracks());return s;};
})();"""
errors=[]
def open_player(browser,name):
    ctx=browser.new_context(permissions=['microphone']);ctx.add_init_script(INIT)
    page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.goto(url,wait_until='load');page.locator('#lang').click();page.locator('#stun').uncheck();page.locator('#name').fill(name)
    return ctx,page

def attach(host,guest):
    host.locator('#invite').click();host.wait_for_function("document.querySelector('#inviteOut').value.startsWith('GD2.')",timeout=25000)
    offer=host.locator('#inviteOut').input_value();guest.locator('#inviteIn').fill(offer);guest.locator('#join').click()
    guest.wait_for_function("document.querySelector('#answerOut').value.startsWith('GD2.')",timeout=25000)
    answer=guest.locator('#answerOut').input_value();host.locator('#answerIn').fill(answer);host.locator('#accept').click()
    guest.wait_for_function("document.querySelector('#status').textContent.includes('Joined')",timeout=35000)
    expect(host.locator('#inviteOut')).to_have_value('');expect(guest.locator('#answerOut')).to_have_value('')
    return offer,answer

def play_a_turn(page):
    expect(page.locator('#turn')).to_have_text('Your turn!',timeout=25000)
    page.locator('#hint').click()
    if page.locator('#hand .selected').count():page.locator('#play').click()
    else:page.locator('#pass').click()
    expect(page.locator('#turn')).not_to_have_text('Your turn!',timeout=10000)

def run_room(browser,mode,guest_count,voice):
    contexts=[]
    try:
        hostctx,host=open_player(browser,'Host');contexts.append(hostctx)
        if voice:host.locator('#voiceEnabled').check()
        host.locator(f'[data-mode={mode}]').click()
        guests=[]
        for i in range(guest_count):
            ctx,g=open_player(browser,f'Guest {i+1}');contexts.append(ctx);guests.append(g);attach(host,g)
        pages=[host,*guests];assert host.evaluate('testPCs.length')==guest_count
        assert all(g.evaluate('testPCs.length')==1 for g in guests)
        for p in pages:assert p.evaluate('testTracks.length')==0
        if not voice:
            for p in pages:assert p.evaluate('testPCs.every(pc=>pc.getTransceivers().length===0)')
        else:
            for p in pages:
                p.locator('#audio').click();p.locator('#mic').click();expect(p.locator('#mic')).to_contain_text('Turn off')
            for p in pages:
                p.wait_for_function("""async ()=>{const results=await Promise.all(testPCs.map(async pc=>{const s=[...(await pc.getStats()).values()];return s.some(x=>x.type==='inbound-rtp'&&x.kind==='audio'&&x.packetsReceived>0)&&s.some(x=>x.type==='outbound-rtp'&&x.kind==='audio'&&x.packetsSent>0)}));return results.every(Boolean)}""",timeout=30000)
        host.locator('#start').click()
        for p in pages:expect(p.locator('#hand .playing')).to_have_count(27,timeout=20000)
        # First real human turn: do not assume the randomized opening seat.
        deadline=time.monotonic()+25;played=False
        while time.monotonic()<deadline and not played:
            for p in pages:
                if p.locator('#turn').inner_text()=='Your turn!':play_a_turn(p);played=True;break
            if not played:host.wait_for_timeout(100)
        assert played
        # Use the actual negotiated data channel to send an invalid command.
        victim=guests[-1];victim.evaluate("testChannels[0].send(JSON.stringify({type:'move',ids:[0],turnId:1,seat:0}))")
        expect(victim.locator('#home')).to_be_visible(timeout=15000)
        expect(host.locator('#seats')).to_contain_text(f'Bot {guest_count+1}',timeout=15000)
        if voice:
            victim.wait_for_function("testTracks.every(t=>t.readyState==='ended')")
        host.screenshot(path=str(root / 'tests' / f'preview-{mode}-{voice}.png'),full_page=True)
        host.locator('#leave').click();expect(host.locator('#home')).to_be_visible()
        host.wait_for_function("testPCs.every(pc=>pc.connectionState==='closed')&&testTracks.every(t=>t.readyState==='ended')")
        for g in guests[:-1]:expect(g.locator('#home')).to_be_visible(timeout=15000)
        print(f'PASS: {mode}, {guest_count+1} real browser contexts, voice={voice}; offer/answer, cards, invalid command disconnect, teardown')
    finally:
        for ctx in contexts:ctx.close()

try:
    with sync_playwright() as p:
        options={'chromium_sandbox':True,'args':['--use-fake-device-for-media-stream']}
        if os.environ.get('CHROMIUM_EXECUTABLE'):options['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
        browser=p.chromium.launch(**options)
        run_room(browser,'four',2,True)
        run_room(browser,'six',5,False)
        run_room(browser,'three',1,False)
        assert not errors,errors
        browser.close()
finally:server.shutdown()
