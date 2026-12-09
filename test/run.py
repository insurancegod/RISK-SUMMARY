import asyncio, base64, json, sys
from playwright.async_api import async_playwright
URL='file:///workspace/risk-summary/risk-summary.html'
OUT='/workspace/risk-summary/screenshots-rs/'
LONG=''.join('<p>Paragraph %d. The insured operates a regional chain of retail stores with distribution centers and a private fleet. Premises exposures include slip and fall, product liability from private label goods, and security incidents. <b>Key point:</b> controls are documented and audited quarterly.</p>'%i for i in range(1,14))
LIST='<ul>'+''.join('<li>Strategy item %d: <i>maintain attachment</i> and <u>review ILF</u> against guide.</li>'%i for i in range(1,9))+'</ul>'
results={}
async def fill(page):
    await page.evaluate("""([LONG,LIST])=>{const s=RS.state;
      s.header[0].v='Sample Retail Co. (test data)';s.header[1].v='REF-000000';s.header[2].v='Sample Agency';s.header[3].v='01/01/2027 to 01/01/2028';s.header[4].v='Sample Producer';s.header[5].v='15M lead';s.header[6].v='5411 Grocery stores';s.header[7].v='W. Graham';
      s.sections[0].html='<h2>Overview</h2>'+LONG;
      s.sections[1].groups[0].rows[2].html='<p>2 claims, $45,000 incurred. <b>Closed.</b></p>';
      s.sections[2].html=LIST;s.sections[4].html='<ol><li>Primary GL 1M/2M/2M/1M</li><li>Auto 1M CSL</li><li>EL 1M/1M/1M</li></ol>';
      s.sections[6].left='<ul><li>Premises</li><li>Products</li></ul>';s.sections[6].right='<ul><li>Safety program</li><li>Contractual transfer</li></ul>';
      s.sheets.auto.rows[1].cells[s.sheets.auto.cols[3].id]='Light';
      RS.state=s;}""",[LONG,LIST])

async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        errs=[]
        ctx=await br.new_context(viewport={'width':1366,'height':900},accept_downloads=True)
        page=await ctx.new_page(); page.on('pageerror',lambda e:errs.append(str(e))); page.on('console',lambda m: errs.append('console:'+m.text) if m.type=='error' else None)
        await page.goto(URL); await page.wait_for_timeout(300)
        await page.screenshot(path=OUT+'desktop-summary-blank.png',full_page=True)
        # re-rate math via UI
        await page.click('.tab[data-tab=rerate]')
        inp=page.locator('input[data-num="rerate.primary"]'); await inp.fill('100000'); await inp.blur()
        results['sel_100k']=await page.locator('[data-out=sel]').inner_text()
        results['formula']=await page.locator('[data-out=formula]').inner_text()
        # autos: 2 Light @ 500
        await page.locator('input[data-num="rerate.autoClasses.0.count"]').fill('2')
        await page.locator('input[data-num="rerate.autoClasses.0.rate"]').fill('500')
        results['sel_auto']=await page.locator('[data-out=sel]').inner_text()
        await page.select_option('select[data-val="rerate.hnoaBasis"]','primary')
        results['sel_hnoa_primary']=await page.locator('[data-out=sel]').inner_text()
        await page.select_option('select[data-val="rerate.hnoaBasis"]','auto')
        await page.locator('input[data-num="rerate.hnoaPct"]').fill('40')
        results['sel_hnoa40']=await page.locator('[data-out=sel]').inner_text()
        await page.locator('input[data-num="rerate.hnoaPct"]').fill('30')
        await page.locator('input[data-num="rerate.autoClasses.0.count"]').fill('')
        # edit selected factor and ILF
        await page.locator('input[data-num="rerate.factors.2.value"]').fill('0.22')
        results['sel_f22']=await page.locator('[data-out=sel]').inner_text()
        await page.locator('input[data-num="rerate.factors.2.value"]').fill('0.20')
        # max ILF blank cell check
        mx=await page.evaluate("()=>{const r=RS.state.rerate;const l=r.limits[0].id;const m=r.ilfs[2];return [m.label,m.vals[l]]}")
        results['maxilf']=mx
        # add factor row, add limit column, add ILF row
        await page.click('[data-act=facAdd]'); await page.locator('input[data-num="rerate.factors.3.value"]').fill('0.30')
        await page.click('[data-act=limAdd]')
        lid=await page.evaluate("()=>RS.state.rerate.limits[1].id")
        await page.locator(f'input[data-num="rerate.ilfs.3.vals.{lid}"]').fill('2.30')
        await page.locator('input[data-val="rerate.limits.1.label"]').fill('5M')
        await page.click('[data-act=ilfAdd]')
        await page.locator(f'input[data-num="rerate.ilfs.4.vals.{lid}"]').fill('3.10')
        # select new limit via radio
        await page.check(f'input[name=selLimit][value="{lid}"]')
        results['sel_5M']=await page.locator('[data-out=sel]').inner_text()
        await page.check(f'input[name=selLimit]>> nth=0')
        al=page.locator('input[data-num="rerate.limits.0.actual"]'); await al.fill('70000'); await al.blur()
        results['sel_vs_actual']=await page.locator('[data-out=sel]').inner_text()
        await page.screenshot(path=OUT+'desktop-rerate.png',full_page=True)
        # persistence reload
        await page.reload(); await page.wait_for_timeout(300)
        await page.click('.tab[data-tab=rerate]')
        results['after_reload']=await page.locator('[data-out=sel]').inner_text()
        results['factors_after_reload']=await page.evaluate("()=>RS.state.rerate.factors.map(f=>f.label+':'+f.value)")
        # reset factory
        page.once('dialog',lambda d: asyncio.ensure_future(d.accept()))
        await page.click('[data-act=rrReset]'); await page.wait_for_timeout(200)
        results['after_reset']=await page.evaluate("()=>[RS.state.rerate.factors.map(f=>f.value),RS.state.rerate.limits.length,RS.state.rerate.ilfs.map(i=>i.label)]")
        results['sel_after_reset']=await page.locator('[data-out=sel]').inner_text()
        # rich text via UI
        await page.click('.tab[data-tab=summary]')
        ed=page.locator('[data-rich="sections.0.html"]'); await ed.click(); await page.keyboard.type('Bold test ')
        await page.keyboard.press('Control+a'); await page.wait_for_timeout(100); await page.click('#fmtbar [data-cmd=bold]')
        results['rich_bold']=await page.evaluate("()=>RS.state.sections[0].html")
        await page.click('#fmtbar [data-cmd=insertUnorderedList]'); await page.wait_for_timeout(100)
        results['rich_list']=await page.evaluate("()=>RS.state.sections[0].html")
        await page.select_option('#fmtSize','5')
        results['rich_size']=await page.evaluate("()=>RS.state.sections[0].html")
        # sections add/move
        n0=await page.evaluate("()=>RS.state.sections.length"); await page.click('[data-act=secAdd][data-type=rich]'); results['sections_add']=[n0,await page.evaluate("()=>RS.state.sections.length")]
        await fill(page)
        await page.click('.tab[data-tab=summary]')
        await page.screenshot(path=OUT+'desktop-summary-filled.png',full_page=True)
        # auto apply
        await page.click('.tab[data-tab=auto]'); await page.click('[data-act=autoApply]'); await page.wait_for_timeout(100)
        results['auto_apply']=await page.evaluate("()=>RS.state.rerate.autoClasses.map(a=>a.label+':'+a.count)")
        await page.evaluate("()=>{RS.state.rerate.autoClasses.forEach(a=>a.count=null);RS.state.rerate.primary=100000;RS.state=RS.state}")
        # JSON save download
        await page.click('#btnFile'); await page.click('#btnSaveJson')
        async with page.expect_download() as dl:
            await page.click('#jsonOut a[download]')
        d=await dl.value; await d.save_as('/workspace/risk-summary/sample-worksheet.json'); results['json']=d.suggested_filename
        await page.click('#dlgFile [data-close]')
        # PDF via UI
        await page.click('#btnPdf'); await page.click('#btnMakePdf')
        await page.wait_for_selector('#pdfOut a[download]',timeout=60000)
        results['pdf_note']=await page.locator('#pdfOut .note').inner_text()
        async with page.expect_download() as dl:
            await page.click('#pdfOut a[download]')
        d=await dl.value; await d.save_as('/workspace/risk-summary/sample-risk-summary.pdf'); results['pdf']=d.suggested_filename
        await page.screenshot(path=OUT+'desktop-pdf-dialog.png')
        await page.click('#dlgPdf [data-close]')
        # serif toggle + current sheet pdf
        await page.click('#btnStyle'); await page.click('[data-pref=font][data-v=serif]'); await page.click('#dlgStyle [data-close]')
        await page.click('.tab[data-tab=rerate]')
        b64=await page.evaluate("async()=>{const r=await RSPDF.makePdf({scope:'current'});const b=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return btoa(s)}")
        open('/workspace/risk-summary/sample-rerate-serif.pdf','wb').write(base64.b64decode(b64))
        await page.screenshot(path=OUT+'desktop-rerate-serif.png',full_page=True)
        state=await page.evaluate("()=>JSON.stringify(RS.state)")
        await ctx.close()
        # iPhone
        ctx=await br.new_context(viewport={'width':390,'height':844},device_scale_factor=3,is_mobile=True,has_touch=True,user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
        page=await ctx.new_page(); page.on('pageerror',lambda e:errs.append('m:'+str(e)))
        await page.goto(URL); await page.wait_for_timeout(200)
        await page.evaluate("s=>{RS.state=JSON.parse(s)}",state)
        await page.click('.tab[data-tab=summary]'); await page.wait_for_timeout(100)
        await page.screenshot(path=OUT+'iphone-summary.png')
        await page.screenshot(path=OUT+'iphone-summary-full.png',full_page=True)
        await page.tap('.tab[data-tab=rerate]'); await page.wait_for_timeout(100)
        await page.screenshot(path=OUT+'iphone-rerate.png',full_page=True)
        await page.tap('#btnPdf'); await page.tap('#btnMakePdf'); await page.wait_for_selector('#pdfOut a[download]',timeout=60000)
        results['iphone_pdf_note']=await page.locator('#pdfOut .note').inner_text()
        await page.screenshot(path=OUT+'iphone-pdf-dialog.png')
        await ctx.close(); await br.close()
        results['errors']=errs
        print(json.dumps(results,indent=1))
asyncio.run(main())
