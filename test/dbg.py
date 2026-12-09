import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await br.new_context(); page=await ctx.new_page()
        await page.goto('file:///workspace/risk-summary/risk-summary.html')
        await page.click('.tab[data-tab=rerate]')
        inp=page.locator('input[data-num="rerate.primary"]'); await inp.fill('100000'); await inp.blur(); await page.wait_for_timeout(600)
        print(await page.evaluate("()=>[localStorage.getItem('rs.v1.current'),RS.state.id,(localStorage.getItem('rs.v1.ws.'+RS.state.id)||'').length, JSON.parse(localStorage.getItem('rs.v1.ws.'+RS.state.id)).rerate.primary]"))
        await page.reload(); await page.wait_for_timeout(300)
        print(await page.evaluate("()=>[localStorage.getItem('rs.v1.current'),RS.state.id,RS.state.rerate.primary,localStorage.getItem('rs.v1.index')]"))
        # fontsize test
        await page.click('.tab[data-tab=summary]')
        ed=page.locator('[data-rich="sections.0.html"]'); await ed.click(); await page.keyboard.type('Size test')
        await page.keyboard.press('Control+a')
        print(await page.evaluate("()=>getSelection().toString()"))
        await page.select_option('#fmtSize','5')
        print(await page.evaluate("()=>RS.state.sections[0].html"))
        await br.close()
asyncio.run(main())
