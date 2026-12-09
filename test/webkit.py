import asyncio, json
from playwright.async_api import async_playwright
URL='file:///workspace/risk-summary/risk-summary.html'; OUT='/workspace/risk-summary/screenshots-rs/'
async def main():
    async with async_playwright() as p:
        br=await p.webkit.launch()
        dev=p.devices['iPhone 15']
        ctx=await br.new_context(**dev,accept_downloads=True)
        page=await ctx.new_page(); errs=[]; page.on('pageerror',lambda e:errs.append(str(e)))
        await page.goto(URL); await page.wait_for_timeout(300)
        res={}
        await page.tap('.tab[data-tab=rerate]')
        i=page.locator('input[data-num="rerate.primary"]'); await i.tap(); await i.fill('100000'); await page.tap('.headline')
        res['sel']=await page.locator('[data-out=sel]').inner_text()
        await page.locator('input[data-num="rerate.ilfs.3.vals.'+await page.evaluate("()=>RS.state.rerate.limits[0].id")+'"]').fill('3.5')
        res['sel_ilf35']=await page.locator('[data-out=sel]').inner_text()
        await page.tap('[data-act=limAdd]'); res['limits']=await page.evaluate("()=>RS.state.rerate.limits.length")
        await page.tap('[data-act=facAdd]'); res['factors']=await page.evaluate("()=>RS.state.rerate.factors.length")
        await page.screenshot(path=OUT+'webkit-iphone-rerate.png',full_page=True)
        await page.tap('.tab[data-tab=summary]')
        ed=page.locator('[data-rich="sections.0.html"]'); await ed.tap(); await page.keyboard.type('Retail chain with fleet.')
        await page.keyboard.press('Control+a'); await page.wait_for_timeout(150)
        await page.tap('#fmtbar [data-cmd=bold]'); await page.wait_for_timeout(100)
        await page.tap('#fmtbar [data-cmd=insertUnorderedList]'); await page.wait_for_timeout(100)
        res['rich']=await page.evaluate("()=>RS.state.sections[0].html")
        await page.evaluate("s=>{RS.state=Object.assign(s,{id:RS.state.id})}",json.load(open('sample-worksheet.json')))
        await page.screenshot(path=OUT+'webkit-iphone-summary.png')
        await page.tap('#btnPdf'); await page.tap('#btnMakePdf')
        await page.wait_for_selector('#pdfOut a[download]',timeout=90000)
        res['note']=await page.locator('#pdfOut .note').inner_text()
        res['share_btn']=await page.locator('#pdfOut [data-share]').count()
        await page.screenshot(path=OUT+'webkit-iphone-pdf-ready.png')
        async with page.expect_download() as dl:
            await page.tap('#pdfOut a[download]')
        d=await dl.value; await d.save_as('/workspace/risk-summary/sample-risk-summary-webkit.pdf'); res['dl']=d.suggested_filename
        res['errors']=errs
        print(json.dumps(res,indent=1))
        await br.close()
asyncio.run(main())
