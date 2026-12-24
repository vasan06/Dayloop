import {test,expect} from 'playwright/test';

test.describe('Windows signed updater interface',()=>{
  test.skip(process.env.VITE_DAYLOOP_DESKTOP!=='1','Requires the Windows frontend variant.');
  test('manual release route is available when the signed feed is unavailable',async({page})=>{
    await page.setViewportSize({width:1366,height:768});
    await page.addInitScript(()=>{
      localStorage.setItem('dayloop:local-access','true');
      const scope=window as unknown as {isTauri:boolean;__TAURI_INTERNALS__:unknown;calls:string[]};
      scope.isTauri=true;scope.calls=[];
      scope.__TAURI_INTERNALS__={transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(command:string)=>{
        scope.calls.push(command);
        if(command==='plugin:updater|check') throw Error('No signed release feed');
        return null;
      }};
    });
    await page.route('**/api/v1/**',route=>new URL(route.request().url()).pathname.endsWith('/profile')?route.fulfill({json:{item:{username:'preview',display_name:'Preview',email:'preview@example.test',age:25,role:'working',tour_completed:true}}}):route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}}));
    await page.goto('/');
    await expect.poll(()=>page.evaluate(()=> (window as unknown as {calls:string[]}).calls.includes('plugin:updater|check'))).toBe(true);
    await page.getByRole('button',{name:/DayLoop version .*release history/i}).first().click();
    const dialog=page.getByRole('dialog',{name:"What's new in DayLoop"});
    await expect(dialog.getByRole('status')).toContainText('Signed update check unavailable');
    await expect(dialog.getByRole('link',{name:'Manual Windows downloads'})).toHaveAttribute('href','https://github.com/vasan06/Dayloop/releases');
    await expect(dialog.getByRole('button',{name:'Install',exact:true})).toHaveCount(0);
    expect(await page.evaluate(()=> (window as unknown as {calls:string[]}).calls.includes('plugin:updater|install'))).toBe(false);
  });
  test('native update prompts, verifies before install, and retries failed downloads',async({page})=>{
    await page.setViewportSize({width:1366,height:768});
    await page.addInitScript(()=>{
      localStorage.setItem('dayloop:local-access','true');
      const scope=window as unknown as {isTauri:boolean;__TAURI_INTERNALS__:unknown;calls:string[]};
      scope.isTauri=true;scope.calls=[];let downloads=0;
      scope.__TAURI_INTERNALS__={transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(command:string)=>{
        scope.calls.push(command);
        if(command==='plugin:updater|check') return {rid:1,currentVersion:'1.4.2',version:'1.4.3',body:'- Better Windows performance',rawJson:{}};
        if(command==='plugin:updater|download'){if(++downloads===1)throw Error('Invalid test signature');return 2;}
        if(command==='plugin:updater|install')return;
        return null;
      }};
    });
    await page.route('**/api/v1/**',route=>new URL(route.request().url()).pathname.endsWith('/profile')?route.fulfill({json:{item:{username:'preview',display_name:'Preview',email:'preview@example.test',age:25,role:'working',tour_completed:true}}}):route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}}));
    await page.goto('/');
    const dialog=page.getByRole('dialog',{name:'DayLoop Windows update'});
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Better Windows performance')).toBeVisible();
    await dialog.getByRole('button',{name:'Update',exact:true}).click();
    await expect(dialog.getByRole('alert')).toContainText('verified');
    await expect(dialog.getByRole('button',{name:'Install',exact:true})).toHaveCount(0);
    await dialog.getByRole('button',{name:'Retry',exact:true}).click();
    await expect(dialog.getByText('Ready to install',{exact:true})).toBeVisible();
    expect(await page.evaluate(()=> (window as unknown as {calls:string[]}).calls.includes('plugin:updater|install'))).toBe(false);
    await dialog.getByRole('button',{name:'Install',exact:true}).click();
    await expect.poll(()=>page.evaluate(()=> (window as unknown as {calls:string[]}).calls.filter(c=>c==='plugin:updater|install').length)).toBe(1);
  });
});
