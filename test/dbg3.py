import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await br.new_context(); page=await ctx.new_page()
        page.on('console',lambda m:print('C',m.text))
        await page.goto('file:///workspace/risk-summary/risk-summary.html')
        await page.evaluate("()=>{document.addEventListener('selectionchange',()=>console.log('sc',document.activeElement.tagName,document.activeElement.id,JSON.stringify(getSelection().toString())),true)}")
        ed=page.locator('[data-rich="sections.0.html"]'); await ed.click(); await page.keyboard.type('Size test')
        await page.keyboard.press('Control+a'); await page.wait_for_timeout(100)
        print('--select')
        await page.select_option('#fmtSize','5'); await page.wait_for_timeout(100)
        print(await page.evaluate("()=>[RS.state.sections[0].html]"))
        await br.close()
asyncio.run(main())
