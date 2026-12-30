"""Digital print rehearsal, not evidence of a real printer or phone camera.
After npm run build, use python3 tests/printed.py. See README for prerequisites.
"""
import os
from pathlib import Path
import re
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def printed(page, tmp, name, sku, status):
    """Read the *printed PDF*, never take the QR value from the app to dispatch."""
    pdf = tmp / (name + ".pdf")
    png = tmp / (name + ".png")
    page.pdf(path=str(pdf), width="4in", height="6in", print_background=False)
    text = subprocess.check_output(["pdftotext", "-q", "-layout", str(pdf), "-"], text=True)
    assert len(text.rstrip("\f").split("\f")) == 1, "Label split across more than one page"
    text = re.sub(r"\s+", "", text)
    assert not any(t in text for t in ("RunDemo", "Rundemo", "Newmessage", "Approve&replace", "Neworder"))
    assert "ORDER#1048" in text and text.count("TEE-SG-") == 1 and sku in text, text[:380]
    assert "#1047" not in text
    assert status.replace(" ", "") in text, text[:400]
    marker = {"original": "HOLD", "replacement": "PACKING", "void": "VOID", "packed": "Scanagain", "sent": "SENT"}[name]
    assert marker in text, text[:400]
    subprocess.run(["pdftoppm", "-q", "-r", "180", "-singlefile", "-png", str(pdf), str(tmp / name)], check=True)
    code = subprocess.check_output(
        ["node", "--input-type=module", "-e", """
          import {PNG} from 'pngjs'; import fs from 'node:fs'; import jsQR from 'jsqr';
          const p = PNG.sync.read(fs.readFileSync(process.argv[1]));
          const qr = jsQR(new Uint8ClampedArray(p.data), p.width, p.height);
          if (!qr) throw Error('Unreadable printed QR');
          console.log(qr.data);
        """, str(png)], cwd=ROOT, text=True).strip()
    assert re.fullmatch(r"SS-[A-F0-9]{12}", code) and code in text
    print(f"PDF verified: {name}, {sku}, readable QR")
    return code


def rehearsal(browser, url, tmp):
    packer = browser.new_context()
    counter = browser.new_context(viewport={"width": 390, "height": 844})
    pack, scan = packer.new_page(), counter.new_page()
    for page in (pack, scan):
        page.set_default_timeout(5500)
        page.goto(url)
        expect(page.get_by_text('#1048', exact=True)).to_be_visible()

    def click(page, name):
        page.get_by_role("button", name=name, exact=True).click()

    def verify(qr, expected):
        scan.get_by_label("Handover code", exact=True).fill(qr)
        click(scan, 'Check')
        expect(scan.locator(".verdict h3")).to_have_text(expected, timeout=7400)
        expect(scan.get_by_role('button', name='Confirm handover')).to_have_count(
            1 if expected == "Ready for handover" else 0)

    original = printed(pack, tmp, "original", "TEE-SG-M", "REV 01")
    click(scan, "Check slip")
    verify(original, "Stop · change pending")
    click(pack, "Approve & replace slip")
    click(pack, "Confirm change")
    expect(pack.get_by_text("Packing checks",exact=True)).to_be_visible()
    replacement = printed(pack, tmp, "replacement", "TEE-SG-L", "REV 02")
    assert original != replacement
    pack.locator('.select select').select_option('0')
    assert printed(pack, tmp, "void", "TEE-SG-M", "VOID") == original
    pack.locator('.select select').select_option('1')
    scan.reload()
    click(scan, 'Check slip')
    verify(original, 'Stop · outdated slip')
    verify(replacement, 'Packing incomplete')
    pack.get_by_placeholder("SKU on the garment").fill("TEE-SG-L")
    click(pack, "Verify item")
    expect(pack.get_by_text("TEE-SG-L verified",exact=True)).to_be_visible()
    click(pack, "I added the gift wrap")
    expect(pack.get_by_text("Gift wrap confirmed",exact=True)).to_be_visible()
    assert printed(pack, tmp, "packed", "TEE-SG-L", "REV 02") == replacement
    scan.reload()
    click(scan, 'Check slip')
    verify(original, "Stop · outdated slip")
    verify(replacement, "Ready for handover")
    click(scan, 'Confirm handover')
    expect(scan.get_by_text("Handover recorded for #1048", exact=True)).to_be_visible()
    pack.reload()
    click(pack, 'All')
    pack.get_by_text('#1048',exact=True).click()
    assert printed(pack, tmp, "sent", "TEE-SG-L", "REV 02") == replacement
    click(pack, 'Check slip')
    pack.get_by_label("Handover code", exact=True).fill(replacement)
    click(pack, 'Check')
    expect(pack.locator('.verdict h3')).to_have_text("Already dispatched")
    expect(pack.get_by_role("button", name="Confirm handover")).to_have_count(0)
    print("PASS five printed PDFs decoded, void SKU preserved, stale and unpacked stopped, one handover across two sessions")
    packer.close()
    counter.close()


if __name__ == "__main__":
    with sync_playwright() as playwright, tempfile.TemporaryDirectory() as name:
        tmp = Path(name)
        env = {**os.environ, "PORT": "4338", "HOST": "127.0.0.1", "DB_PATH": str(tmp/"desk.sqlite"),
               "DESK_KEY": "", "SAMPLES": "on", "DATABASE_URL": "", "OPENAI_API_KEY": ""}
        proc = subprocess.Popen(["node", "server/index.ts"], stdout=subprocess.PIPE, text=True, env=env, cwd=ROOT)
        try:
            url = proc.stdout.readline().strip().split()[-1]
            with playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None) as browser:
                rehearsal(browser, url, tmp)
        finally:
            proc.terminate()
            proc.wait(timeout=6)
