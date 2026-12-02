// Run: npm install --no-save playwright; npx playwright install chromium firefox webkit; node tests/enterprise-ui.cjs
// Isolated browser contexts contain synthetic local records only.
const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname,'..');
const source = fs.readFileSync(path.join(root,'index.html'),'utf8');
const scripts = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
for(const [i,m] of scripts.entries()){try{new Function(m[1]);}catch(e){throw new Error('Script '+(i+1)+': '+e.message);}}
new Function(fs.readFileSync(path.join(root,'sw.js'),'utf8'));
const out=path.join(root,'test-results');fs.mkdirSync(out,{recursive:true});
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
 const p=file===root?path.join(root,'index.html'):file;
 if(!p.startsWith(root+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404);res.end();return;}
 const ext=path.extname(p);res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.js':'application/javascript','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'})[ext]||'application/octet-stream');res.end(fs.readFileSync(p));
});
const kind=process.env.BROWSER||'chromium';
const engine=({chromium,firefox,webkit,edge:chromium})[kind];
const sizes=[[320,568],[360,800],[390,844],[430,932],[568,320],[768,1024],[1024,768],[1280,800],[1440,900],[1920,1080],[2560,1440]];
const results=[];
async function run(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await engine.launch(kind==='edge'?{channel:'msedge'}:{});
 try{
  for(const [width,height] of sizes){
   const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<768,serviceWorkers:'block'});
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const label=kind+'-'+width+'x'+height;
   const check=async(name,fn)=>{try{await fn();results.push({device:label,test:name,pass:true});}catch(e){results.push({device:label,test:name,pass:false,error:String(e.message).slice(0,500)});}};
   try{
    await page.goto(base+'/index.html');await page.waitForFunction(()=>document.querySelector('#mobile-nav .ae-dock-item')&&document.querySelector('.section.active')?.textContent.trim(),{},{timeout:15000});
    await check('Öken branding and theme persistence',async()=>{
     assert.ok((await page.title()).startsWith('Öken'));
     const control=page.locator('#sidebar .oken-appearance select');
     for(const mode of ['dark','black','light']){
      await control.evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},mode);
      assert.equal(await page.locator('html').getAttribute('data-oken-theme'),mode);
      if(mode==='black')assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');
      if([390,1440].includes(width))await page.screenshot({path:path.join(out,label+'-theme-'+mode+'.png'),animations:'disabled'});
     }
     assert.equal(await page.evaluate(()=>localStorage.getItem('aeterna.ui.appearance.v1')),'light');
    });
    const routes=['chora','empresas','mercado','dashboard','inventario','ventas','caja','configuracion'];
    for(const route of routes){
     await check('route '+route,async()=>{
      await page.evaluate(id=>go(id),route);
      await page.waitForFunction(id=>document.querySelector('#view-'+id)?.classList.contains('active'),route,{timeout:5000});
      await page.waitForTimeout(90);
      const metrics=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth,active:document.querySelector('.section.active')?.textContent||''}));
      assert.ok(metrics.active.trim().length>0,'Empty route');
      assert.ok(!metrics.active.includes('Error de visualización'),'Render error');
      assert.ok(Math.max(metrics.scroll,metrics.body)<=metrics.width+2,'Page overflow '+JSON.stringify(metrics).slice(0,120));
      if([390,1440].includes(width))await page.screenshot({path:path.join(out,label+'-'+route+'.png'),animations:'disabled'});
     });
    }
    await check('global command open and close',async()=>{
     await page.locator('#command-trigger').click();await page.locator('#v3-command-input').fill('inventario');
     assert.ok(await page.locator('#v3-command-back').evaluate(e=>e.classList.contains('open')));
     await page.locator('.ae-command-close').click();assert.ok(await page.locator('#v3-command-back').evaluate(e=>!e.classList.contains('open')));
    });
    await check('product form opens and closes',async()=>{
     await page.evaluate(()=>{go('inventario');formProduct(null);});
     await page.locator('#p-name').fill('Producto QA');
     assert.equal(await page.locator('#p-name').inputValue(),'Producto QA');
     await page.evaluate(()=>closeModal());
    });
    if(width<=1020)await check('mobile dock stays within viewport',async()=>{
     const b=await page.locator('#mobile-nav').boundingBox();assert.ok(b&&b.y+b.height<=height+1&&b.x>=0&&b.x+b.width<=width+1,'Dock outside viewport');
     const buttons=await page.locator('#mobile-nav button').all();assert.equal(buttons.length,5);
     for(const btn of buttons){const box=await btn.boundingBox();assert.ok(box&&box.width>=44&&box.height>=44,'Small dock target');}
    });
    await check('navigation timing recorded',async()=>{
     const perf=await page.evaluate(()=>{const n=performance.getEntriesByType('navigation')[0];return {domInteractive:n?.domInteractive,loadEventEnd:n?.loadEventEnd};});
     assert.ok(Number.isFinite(perf.domInteractive));fs.appendFileSync(path.join(out,kind+'-timing.jsonl'),JSON.stringify({device:label,...perf})+'\\n'.replace('\\n','\n'));
    });
    await check('no uncaught JavaScript errors',async()=>assert.deepEqual(errors,[]));
   }catch(e){results.push({device:label,test:'startup',pass:false,error:String(e.message).slice(0,500)});}
   finally{await ctx.close();}
  }
 }finally{await browser.close();}
}
run().catch(e=>{results.push({device:kind,test:'runner',pass:false,error:String(e)});}).finally(()=>{
 server.close();fs.writeFileSync(path.join(out,kind+'.json'),JSON.stringify(results,null,2));
 const failed=results.filter(r=>!r.pass);console.log(JSON.stringify({browser:kind,total:results.length,passed:results.length-failed.length,failed:failed.length,failures:failed},null,2));if(failed.length)process.exitCode=1;
});