import { expect, test } from '@playwright/test';
import { bundleCommunityFixture } from '../fixtures/bundle-community';

test('provisional scores refresh after a minute and stop once reconciled', async ({page}) => {
  const script=await bundleCommunityFixture('tests/fixtures/gridiron-round-card.tsx');
  await page.clock.install();
  let reads=0;
  await page.route('https://fixture.invalid/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/script.js')return route.fulfill({contentType:'application/javascript',body:script});
    if(path==='/api/gridiron-rounds'){
      reads++;
      return route.fulfill({json:{week:15,serverTime:'2026-12-20T06:00:00Z',
        weeks:[{week:15,opens:'2026-12-10',locks:'2026-12-18',final:reads>=3}],
        players:[{slot:'QB1',name:'Sample Quarterback',position:'QB',team:'BUF',tier:'CORE',tenths:10,points:reads*100}],
        postgame:{completed:3,total:16,checked:'2026-12-20T06:00:00Z'}}});
    }
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/script.js"></script>'});
    return route.fulfill({status:404});
  });
  await page.goto('https://fixture.invalid/');
  const card=page.getByRole('button',{name:'View Sample Quarterback card and round stats'});
  await expect(card).toContainText('1 pts');
  await expect(page.getByText(/Provisional until post-game reconciliation/)).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(card).toContainText('2 pts');
  expect(reads).toBe(2);
  await page.clock.fastForward(61000);
  await expect(card).toContainText('3 pts');
  await expect(page.getByText(/Provisional until post-game reconciliation/)).toHaveCount(0);
  await page.clock.fastForward(120000);
  expect(reads).toBe(3);
});
