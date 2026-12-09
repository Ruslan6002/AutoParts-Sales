"""Run from the repository root. Requires Python Playwright and a browser."""
import json
import os
import shutil
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
DATE = '2026-12-09'
MONTH = DATE[:7]
BASE = {'version': 1, 'theme': 'system', 'months': {
    MONTH: {'plan': 10_000_000, 'count': 20, 'days': [
        {'date': MONTH+'-01', 'status': 'closed', 'target': 500_000, 'sales': 700_000, 'returns': 0}
    ]}
}}


class QuietServer(SimpleHTTPRequestHandler):
    unavailable = False

    def do_GET(self):
        if self.unavailable:
            self.close_connection = True
            return
        super().do_GET()

    def log_message(self, *args):
        pass


def run(browser, url, directory, browser_name):
    context = browser.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True,
                                  timezone_id='Asia/Almaty', locale='ru-RU', color_scheme='light')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.clock.set_fixed_time('2026-12-09T12:00:00+05:00')
    page.goto(url+'seed.html')
    page.evaluate("(v)=>localStorage.setItem('autoparts-sales-v1',JSON.stringify(v))", BASE)
    page.goto(url)
    # Exercise the actual v1.0 preview cache and localStorage before deploying v1.1.
    page.evaluate("async()=>{await navigator.serviceWorker.ready}")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    assert 'autoparts-v1-preview1' in page.evaluate("caches.keys()")
    for path in ('index.html','app.js','engine.js','storage.js','views.js','style.css','manifest.webmanifest','sw.js','icon.svg'):
        shutil.copyfile(ROOT/path,directory/path)
    page.evaluate("async()=>{const r=await navigator.serviceWorker.ready;await r.update()}")
    page.wait_for_function("async()=>!!(await navigator.serviceWorker.ready).waiting")
    page.close()
    page=context.new_page()
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.clock.set_fixed_time('2026-12-09T12:00:00+05:00')
    # The last old client has closed. Observe activation from outside the app scope.
    page.goto(url+'../observer.html')
    page.wait_for_function("async()=>!(await caches.keys()).includes('autoparts-v1-preview1')")
    page.goto(url)
    def click(action):
        page.locator('[data-act="'+action+'"]').first.click()
    def submit():
        page.locator('#sheet-foot button').click()
    def nav(index):
        page.locator('[data-tab="'+str(index)+'"]').click()
    def state():
        return page.evaluate("""async()=>{const {connect}=await import('./storage.js');return (await connect()).read()}""")
    def days():
        return state()['months'][MONTH]['days']
    def saved():
        expect(page.locator('dialog')).not_to_be_visible()
    def offline_ready():
        page.evaluate("async()=>{await navigator.serviceWorker.ready}")
        page.wait_for_function("!!navigator.serviceWorker.controller")
    def shot(name):
        dest=os.environ.get('AUTOPARTS_SCREENSHOTS')
        if dest:
            Path(dest).mkdir(exist_ok=True,parents=True)
            page.screenshot(path=str(Path(dest)/(browser_name+'-'+name+'.png')), animations='disabled')
    expect(page.locator('.display')).to_contain_text('700')
    offline_ready()
    assert state()['version']==2 and state()['months'][MONTH]['days'][0]['sales']==700000
    click('sale')
    expect(page.locator('#amount')).to_be_focused()
    page.locator('#amount').fill('0')
    page.locator('#amount').press('5')
    expect(page.locator('#amount')).to_have_value('5')
    page.locator('#amount').evaluate('e=>e.select()')
    page.locator('#amount').evaluate("""el=>{const dt=new DataTransfer();dt.setData('text/plain','150,000');el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}))}""")
    expect(page.locator('#amount')).to_have_value('150 000')
    assert len(days())==1
    page.set_viewport_size({'width':375,'height':360})
    submit_box=page.locator('#sheet-foot button').bounding_box()
    assert submit_box['y']+submit_box['height'] <= 361
    assert page.locator('#amount').evaluate("e=>getComputedStyle(e).fontSize")=='28px'
    page.set_viewport_size({'width':390,'height':844})
    shot('sale')
    # Two submits in the same event loop must commit only once.
    page.evaluate("document.querySelector('#form').requestSubmit();document.querySelector('#form').requestSubmit()")
    saved()
    assert len(days())==2 and days()[1]['sales']==150000 and days()[1]['target']==489474
    click('sale');page.select_option('#sale-mode','replace');page.fill('#amount','250000');submit();saved()
    click('sale');page.select_option('#sale-mode','return');page.fill('#amount','10000');submit();saved()
    assert days()[1]['sales']==250000 and days()[1]['returns']==10000
    click('undoToast');page.wait_for_function("document.querySelector('#toast').textContent.includes('восстановлено')")
    assert days()[1]['returns']==0
    click('close');submit();saved()
    assert days()[1]['status']=='closed' and len(state()['forecasts'])==4
    shot('home')
    nav(1);page.locator('[data-date="'+DATE+'"]').click();click('daySale');page.select_option('#sale-mode','replace')
    page.fill('#amount','325000');submit();expect(page.locator('#error')).to_contain_text('Подтвердите')
    page.check('#consent');submit();saved()
    assert len(days())==2 and days()[1]['target']==489474
    click('batch');page.select_option('#batch-date',MONTH+'-02');click('batchAdd')
    page.fill('#batch-sales-0','450000');page.fill('#batch-returns-0','3500')
    page.select_option('#batch-date',MONTH+'-03');click('batchAdd');page.fill('#batch-sales-1','135000')
    submit();expect(page.locator('#sheet-title')).to_contain_text('Проверка');submit();saved()
    assert len(days())==4 and days()[2]['source']=='recovered'
    click('schedule');page.select_option('#schedule-mode','calendar');page.select_option('#template','2/2')
    page.fill('#anchor',MONTH+'-01');submit();saved()
    assert len(days())==31
    shot('calendar')
    nav(0);click('next');expect(page.locator('#app')).to_contain_text('Перенести график')
    click('carry');page.wait_for_function("!document.querySelector('[data-act=carry]')")
    assert state()['months']['2027-01']['plan']==0
    click('prev');nav(2);page.locator('[data-act="chartMode"][data-value="1"]').click()
    page.locator('[data-bar]').first.click();page.select_option('#period','3')
    page.wait_for_function("document.querySelector('#toast').textContent.includes('Период')")
    shot('analytics')
    nav(3);page.select_option('#theme','dark');page.wait_for_function("document.documentElement.dataset.theme==='dark'")
    for width in [320,375,390,430]:
        page.set_viewport_size({'width':width,'height':740})
        for i in range(4):
            nav(i)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (width,i)
    nav(0);shot('dark')
    QuietServer.unavailable = True
    if browser_name == 'chromium':
        context.set_offline(True)
    page.reload();expect(page.locator('.display')).to_be_visible()
    click('sale');page.select_option('#sale-mode','add');page.fill('#amount','1000');page.check('#consent');submit();saved()
    assert next(d for d in days() if d['date']==DATE)['sales']==326000
    nav(3);click('backups');expect(page.locator('#sheet-title')).to_have_text('Резервные снимки')
    click('restore');submit();saved()
    assert next(d for d in days() if d['date']==DATE)['sales']==325000
    before=state()
    page.locator('#file').set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':b'{"version":2}'})
    expect(page.locator('#toast')).to_contain_text('формат')
    assert state()==before
    QuietServer.unavailable = False
    if browser_name == 'chromium':
        context.set_offline(False)
    with page.expect_download() as download:
        click('export')
    exported=json.loads(Path(download.value.path()).read_text())
    assert exported.pop('integrity')['algorithm']=='SHA-256' and exported==before
    with page.expect_download() as download:
        click('csv')
    assert 'Итого' in Path(download.value.path()).read_text('utf-8-sig')
    page.locator('#file').set_input_files({'name':'legacy.json','mimeType':'application/json','buffer':json.dumps(BASE).encode()})
    expect(page.locator('#sheet-title')).to_contain_text('Импорт');submit();saved()
    assert len(days())==1
    # Stale tab revision cannot overwrite the new head.
    assert page.evaluate("""async()=>{const {connect}=await import('./storage.js');
      const a=await connect(),b=await connect();const first=await a.read(),old=await b.read();
      first.theme='dark';await a.write(first);
      try{await b.write(old);return false}catch{return (await b.read()).theme==='dark'}}""")
    page.close()
    page=context.new_page();page.clock.set_fixed_time('2026-12-09T12:00:00+05:00')
    page.goto(url);expect(page.locator('.display')).to_contain_text('700')
    # Force an updated worker to wait while an existing page is still open.
    worker=directory/'sw.js'
    worker.write_text(worker.read_text().replace(':1.1.0:',':test-update:'))
    page.evaluate("async()=>{const r=await navigator.serviceWorker.ready;await r.update()}")
    page.wait_for_function("async()=>!!(await navigator.serviceWorker.ready).waiting",timeout=15000)
    page.close();page=context.new_page();page.goto(url)
    page.wait_for_function("async()=>(await caches.keys()).some(k=>k.includes(':test-update:')) && !(await caches.keys()).some(k=>k.includes(':1.1.0:'))")
    expect(page.locator('.display')).to_contain_text('700')
    assert not errors,errors
    context.close()


def fresh_month(browser, url):
    """Configure an empty month, move a shift and resolve an unfinished previous date."""
    with browser.new_context(viewport={'width':320,'height':640},is_mobile=True,has_touch=True) as context:
        page=context.new_page()
        page.clock.set_fixed_time('2026-12-09T12:00:00+05:00')
        page.goto(url)
        def act(name):
            page.locator('[data-act="'+name+'"]').first.click()
        def save():
            page.locator('#sheet-foot button').click()
            expect(page.locator('#sheet')).not_to_be_visible()
        def nav(i):
            page.locator('[data-tab="'+str(i)+'"]').click()
        def day(date):
            page.locator('[data-date="'+date+'"]').click()
        act('plan');page.fill('#plan','987654321012345');save()
        assert page.evaluate('document.documentElement.scrollWidth===innerWidth')
        nav(1);act('schedule');page.fill('#count','19');act('countUp');save()
        day('2026-12-11');act('mark');save();act('move')
        page.fill('#move-to','2026-12-12');save()
        day('2026-12-12');act('mark');save()
        day(DATE);act('mark');save()
        # A manual blank date first becomes planned. Change it back to a day off.
        act('mark');save()
        nav(0);act('sale');page.fill('#amount','1000')
        expect(page.locator('#consent')).to_be_visible();page.check('#consent');save()
        page.clock.set_fixed_time('2026-12-10T12:00:00+05:00')
        page.reload();act('sale')
        expect(page.locator('#sheet-title')).to_have_text('Есть открытая смена')
        act('editOpen');page.fill('#amount','2000');save()
        act('sale');act('closeOpen');save()
        expect(page.locator('#sheet')).not_to_be_visible()
        result=page.evaluate("""async()=>{const {connect}=await import('./storage.js');
          const store=await connect();return {head:await store.read(),copies:await store.list()}}""")
        rows=result['head']['months'][MONTH]['days']
        closed=[d for d in rows if d['status']=='closed']
        assert len(closed)==1 and closed[0]['date']==DATE and closed[0]['sales']==3000
        assert 1<=len(result['copies'])<=8
        assert result['copies'][0]['reason']=='После завершения смены'


if __name__ == '__main__':
    engine=os.environ.get('AUTOPARTS_BROWSER','chromium')
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        directory=Path(tmp)/'AutoParts-Sales'
        shutil.copytree(ROOT,directory,ignore=shutil.ignore_patterns('.git','tests','scripts'))
        for path in ('index.html','app.js','engine.js','style.css','manifest.webmanifest','sw.js','icon.svg'):
            old=subprocess.check_output(['git','show','d10c1c58bf73741d6902c2a6a7f442bf181be56d:'+path],cwd=ROOT)
            (directory/path).write_bytes(old)
            os.utime(directory/path,(946684800,946684800))  # Distinct HTTP Last-Modified for each release.
        (directory.parent/'observer.html').write_text('<title>Update observer</title>')
        (directory/'seed.html').write_text('<title>Test fixture</title>')
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietServer,directory=tmp))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=getattr(p,engine).launch(executable_path=os.environ.get('AUTOPARTS_EXECUTABLE'),headless=True)
        try:
            run(browser,'http://127.0.0.1:'+str(server.server_port)+'/AutoParts-Sales/',directory,engine)
            fresh_month(browser,'http://127.0.0.1:'+str(server.server_port)+'/AutoParts-Sales/')
            print(engine,browser.version,'mobile, migration, operations, charts, backup, offline and update: PASS')
        finally:
            browser.close()
            server.shutdown()
