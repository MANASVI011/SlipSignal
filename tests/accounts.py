"""Run via accounts.integration.ts with ACCOUNT_BROWSER=yes against the isolated PostgreSQL test."""
import os, re, sys, secrets
from playwright.sync_api import sync_playwright, expect

def go(b, width):
    shop="Kite Studio "+str(width)
    user="demo"+str(width)+"@example.invalid"
    pw=secrets.token_urlsafe(30)
    ctx=b.new_context(viewport={"width":width,"height":840})
    p=ctx.new_page()
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(7100)
    p.goto(sys.argv[1])
    button=lambda s:p.get_by_role("button",name=s,exact=True)
    def fit(): assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    def fill(name,s):p.locator('input[name="'+name+'"]').fill(s)
    expect(button("Create account")).to_be_visible()
    fit()
    expect(p.get_by_text('#1048',exact=True)).to_have_count(0)
    fill("shop",shop)
    fill("email",user)
    fill("password",pw)
    button("Create account").click()
    expect(p.get_by_text(shop+" is ready",exact=True)).to_be_visible()
    fit()
    button("New order").click()
    for key,value in [('id','SHOP-70'),('name','Synthetic '+str(width)),('item','Ink tee'),('base','INK'),('bin','B4')]:fill(key,value)
    button("Create order & issue slip").click()
    expect(p.get_by_role('heading',name=re.compile('Order #SHOP-70'))).to_be_visible()
    fit()
    p.reload()
    expect(button('Sign out')).to_be_visible()
    if width<700:p.get_by_text('#SHOP-70',exact=True).first.click()
    expect(p.get_by_role('heading',name=re.compile('Order #SHOP-70'))).to_be_visible()
    assert not any(k.startswith('slipsignal:') for k in p.evaluate("Object.keys(localStorage)"))
    assert not p.evaluate("document.cookie")
    button("Sign out").click()
    expect(button('Sign in')).to_be_visible()
    expect(p.get_by_text("#SHOP-70",exact=True)).to_have_count(0)
    button("Sign in").click()
    fill("email",user)
    fill("password","not-the-passphrase")
    button('Sign in').click()
    expect(p.get_by_role('alert')).to_contain_text('incorrect')
    fill("password",pw)
    button('Sign in').click()
    expect(p.get_by_text('#SHOP-70',exact=True).first).to_be_visible()
    tab=ctx.new_page()
    tab.goto(sys.argv[1])
    expect(tab.get_by_text('#SHOP-70',exact=True).first).to_be_visible()
    button('Sign out').click()
    expect(tab.get_by_role('button',name='Create account',exact=True)).to_be_visible()
    expect(tab.get_by_text('#SHOP-70',exact=True)).to_have_count(0)
    assert not errors,errors
    print('PASS account UI',width,'new shop, create, reload, no client copy, wrong password, login, two-tab logout')
    ctx.close()

if __name__=="__main__":
    with sync_playwright() as engine:
        b=engine.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
        try:
            for width in (1360,390):go(b,width)
        finally:b.close()
