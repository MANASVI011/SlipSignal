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
    second.locator('textarea').fill('Please switch to XL')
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
        for mobile in [False,True]:
            run(b,(ROOT/'dist/SlipSignal.html').as_uri(),mobile,True,tmp)
        env={**os.environ,'PORT':'4331','HOST':'127.0.0.1','DB_PATH':str(tmp/'test.sqlite'),'DESK_KEY':'','SAMPLES':'on','DATABASE_URL':'','OPENAI_API_KEY':''}
        proc=subprocess.Popen(['node','server/index.ts'],stdout=subprocess.PIPE,text=True,env=env,cwd=ROOT)
        try:
            url=proc.stdout.readline().strip().split()[-1]
            run(b,url,False,False,tmp)
            late_message(b,url)
        finally:
            proc.terminate()
            proc.wait(timeout=6)
            b.close()
