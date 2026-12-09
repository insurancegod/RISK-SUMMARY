import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await br.new_context(); page=await ctx.new_page()
        page.on('console',lambda m:print('C',m.text))
        await page.goto('file:///workspace/risk-summary/risk-summary.html')
        await page.evaluate("()=>{document.getElementById('fmtSize').addEventListener('change',e=>console.log('change',e.target.value, document.activeElement.tagName, getSelection().toString()))}")
        ed=page.locator('[data-rich="sections.0.html"]'); await ed.click(); await page.keyboard.type('Size test')
        await page.keyboard.press('Control+a')
        await page.select_option('#fmtSize','5')
        print(await page.evaluate("()=>[RS.state.sections[0].html, document.querySelector('[data-rich=\"sections.0.html\"]').innerHTML]"))
        await br.close()
asyncio.run(main())
