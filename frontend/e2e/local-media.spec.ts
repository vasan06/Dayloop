import {expect, test} from "playwright/test";

for(const picker of ["fallback","folder"] as const){
  test(`local media preserves original bytes, task/note links and backups (${picker})`,async({page})=>{
    let legacy=0;
    const requests:string[]=[];
    await page.addInitScript(mode=>{
      localStorage.setItem("dayloop:local-access","true");
      Object.defineProperty(window,"showDirectoryPicker",{configurable:true,value:mode==="fallback"?undefined:
        async({id}:{id:string})=>(await navigator.storage.getDirectory()).getDirectoryHandle(id,{create:true})});
    },picker);
    await page.route("**/api/v1/**",route=>{
      const path=new URL(route.request().url()).pathname;
      requests.push(path);
      const note={id:"sample",title:"Meeting",created_at:"2026-12-01",updated_at:"2026-12-01"};
      if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
      if(path.endsWith("/notes"))return route.fulfill({json:{items:[note]}});
      if(path.endsWith("/notes/sample"))return route.fulfill({json:{item:note,blocks:[]}});
      if(path.endsWith("/attachments/legacy-drive")){legacy++;return route.fulfill({json:{items:[{id:"legacy",name:"Old agenda",file_id:"my-original"}]}});}
      return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
    });
    await page.goto("/notes?open=sample");
    await page.getByText("Media library",{exact:true}).click();
    const library=page.locator("details").filter({has:page.getByText("Media library",{exact:true})}).first();
    if(picker==="folder")await library.getByRole("button",{name:"Choose media folder"}).click();
    const fixture={name:"Original.txt",mimeType:"text/plain",buffer:Buffer.from([97,0,98,255])};
    await expect(library.getByLabel(/Import originals/)).toBeEnabled();
    await library.getByLabel(/Import originals/).setInputFiles(fixture);
    await expect(library.getByText("Original.txt",{exact:true})).toBeVisible();
    await page.getByText("Local attachments",{exact:true}).click();
    const editor=page.locator("details").filter({has:page.getByText("Local attachments",{exact:true})}).first();
    await editor.getByRole("button",{name:"Attach Original.txt"}).click();
    await expect(editor.getByRole("button",{name:"Detach Original.txt"})).toBeVisible();
    await page.reload();
    await page.getByText("Local attachments",{exact:true}).click();
    await expect(editor.getByRole("button",{name:"Detach Original.txt"})).toBeVisible();
    await page.getByText("Media library",{exact:true}).click();
    await library.getByText("Local media backup",{exact:true}).click();
    const download=page.waitForEvent("download");
    await library.getByRole("button",{name:"Save local backup"}).click();
    const path=await (await download).path();
    expect(path).toBeTruthy();
    await library.getByLabel("Restore a backup (adds copies)").setInputFiles(path!);
    await expect(library.getByRole("status").filter({hasText:"original(s) restored"})).toBeVisible();
    await expect(library.getByText("Original.txt",{exact:true})).toHaveCount(2);
    expect(legacy).toBe(0);
    await library.getByText("Export older attachments",{exact:true}).click();
    await expect(library.getByRole("link",{name:"Old agenda"})).toHaveAttribute("href","https://drive.google.com/file/d/my-original/view");
    expect(requests.filter(p=>p.includes("/drive/"))).toEqual([]);
  });
}
