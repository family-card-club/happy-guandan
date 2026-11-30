"""Real browser integration suite. Requires an unrestricted *test* environment.
No browser policies are changed. Fake microphones generate test audio only.
No STUN/TURN or public network is used; a temporary localhost static server serves assets.
"""
import os, time, re, traceback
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
 window.testPCs=[]; window.testChannels=[]; window.testTracks=[]; window.testAudioEvents=[]; window.testContexts=[];
 const record=(stage,error)=>testAudioEvents.push({stage,name:error?.name||null,message:String(error?.message||"").slice(0,240)});
 const AC=window.AudioContext;
 window.AudioContext=class extends AC { constructor(...args){super(...args);testContexts.push(this);} };
 const resume=AC.prototype.resume;
 AC.prototype.resume=async function(...args){try{await resume.apply(this,args);record("audio-resume-ok");}catch(e){record("audio-resume-failed",e);throw e;}};
 const replace=RTCRtpSender.prototype.replaceTrack;
 RTCRtpSender.prototype.replaceTrack=async function(...args){try{const r=await replace.apply(this,args);record("replace-track-ok");return r;}catch(e){record("replace-track-failed",e);throw e;}};
 const Native=window.RTCPeerConnection;
 window.RTCPeerConnection=class extends Native {
   constructor(...args){super(...args);testPCs.push(this);this.addEventListener('datachannel',e=>testChannels.push(e.channel));}
   createDataChannel(...args){const c=super.createDataChannel(...args);testChannels.push(c);return c;}
 };
 const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
 navigator.mediaDevices.getUserMedia=async (...args)=>{record("capture-requested");try{const s=await gum(...args);testTracks.push(...s.getTracks());record("capture-ok");return s;}catch(e){record("capture-failed",e);throw e;}};
})();"""
errors=[]
def open_player(browser,name):
    ctx=browser.new_context();ctx.grant_permissions(['microphone'],origin=url);ctx.add_init_script(INIT)
    page=ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
    page.goto(url,wait_until='load');page.locator('#lang').click();page.locator('#entryCode').fill('638204');page.locator('#enter').click();page.locator('#stun').uncheck();page.locator('#name').fill(name)
    return ctx,page

def wait_for_probe(page, expression, description, timeout=30000):
    # Use separate DevTools evaluations of a fixed, test-owned function.
    # Do not use wait_for_function: its polling implementation can invoke eval
    # in the page, which the production Content Security Policy prohibits.
    deadline=time.monotonic()+timeout/1000
    while True:
        if page.evaluate(expression):
            return
        if time.monotonic()>=deadline:
            raise AssertionError(f'Timed out waiting for {description}')
        page.wait_for_timeout(100)

def wait_for_code(page, selector, description):
    try:
        expect(page.locator(selector)).to_have_value(re.compile(r'^GD2\.'),timeout=25000)
    except AssertionError:
        print(f'{description}: status={page.locator("#status").inner_text()!r}; page errors={errors}',flush=True)
        raise

def attach(host,guest):
    
    if host.locator('#manualHost').get_attribute('open') is None: host.locator('#manualHost > summary').click()
    guest.locator('details.join > summary').click();host.locator('#invite').click();wait_for_code(host,'#inviteOut','Host invitation generation')
    offer=host.locator('#inviteOut').input_value();guest.locator('#inviteIn').fill(offer);guest.locator('#join').click()
    wait_for_code(guest,'#answerOut','Guest response generation')
    answer=guest.locator('#answerOut').input_value();host.locator('#answerIn').fill(answer);host.locator('#accept').click()
    try:
        expect(guest.locator('#status')).to_contain_text('Joined',timeout=35000)
    except AssertionError:
        print(f'Admission: host={host.locator("#status").inner_text()!r}; guest={guest.locator("#status").inner_text()!r}; page errors={errors}',flush=True)
        raise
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
        pages=[host,*guests];assert host.evaluate('() => testPCs.length')==guest_count
        assert all(g.evaluate('() => testPCs.length')==1 for g in guests)
        for p in pages:assert p.evaluate('() => testTracks.length')==0
        if not voice:
            for p in pages:assert p.evaluate('() => testPCs.every(pc=>pc.getTransceivers().length===0)')
        print(f'PASS: {mode}, {len(pages)} real browser contexts admitted; voice={voice}',flush=True)
        if voice:
            for i,p in enumerate(pages):
                who='Host' if i==0 else f'Guest {i}'
                try:
                    p.locator('#audio').click()
                    expect(p.locator('#status')).to_have_text('Incoming audio enabled.',timeout=10000)
                    p.locator('#mic').click()
                    expect(p.locator('#mic')).to_contain_text('Turn off',timeout=15000)
                    assert p.evaluate("() => testTracks.some(t=>t.kind==='audio'&&t.readyState==='live')"), 'No live captured track'
                    print(f'PASS: {who} microphone activated',flush=True)
                except Exception:
                    print(f'AUDIO FAILURE: {who}; status={p.locator("#status").inner_text()!r}',flush=True)
                    print('Audio diagnostic:',p.evaluate("""async ()=>({secureContext:isSecureContext,permission:await navigator.permissions.query({name:'microphone'}).then(x=>x.state).catch(e=>e.name),events:testAudioEvents,contexts:testContexts.map(c=>c.state),tracks:testTracks.map(t=>({kind:t.kind,state:t.readyState})),connections:testPCs.map(pc=>({state:pc.connectionState,transceivers:pc.getTransceivers().map(t=>({direction:t.currentDirection,senderTrack:t.sender.track?.kind||null,receiverTrack:t.receiver.track?.kind||null}))}))})"""),flush=True)
                    print('Page errors:',errors,flush=True)
                    raise
            for i,p in enumerate(pages):
                print(f'Checking audio packet flow for participant {i}',flush=True)
                wait_for_probe(p,"""async ()=>{const results=await Promise.all(testPCs.map(async pc=>{const s=[...(await pc.getStats()).values()];return s.some(x=>x.type==='inbound-rtp'&&x.kind==='audio'&&x.packetsReceived>0)&&s.some(x=>x.type==='outbound-rtp'&&x.kind==='audio'&&x.packetsSent>0)}));return results.every(Boolean)}""", "bidirectional audio packet flow", timeout=30000)
        host.locator('#start').click()
        for p in pages:expect(p.locator('#hand .playing')).to_have_count(27,timeout=20000)
        # Verify keyboard ordering and native mouse drag across rows without changing ownership.
        hand=host.locator('#hand .playing');before=hand.evaluate_all('(els)=>els.map(e=>e.dataset.cardId)')
        hand.first.focus();hand.first.press('ArrowRight')
        after=hand.evaluate_all('(els)=>els.map(e=>e.dataset.cardId)')
        assert after[:2]==before[:2][::-1], 'Keyboard card order did not update'
        assert sorted(after)==sorted(before), 'Reordering changed card ownership'
        rail=host.locator('#hand');rail.scroll_into_view_if_needed();host.wait_for_timeout(100)
        first=hand.first;cardid=first.get_attribute('data-card-id');box=first.bounding_box();r=rail.bounding_box()
        host.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2)
        host.mouse.down();host.mouse.move(r['x']+min(150,r['width']/2),r['y']+r['height']/2,steps=12);host.mouse.up()
        expect(rail.locator(f'[data-card-id="{cardid}"]')).to_have_css('grid-row-start','2')
        assert sorted(hand.evaluate_all('(els)=>els.map(e=>e.dataset.cardId)'))==sorted(before)
        host.locator('#gameDifficulty').select_option('hard')
        expect(host.locator('#gameDifficulty')).to_have_value('hard')
        expect(host.locator('#score .teamScore')).to_have_count(3 if mode=='three' else 2)
        expect(host.locator('#score .teamNames').first).to_contain_text('Host')

        # First real human turn: do not assume the randomized opening seat.
        deadline=time.monotonic()+25;played=False
        while time.monotonic()<deadline and not played:
            for p in pages:
                if p.locator('#turn').inner_text()=='Your turn!':play_a_turn(p);played=True;break
            if not played:host.wait_for_timeout(100)
        assert played
        # Use the actual negotiated data channel to send an invalid command.
        victim=guests[-1];victim.evaluate("() => testChannels[0].send(JSON.stringify({type:'move',ids:[0],turnId:1,seat:0}))")
        expect(victim.locator('#home')).to_be_visible(timeout=15000)
        expect(host.locator('#seats')).to_contain_text(f'Bot {guest_count+1}',timeout=15000)
        if voice:
            wait_for_probe(victim,"() => testTracks.every(t=>t.readyState==='ended')","removed guest microphone cleanup")
        host.screenshot(path=str(root / 'tests' / f'preview-{mode}-{voice}.png'),full_page=True)
        host.locator('#leave').click();expect(host.locator('#home')).to_be_visible()
        wait_for_probe(host,"() => testPCs.every(pc=>pc.connectionState==='closed')&&testTracks.every(t=>t.readyState==='ended')","host connection and microphone cleanup")
        for g in guests[:-1]:expect(g.locator('#home')).to_be_visible(timeout=15000)
        print(f'PASS: {mode}, {guest_count+1} real browser contexts, voice={voice}; offer/answer, cards, invalid command disconnect, teardown')
    finally:
        for ctx in contexts:ctx.close()

try:
    with sync_playwright() as p:
        # Full Chromium in headless mode, not the smaller headless-shell executable.
        # The sandbox and page CSP remain enabled. Only a synthetic device is used.
        options={'chromium_sandbox':True,'channel':'chromium','args':['--use-fake-device-for-media-stream']}
        if os.environ.get('CHROMIUM_EXECUTABLE'):
            options.pop('channel');options['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
        browser=p.chromium.launch(**options)
        failures=[]
        for mode,count,voice in [('four',2,False),('six',5,False),('three',1,False),('four',2,True)]:
            try:
                run_room(browser,mode,count,voice)
            except Exception as exc:
                failures.append(f'{mode}, voice={voice}: {type(exc).__name__}: {exc}')
                print(f'FAIL: {mode}, voice={voice}',flush=True)
                traceback.print_exc()
        browser.close()
        assert not failures and not errors, {'failed_scenarios':failures,'page_errors':errors}
finally:server.shutdown()
