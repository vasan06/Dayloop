import {expect, test} from "playwright/test";

for(const picker of ["fallback","folder"] as const){
  test(`local media preserves original bytes, task/note links and backups (${picker})`,async({page})=>{
    // Full CRUD, folder navigation, a 26 MiB import and a round-trip ZIP restore.
    test.setTimeout(90_000);
    await page.setViewportSize({width:320,height:720});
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
    await page.goto("/e2e/media-component-fixture.html");
    await page.getByText("Media library",{exact:true}).click();
    const library=page.getByRole("dialog",{name:"Media library"});
    if(picker==="folder"){
      await expect(library.getByRole("button",{name:"Choose media folder"})).toHaveCount(0);
      await expect(library.getByRole("link",{name:"Open Storage settings"})).toHaveAttribute("href","/settings#storage");
      await page.goto("/settings#storage");
      await page.getByText("Local media and backups",{exact:true}).click();
      await page.getByRole("button",{name:"Choose media folder"}).click();
      await expect(page.getByRole("button",{name:"Media folder",exact:true})).toBeVisible();
      await page.goto("/e2e/media-component-fixture.html");
      await page.getByRole("button",{name:"Media library",exact:true}).click();
    }
    const fixture={name:"Original.txt",mimeType:"text/plain",buffer:Buffer.from([97,0,98,255])};
    const png={name:"Pixel.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFxoAAAAASUVORK5CYII=","base64")};
    await expect(library.getByRole("button",{name:"Import files"})).toBeEnabled();
    await library.getByLabel("Import original files").setInputFiles([fixture,png]);
    await expect(library.getByText("Original.txt",{exact:true})).toBeVisible();
    await expect(library.locator(".media-gallery")).toHaveClass(/media-gallery-list/);
    expect(await library.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(320);
    await library.getByRole("button",{name:"Grid layout"}).click();
    await expect(library.locator(".media-gallery")).toHaveClass(/media-gallery-grid/);
    await library.getByRole("button",{name:"List layout"}).click();
    await library.getByRole("button",{name:"Actions for Original.txt"}).click();
    await library.getByRole("button",{name:"Rename",exact:true}).click();
    await library.getByLabel("File name",{exact:true}).fill("Renamed.txt");
    await library.getByRole("button",{name:"Save name"}).click();
    await expect(library.getByRole("button",{name:"Preview Renamed.txt"})).toBeVisible();
    await library.getByRole("button",{name:"Actions for Renamed.txt"}).click();
    await library.getByRole("button",{name:"Rename",exact:true}).click();
    await library.getByLabel("File name",{exact:true}).fill("Original.txt");
    await library.getByRole("button",{name:"Save name"}).click();
    await expect(library.getByRole("button",{name:"Actions for Original.txt"})).toBeVisible();
    await library.getByRole("button",{name:"Actions for Original.txt"}).click();
    await library.getByRole("button",{name:"Delete",exact:true}).click();
    await expect(library.getByRole("group",{name:"Confirm file removal"})).toBeVisible();
    await library.getByRole("button",{name:"Cancel",exact:true}).click();
    await library.getByRole("button",{name:"Back to files"}).click();
    await library.getByRole("button",{name:"Images",exact:true}).click();
    await expect(library.getByRole("button",{name:"Images",exact:true})).toHaveAttribute("aria-pressed","true");
    await expect(library.getByText("Original.txt",{exact:true})).toHaveCount(0);
    await expect(library.locator(".media-tile-thumb img")).toBeVisible();
    await library.getByRole("button",{name:"Preview Pixel.png"}).click();
    await expect(library.getByRole("img",{name:"Pixel.png"})).toBeVisible();
    await library.getByRole("button",{name:"Maximize preview"}).click();
    await expect(library).toHaveClass(/media-maximized/);
    await expect(library.getByRole("searchbox",{name:"Find a note"})).toHaveCount(0);
    await library.getByRole("button",{name:"File actions",exact:true}).click();
    await library.getByRole("button",{name:"Attach to note",exact:true}).click();
    await library.getByRole("searchbox",{name:"Find a note"}).fill("Mee");
    await library.getByRole("radio",{name:"Meeting",exact:true}).check();
    await library.getByRole("button",{name:"Attach to note"}).click();
    await expect(library.getByRole("status",{name:""})).toHaveText(/Attached to note/);
    await library.getByRole("button",{name:"Back to files"}).click();
    for(const name of ["Design","Reference"]){
      await library.getByRole("button",{name:"New folder"}).click();
      await library.getByLabel("Folder name").fill(name);
      await library.getByRole("button",{name:"Create folder",exact:true}).click();
      await expect(library.getByRole("button",{name,exact:true})).toHaveAttribute("aria-current","location");
    }
    await library.getByRole("button",{name:"Media root"}).click();
    await library.getByRole("button",{name:"Actions for Pixel.png"}).click();
    await library.getByRole("button",{name:"Move to folder",exact:true}).click();
    await library.getByRole("radio",{name:"Design/Reference",exact:true}).check();
    await library.getByRole("button",{name:"Move file",exact:true}).click();
    await expect(library.getByRole("button",{name:"Reference",exact:true})).toHaveAttribute("aria-current","location");
    await expect(library.getByRole("button",{name:"Preview Pixel.png"})).toBeVisible();
    await library.getByRole("button",{name:"Close",exact:true}).click();
    await page.reload();
    await page.getByRole("button",{name:"Media library",exact:true}).click();
    await library.getByRole("button",{name:"Design",exact:true}).click();
    await library.getByRole("button",{name:"Reference",exact:true}).click();
    await expect(library.getByRole("button",{name:"Preview Pixel.png"})).toBeVisible();
    await expect(library.getByRole("button",{name:"Preview Pixel.png"})).toContainText("Media Library › Design › Reference");
    await library.getByRole("button",{name:"Close",exact:true}).click();
    await page.getByRole("button",{name:"Attachments",exact:true}).click();
    const editor=page.getByRole("dialog",{name:"Attachments"});
    await expect(editor.getByRole("button",{name:"Detach Pixel.png"})).toBeVisible();
    await expect(editor.getByRole("button",{name:"Preview Original.txt"})).toHaveCount(0);
    await expect(editor.getByRole("button",{name:"Actions for Pixel.png"})).toHaveCount(0);
    await editor.getByRole("button",{name:"Add from Library"}).click();
    await editor.getByRole("button",{name:"Attach Original.txt",exact:true}).click();
    await expect(editor.getByRole("button",{name:"Detach Original.txt"})).toBeVisible();
    await expect(editor.getByRole("button",{name:"Preview Original.txt"})).toContainText("Media Library");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
    // The file is managed locally, but unsupported/large video must not be buffered for preview.
    await editor.getByLabel("Import original files").evaluate((element:HTMLInputElement)=>{
      const selection=new DataTransfer();
      selection.items.add(new File([new Uint8Array(26*1024*1024)],"Large clip.mkv",{type:"video/x-matroska"}));
      element.files=selection.files;
      element.dispatchEvent(new Event("change",{bubbles:true}));
    });
    await expect(editor.getByRole("status").filter({hasText:"1 original(s) saved locally."})).toBeVisible();
    await editor.getByRole("button",{name:"Preview Large clip.mkv"}).click();
    await expect(editor.getByText("No in-app preview for this type or file size.")).toBeVisible();
    await expect(editor.locator("video")).toHaveCount(0);
    await editor.getByRole("button",{name:"Back to attachments"}).click();
    await editor.getByRole("button",{name:"Detach Large clip.mkv"}).click();
    await expect(editor.getByRole("button",{name:"Preview Large clip.mkv"})).toHaveCount(0);
    await editor.getByRole("button",{name:"Close",exact:true}).click();
    await page.getByRole("button",{name:"Media library",exact:true}).click();
    await expect(library.getByRole("button",{name:"Preview Large clip.mkv"})).toBeVisible();
    await library.getByRole("button",{name:"Actions for Large clip.mkv"}).click();
    await library.getByRole("button",{name:"Delete",exact:true}).click();
    await library.getByRole("button",{name:"Delete file",exact:true}).click();
    await expect(library.getByRole("button",{name:"Preview Large clip.mkv"})).toHaveCount(0);
    await page.goto("/settings#storage");
    const storage=page.locator(".media-storage");
    await storage.getByText("Local media and backups",{exact:true}).click();
    await storage.getByText("Local media backup",{exact:true}).click();
    const download=page.waitForEvent("download");
    await storage.getByRole("radio",{name:/ZIP archive/}).check();
    await storage.getByRole("button",{name:"Export media"}).click();
    const path=await (await download).path();
    expect(path).toBeTruthy();
    await storage.getByLabel("Restore a backup (adds copies)").setInputFiles(path!);
    await expect(storage.getByRole("status").filter({hasText:"original(s) restored"})).toBeVisible();
    expect(legacy).toBe(0);
    await storage.getByText("Export older attachments",{exact:true}).click();
    await expect(storage.getByRole("link",{name:"Old agenda"})).toHaveAttribute("href","https://drive.google.com/file/d/my-original/view");
    expect(requests.filter(p=>p.includes("/drive/"))).toEqual([]);
  });
}
