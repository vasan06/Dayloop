import {expect,test} from "playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

test("Drive copies run only on request and an import preserves the local original",async({page},testInfo)=>{
  await page.setViewportSize({width:320,height:770});
  await page.addInitScript(()=>{
    localStorage.setItem("dayloop:local-access","true");
    Object.defineProperty(window,"showDirectoryPicker",{configurable:true,value:undefined});
  });
  const original=Buffer.from("original contents");
  let sent=0, imported=0;
  await page.route("**/api/v1/**",async route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"Tester",age:25,role:"working",tour_completed:true}}});
    if(path.endsWith("/drive/status"))return route.fulfill({json:{available:true,connected:true}});
    if(path.endsWith("/drive/copy")){
      expect(req.postDataJSON()).toMatchObject({name:"Original.txt",size:original.length});
      return route.fulfill({json:{session:"opaque_session"}});
    }
    if(path.endsWith("/drive/copy/chunk")){
      expect(req.headers()["x-dayloop-drive-transfer"]).toBe("opaque_session");
      expect(req.postDataBuffer()).toEqual(original);
      sent++;
      return route.fulfill({json:{complete:true,offset:original.length}});
    }
    if(path.endsWith("/drive/copies"))return route.fulfill({json:{items:[{id:"drive-copy",name:"From Drive.txt",mimeType:"text/plain",size:String(original.length),md5Checksum:"0123456789abcdef0123456789abcdef"}]}});
    if(path.endsWith("/drive/copies/drive-copy/original")){
      imported++;
      return route.fulfill({body:original,contentType:"application/octet-stream"});
    }
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/e2e/media-component-fixture.html");
  await page.getByRole("button",{name:"Media library",exact:true}).click();
  const gallery=page.getByRole("dialog",{name:"Media library"});
  const selectedFile = testInfo.outputPath("Original.txt");
  await mkdir(dirname(selectedFile), { recursive: true });
  await writeFile(selectedFile, original);
  await gallery.getByLabel("Import original files").setInputFiles(selectedFile);
  await expect(gallery.getByText("1 original(s) saved locally.")).toBeVisible();
  // A device-local library must keep its own bytes, even if the picker source is changed.
  await writeFile(selectedFile, "outside the library");
  await gallery.getByRole("button",{name:"Actions for Original.txt"}).click();
  await expect(gallery.getByRole("button",{name:"Copy to Drive",exact:true})).toBeVisible({timeout:2000});
  await gallery.getByRole("button",{name:"Copy to Drive",exact:true}).click();
  await expect(gallery.getByText("Original.txt",{exact:true})).toBeVisible();
  expect(sent).toBe(0);
  await gallery.getByRole("button",{name:"Copy original",exact:true}).click();
  await expect(gallery.getByText("Copy saved to your Drive. The local original is unchanged.")).toBeVisible();
  expect(sent).toBe(1);
  await gallery.getByRole("button",{name:"Back to files"}).click();
  await gallery.getByRole("button",{name:"Import from Drive",exact:true}).click();
  await expect(gallery.getByRole("button",{name:"Disconnect Drive"})).toHaveCount(0);
  const importButton=gallery.getByRole("button",{name:"Import From Drive.txt",exact:true});
  await expect(importButton).toBeVisible();
  expect(imported).toBe(0);
  await importButton.click();
  await expect(gallery.getByText("Original imported into this device’s Media Library.")).toBeVisible();
  expect(imported).toBe(1);
  await gallery.getByRole("button",{name:"Back to files"}).click();
  await expect(gallery.getByRole("button",{name:"Preview From Drive.txt"})).toBeVisible();
  await expect(gallery.getByRole("button",{name:"Preview Original.txt"})).toBeVisible();
});

test("a lost upload response resumes with the original bytes and no duplicated chunk",async({page})=>{
  const size=2*1024*1024+3;
  const receipts:number[]=[];
  let submitted=0, probes=0;
  await page.addInitScript(()=>{
    localStorage.setItem("dayloop:local-access","true");
    Object.defineProperty(window,"showDirectoryPicker",{configurable:true,value:undefined});
  });
  await page.route("**/api/v1/drive/**",async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.pathname.endsWith("/drive/copy"))return route.fulfill({json:{session:"session"}});
    if(url.searchParams.get("probe")==="true"){
      probes++;
      return route.fulfill({json:{offset:submitted,complete:submitted===size}});
    }
    const bytes=request.postDataBuffer()!;
    expect(Number(url.searchParams.get("offset"))).toBe(submitted);
    expect(bytes.length).toBeLessThanOrEqual(1024*1024);
    expect(bytes[0]).toBe(submitted/1024/1024+1);
    receipts.push(bytes.length);
    submitted+=bytes.length;
    if(receipts.length===1)return route.fulfill({status:502,json:{detail:"Lost response"}});
    return route.fulfill({json:{offset:submitted,complete:submitted===size}});
  });
  await page.goto("/");
  const offsets=await page.evaluate(async()=>{
    const localPath="/src/lib/localMedia.ts", drivePath="/src/lib/driveMedia.ts";
    const local=await import(localPath), drive=await import(drivePath);
    const scope=await local.localMediaScope("local-device");
    const file=new Blob([new Uint8Array(1024*1024).fill(1),new Uint8Array(1024*1024).fill(2),new Uint8Array(3).fill(3)]);
    await local.importMedia(scope,[{name:"Three parts.bin",mime:"application/octet-stream",targets:[],blob:file}]);
    const [entry]=await local.listMedia(scope);
    const result:number[]=[];
    await drive.copyMediaToDrive(scope,entry,new AbortController().signal,(offset:number)=>result.push(offset));
    return result;
  });
  expect(probes).toBe(1);
  expect(receipts).toEqual([1024*1024,1024*1024,3]);
  expect(offsets).toEqual([1024*1024,2*1024*1024,size]);
});

test("a partial Drive acknowledgment resends just unconfirmed bytes",async({page})=>{
  const size=2*1024*1024+3;
  const receipts:number[]=[];
  let submitted=0, probes=0;
  await page.addInitScript(()=>{
    localStorage.setItem("dayloop:local-access","true");
    Object.defineProperty(window,"showDirectoryPicker",{configurable:true,value:undefined});
  });
  await page.route("**/api/v1/drive/**",async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.pathname.endsWith("/drive/copy"))return route.fulfill({json:{session:"session"}});
    if(url.searchParams.get("probe")==="true"){
      probes++;
      return route.fulfill({json:{offset:submitted,complete:submitted===size}});
    }
    const bytes=request.postDataBuffer()!;
    expect(Number(url.searchParams.get("offset"))).toBe(submitted);
    expect(bytes.length).toBeLessThanOrEqual(1024*1024);
    const expected=Buffer.alloc(bytes.length);
    for(let index=0;index<expected.length;index++)
      expected[index]=Math.floor((submitted+index)/(1024*1024))+1;
    expect(bytes.equals(expected)).toBe(true);
    receipts.push(bytes.length);
    submitted+=receipts.length===1?300_000:bytes.length;
    return route.fulfill({json:{offset:submitted,complete:submitted===size}});
  });
  await page.goto("/");
  const offsets=await page.evaluate(async()=>{
    const localPath="/src/lib/localMedia.ts", drivePath="/src/lib/driveMedia.ts";
    const local=await import(localPath), drive=await import(drivePath);
    const scope=await local.localMediaScope("local-device");
    const file=new Blob([new Uint8Array(1024*1024).fill(1),new Uint8Array(1024*1024).fill(2),new Uint8Array(3).fill(3)]);
    await local.importMedia(scope,[{name:"Three parts.bin",mime:"application/octet-stream",targets:[],blob:file}]);
    const [entry]=await local.listMedia(scope);
    const result:number[]=[];
    await drive.copyMediaToDrive(scope,entry,new AbortController().signal,(offset:number)=>result.push(offset));
    return result;
  });
  expect(probes).toBe(0);
  expect(receipts).toEqual([1024*1024,1024*1024,size-(300_000+1024*1024)]);
  expect(offsets).toEqual([300_000,300_000+1024*1024,size]);
});


test("Drive connection controls are hidden while media is paused",async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem("dayloop:local-access","true");
    Object.defineProperty(window,"showDirectoryPicker",{configurable:true,value:undefined});
  });
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"Tester",age:25,role:"working",tour_completed:true}}});
    if(path.endsWith("/drive/status"))return route.fulfill({json:{available:true,connected:false}});
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/e2e/media-component-fixture.html");
  await page.getByRole("button",{name:"Media library",exact:true}).click();
  const gallery=page.getByRole("dialog",{name:"Media library"});
  await gallery.getByRole("button",{name:"Import from Drive",exact:true}).click();
  await expect(gallery.getByRole("button",{name:"Connect your Drive"})).toHaveCount(0);
  await expect(gallery.getByRole("link",{name:"Open Storage settings"})).toHaveAttribute("href","/settings#storage");
  await page.goto("/settings#storage");
  await page.getByText("Local media and backups",{exact:true}).click();
  await expect(page.getByText("Optional Google Drive",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Connect your Drive"})).toHaveCount(0);
  await expect(page.getByText("Local media backup",{exact:true})).toBeVisible();
});
