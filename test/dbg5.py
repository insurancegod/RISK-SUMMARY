import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        page=await (await br.new_context()).new_page()
        await page.goto('file:///workspace/risk-summary/risk-summary.html')
        await page.evaluate("s=>{RS.state=s}",json.load(open('sample-worksheet.json')))
        r=await page.evaluate("async()=>{const r=await RSPDF.makePdf({scope:'all'});return [r.pageH,r.debug.map(p=>[p.reduce((a,x)=>a+parseInt(x.replace('H','')),0),p.join(' ')])]}")
        print(json.dumps(r,indent=0))
        await br.close()
asyncio.run(main())
