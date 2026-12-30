"""Run after npm run build with Playwright for Python and Chromium installed.
Optional CHROMIUM_PATH points to your local executable. Uses disposable stores only.
"""
import os
import re
import tempfile
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[1]
def run(browser, url, mobile, offline, tmp):
    ctx=browser.new_context(viewport={"width":390 if mobile else 1360,"height":850})
    page=ctx.new_page()
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.set_default_timeout(4800)
    page.goto(url)
    def button(text):return page.get_by_role("button", name=text, exact=True)
    def click(text):button(text).click()
    def visible(text):expect(page.get_by_text(text, exact=True).first).to_be_visible()
    def fit(): assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(page.get_by_text("#1048",exact=True)).to_be_visible()
    if mobile:page.get_by_text('#1048',exact=True).click()
    fit()
    expect(page.locator(".values b")).to_have_text(["L","Yes"])
    old=page.locator('.stub strong').inner_text()
    page.locator('.stub svg').screenshot(path=str(tmp/'original-qr.png'))
    # Decode the generated QR independently of the printed text.
    decoded=subprocess.check_output(["node","--input-type=module","-e",
       """import {PNG} from 'pngjs';import fs from 'node:fs';import jsQR from 'jsqr';
       let p=PNG.sync.read(fs.readFileSync(process.argv[1]));console.log(jsQR(new Uint8ClampedArray(p.data),p.width,p.height).data)""",str(tmp/'original-qr.png')],cwd=ROOT,text=True).strip()
    assert decoded==old
    click("Check this slip")
    visible('Stop · change pending')
    click("Add to pickup tray")
    visible('Pull 1 of 1 aside')
    click('Open order')
    click("Approve & replace slip")
    click("Confirm change")
    visible('Packing checks')
    page.locator('.select select').select_option('0')
    expect(page.locator('.paper .sku')).to_have_text('TEE-SG-M')
    expect(page.locator('.paper .stamp')).to_have_text('VOID')
    page.locator('.select select').select_option('1')
    expect(page.locator('.paper .sku')).to_have_text('TEE-SG-L')
    click('Test previous QR')
    visible('Stop · outdated slip')
    fit()
    click('View order #1048')
    entry=page.get_by_placeholder('SKU on the garment')
    entry.fill('TEE-SG-M')
    click('Verify item')
    expect(page.get_by_role('alert')).to_contain_text('Wrong SKU')
    entry.fill('TEE-SG-L')
    click('Verify item')
    visible('TEE-SG-L verified')
    click('I added the gift wrap')
    visible('Gift wrap confirmed')
    new=page.locator('.stub strong').inner_text()
    assert new!=old
    fit()
    click('Check handover code')
    page.get_by_label('Handover code',exact=True).fill(new)
    click('Check')
    visible("Ready for handover")
    click('Confirm handover')
    visible('Handover confirmed')
    page.reload()
    click('Check slip')
    page.get_by_label('Handover code',exact=True).fill(new)
    click('Check')
    visible('Already dispatched')
    click('Orders')
    click('New order')
    for placeholder,value in [('1050','7777'),('Sam','Demo'),('Classic tee · Moss','T-shirt'),('TEE-MS','TEE'),('B-07','D-02')]:
        page.get_by_placeholder(placeholder,exact=True).fill(value)
    click('Create order & issue slip')
    expect(page.get_by_role('heading',name=re.compile('Order #7777'))).to_be_visible()
    click('New message')
    click('Size XL beku, gift wrap maadi.')
    click('Save & hold parcel')
    expect(page.locator('.values b')).to_have_text(['XL','Yes'])
    click('Dismiss')
    page.get_by_placeholder('e.g. Buyer confirmed original size').fill('Confirmed original item')
    click('Record reason')
    visible('Request dismissed')
    click('Activity')
    expect(page.locator('.timeline')).to_contain_text('Confirmed original item')
    fit()
    if offline:
        click('How it works')
        click('Reset sample store')
        page.get_by_role('dialog').get_by_role('button',name='Reset sample store').click()
        expect(page.get_by_text('#1048',exact=True)).to_be_visible()
    assert not errors,errors
    print('PASS', 'portable' if offline else 'server','mobile' if mobile else 'desktop','QR, changes, tray, packing, handover, persistence, creation & dismissal')
    ctx.close()

def progress(browser,url):
    # Exercise the GitHub integration deterministically without calling GitHub.
    ctx=browser.new_context(viewport={"width":390,"height":844})
    page=ctx.new_page()
    page.set_default_timeout(4500)
    calls=[]
    def history(route):
        req=route.request
        calls.append((req.method,req.url,req.post_data))
        if len(calls)>2:
            route.abort()
            return
        sha=("a" if len(calls)==1 else "b")*40
        route.fulfill(status=200,headers={"access-control-allow-origin":"*"},
            json=[{"sha":sha,"commit":{"message":"Test checkpoint "+str(len(calls))+"\nNot the title"}}])
    ctx.route("https://api.github.com/**",history)
    page.goto(url)
    def click(text):page.get_by_role("button",name=text,exact=True).click()
    click("Build progress")
    expect(page.locator(".syncStatus")).to_contain_text("Checked at")
    head=page.locator(".commitList a").first
    expect(head).to_contain_text("Test checkpoint 1")
    expect(head).to_have_attribute("href",re.compile(r"/commit/a{40}$"))
    for width in (320,390,768,1360):
        page.set_viewport_size({"width":width,"height":844})
        assert page.locator("dialog").evaluate("el => el.scrollWidth <= el.clientWidth+1")
    click("Refresh")
    expect(head).to_contain_text("Test checkpoint 2")
    expect(head).to_have_attribute("href",re.compile(r"/commit/b{40}$"))
    click("Refresh")
    expect(page.locator(".syncStatus")).to_contain_text("GitHub unavailable")
    expect(head).to_contain_text("Test checkpoint 2")
    click("Close")
    click("Build progress")
    expect(page.locator(".syncStatus")).to_contain_text("Saved checkpoints")
    expect(page.locator(".commitList")).to_contain_text("Phase 02")
    assert len(calls)==4
    assert all(method=="GET" and not body and "1048" not in url and "sha=demo%2F" in url for method,url,body in calls)
    click("Close")
    click("Run demo")
    expect(page.get_by_text("Stop · change pending",exact=True)).to_be_visible()
    print("PASS Run demo, progress layout, simulated GitHub refresh and offline checkpoints")
    ctx.close()

def missed_start(browser,url):
    ctx=browser.new_context()
    page=ctx.new_page()
    page.goto(url)
    page.get_by_text('#1047',exact=True).click()
    page.route(url+'/api/update', lambda route:route.abort(), times=1)
    page.get_by_role('button',name='New message').click()
    expect(page.get_by_role('alert')).to_contain_text('Hold not confirmed')
    expect(page.locator('textarea')).to_have_count(0)
    expect(page.get_by_role('alert')).to_contain_text('1047')
    print('PASS no editor or false saved state when the first hold never reaches the server')
    ctx.close()

def late_message(browser,url):
    ctx=browser.new_context()
    desk=ctx.new_page()
    desk.goto(url)
    desk.get_by_text('#1046',exact=True).click()
    desk.get_by_role('button',name='Check this slip').click()
    desk.get_by_role('button',name='Add to pickup tray').click()
    expect(desk.get_by_text('1 parcel ready')).to_be_visible()
    second=ctx.new_page()
    second.goto(url)
    second.get_by_text('#1046',exact=True).click()
    second.get_by_role('button',name='New message').click()
    expect(second.locator('textarea')).to_be_visible()
    second.locator('textarea').fill('Please switch to XL')
    # Drop the larger write after the hold has been confirmed. A new independent
    # desk must see the stop without waiting for this operator to retry.
    second.route(url+'/api/update', lambda route: route.abort(), times=1)
    second.get_by_role('button',name='Save & hold parcel').click()
    expect(second.get_by_role('alert')).to_be_visible()
    expect(second.locator('textarea')).to_have_value('Please switch to XL')
    fresh=browser.new_context()
    pickup=fresh.new_page()
    pickup.goto(url)
    pickup.get_by_text('#1046',exact=True).click()
    pickup.get_by_role('button',name='Check this slip').click()
    expect(pickup.get_by_text('Stop · message not saved',exact=True)).to_be_visible()
    expect(pickup.get_by_role('button',name='Confirm handover')).to_have_count(0)
    fresh.close()
    second.get_by_role('button',name='Close',exact=True).click()
    second.reload()
    second.get_by_text('#1046',exact=True).click()
    second.get_by_role('button',name='Resume entry').click()
    second.locator('textarea').fill('Please switch to XL')
    print('PASS failed save, fresh dispatcher blocked, close and reload retain the hold')
    second.get_by_role('button',name='Save & hold parcel').click()
    expect(second.get_by_text('Change request',exact=True)).to_be_visible()
    desk.bring_to_front()
    expect(desk.get_by_text('Pull 1 of 1 aside')).to_be_visible(timeout=7200)
    print('PASS late message in a second tab invalidates staged slip')
    ctx.close()

if __name__=='__main__':
    with sync_playwright() as p, tempfile.TemporaryDirectory() as d:
        tmp=Path(d)
        b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
        progress(b,(ROOT/"dist/SlipSignal.html").as_uri())
        for mobile in [False,True]:
            run(b,(ROOT/'dist/SlipSignal.html').as_uri(),mobile,True,tmp)
        env={**os.environ,'PORT':'4331','HOST':'127.0.0.1','DB_PATH':str(tmp/'test.sqlite'),'DESK_KEY':'','SAMPLES':'on','DATABASE_URL':'','OPENAI_API_KEY':''}
        proc=subprocess.Popen(['node','server/index.ts'],stdout=subprocess.PIPE,text=True,env=env,cwd=ROOT)
        try:
            url=proc.stdout.readline().strip().split()[-1]
            run(b,url,False,False,tmp)
            missed_start(b,url)
            late_message(b,url)
        finally:
            proc.terminate()
            proc.wait(timeout=6)
            b.close()
