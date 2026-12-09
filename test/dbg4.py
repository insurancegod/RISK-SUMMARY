import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        page=await (await br.new_context()).new_page()
        await page.goto('file:///workspace/risk-summary/risk-summary.html')
        st=json.load(open('sample-worksheet.json'))
        await page.evaluate("s=>{RS.state=s}",st)
        r=await page.evaluate("""()=>{const f=document.createElement('iframe');f.style.cssText='position:fixed;left:-10000px;width:800px;height:1200px';document.body.appendChild(f);const d=f.contentDocument;d.open();d.write('<style>'+'</style><div id=flow style="width:760px"></div>');d.close();
          const fl=d.getElementById('flow');fl.innerHTML=RSPDF.buildHtml('current',true);return [...fl.children].map(b=>b.className+'|'+b.offsetHeight+'|'+(b.dataset.keep||'')+'|'+b.textContent.slice(0,30))}""")
        print('\n'.join(r))
        await br.close()
asyncio.run(main())
