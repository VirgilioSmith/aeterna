// Run: npm install --no-save playwright; npx playwright install chromium firefox webkit; node tests/enterprise-ui.cjs
// Isolated browser contexts contain synthetic local records only.
const { chromium, firefox, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname,'..');
const source = fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.ok(source.includes('const OKEN_STORAGE=Object.freeze('),'Missing compatibility contract');
assert.ok(!source.includes('El_Bien_'),'Old export prefix');
assert.ok(!source.includes('aeterna-mobile-'),'Old UI identifiers');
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
const sizes=[[320,568],[360,800],[375,812],[390,844],[430,932],[568,320],[768,1024],[820,1180],[1020,768],[1021,768],[1024,768],[1279,800],[1280,800],[1440,900],[1920,1080],[2560,1440]];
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
    await check('Oket branding and theme persistence',async()=>{
     assert.equal(await page.title(),'Oket');
     assert.equal(await page.locator('#sidebar .brand h1').textContent(),'Oket');
     const manifest=await (await page.request.get(base+'/manifest.webmanifest')).json();
     assert.equal(manifest.name,'Oket');
     assert.equal(manifest.short_name,'Oket');
     const control=page.locator('#sidebar .oken-appearance select');
     for(const mode of ['dark','black','light']){
      await control.evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},mode);
      assert.equal(await page.locator('html').getAttribute('data-oken-theme'),mode);
      if(mode==='black')assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');
      if([390,1440].includes(width))await page.screenshot({path:path.join(out,label+'-theme-'+mode+'.png'),animations:'disabled'});
     }
     assert.equal(await page.evaluate(()=>localStorage.getItem('aeterna.ui.appearance.v1')),'light');
    });
    const routes=['chora','empresas','mercado','experiencia','sinergias','filosofia','dashboard','analitica','metas','ventas','caja','agenda','crm','compras','inventario','catalogo','campanas','finanzas','configuracion'];
    for(const route of routes){
     await check('route '+route,async()=>{
      await page.evaluate(id=>go(id),route);
      await page.waitForFunction(id=>document.querySelector('#view-'+id)?.classList.contains('active'),route,{timeout:5000});
      await page.waitForTimeout(90);
      const metrics=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth,active:document.querySelector('.section.active')?.textContent||''}));
      assert.ok(metrics.active.trim().length>0,'Empty route');
      assert.ok(!metrics.active.includes('Error de visualización'),'Render error');
      assert.ok(Math.max(metrics.scroll,metrics.body)<=metrics.width+2,'Page overflow '+JSON.stringify(metrics).slice(0,120));
      if(['chora','dashboard'].includes(route)){
       const summary=page.locator('#view-'+route+' .oken-home-summary');
       await summary.waitFor({state:'visible'});
       const result=await page.evaluate(id=>{
        const root=document.getElementById('view-'+id);
        const summary=root.querySelector('.oken-home-summary');
        const metrics=root.querySelector(id==='chora'?'.ch-flow-values':'.eb6-cash-metrics');
        const details=root.querySelector('.oken-home-details');
        return {labels:Array.from(summary.querySelectorAll('article span'),e=>e.textContent),values:Array.from(summary.querySelectorAll('article strong'),e=>e.textContent),original:Array.from(metrics.children).slice(0,3).map(e=>e.querySelector('strong').textContent.trim()),open:details.open};
       },route);
       assert.deepEqual(result.labels,['Cobros','Egresos','Neto']);
       assert.deepEqual(result.values,result.original);
       assert.equal(result.open,width>1020,'Initial detail state must match the viewport');
       assert.equal(await page.locator('#view-'+route+' .oken-home-quick-grid button').count(),4);
       const detail=page.locator('#view-'+route+' .oken-home-details');
       await detail.locator('summary').click();
       await page.waitForFunction(([id,open])=>document.querySelector('#view-'+id+' .oken-home-details')?.open===open,[route,!result.open]);
       await detail.locator('summary').click();
       await page.waitForFunction(([id,open])=>document.querySelector('#view-'+id+' .oken-home-details')?.open===open,[route,result.open]);
      }
      if([390,1440].includes(width))await page.screenshot({path:path.join(out,label+'-'+route+'.png'),animations:'disabled'});
     });
    }
    await check('responsive POS geometry and breakpoint behavior',async()=>{
     await page.evaluate(()=>go('ventas'));
     await page.locator('.pos-workspace').waitFor({state:'visible'});
     if(width<=1020){
      await page.locator('.oken-pos-stages').waitFor({state:'visible'});
      await page.locator('.pos-catalog').waitFor({state:'visible'});
      await page.locator('.pos-ticket').waitFor({state:'hidden'});
      await page.locator('.oken-pos-stages [data-oken-pos-stage="ticket"]').click();
      await page.locator('.pos-ticket').waitFor({state:'visible'});
      assert.ok(await page.locator('.pos-catalog').isHidden());
      const b=await page.locator('.pos-ticket').boundingBox();assert.ok(b&&b.x>=-2&&b.x+b.width<=width+2,'Mobile ticket clipped');
      await page.locator('.oken-pos-back').click();
      await page.locator('.pos-catalog').waitFor({state:'visible'});
      return;
     }
     const geometry=await page.evaluate(()=>{
      const area=document.querySelector('.pos-workspace'),catalog=document.querySelector('.pos-catalog'),ticket=document.querySelector('.pos-ticket');
      const a=catalog.getBoundingClientRect(),b=ticket.getBoundingClientRect(),w=area.getBoundingClientRect();
      return {width:document.documentElement.clientWidth,area:w.width,catalog:{x:a.x,right:a.right,y:a.y},ticket:{x:b.x,right:b.right,y:b.y},columns:getComputedStyle(area).gridTemplateColumns};
     });
     assert.ok(geometry.catalog.x>=-2&&geometry.ticket.x>=-2&&geometry.catalog.right<=width+2&&geometry.ticket.right<=width+2,'POS columns clipped: '+JSON.stringify(geometry));
     if(width>=1280)assert.ok(geometry.ticket.x>=geometry.catalog.right-2,'Desktop ticket must sit beside catalog');
     else assert.ok(geometry.ticket.y>geometry.catalog.y,'Narrow POS ticket must sit below catalog');
    });
    if([390,1440].includes(width))await check('live resize keeps navigation and business state',async()=>{
     await page.evaluate(()=>go('ventas'));
     const before=await page.evaluate(()=>JSON.stringify({cart,company:state.settings.company}));
     for(const w of [1020,1021,1280,390,width]){
      await page.setViewportSize({width:w,height});
      await page.waitForFunction(w=>document.documentElement.clientWidth===w,w);
      await page.waitForTimeout(120);
      const state=await page.evaluate(()=>({route:view,mobile:getComputedStyle(document.getElementById('mobile-nav')).display!=='none'}));
      assert.equal(state.route,'ventas');
      assert.equal(state.mobile,w<=1020);
      assert.equal(await page.evaluate(()=>JSON.stringify({cart,company:state.settings.company})),before);
     }
    });
    await check('header fits the entire period label',async()=>{
     const period=page.locator('#period-select');
     await period.selectOption('all');
     const geometry=await period.evaluate(select=>{
      const rect=select.getBoundingClientRect();
      const canvas=document.createElement('canvas').getContext('2d');
      const style=getComputedStyle(select);
      canvas.font=`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const label=select.selectedOptions[0].textContent;
      return {width:rect.width,left:rect.left,right:rect.right,label:canvas.measureText(label).width};
     });
     assert.ok(geometry.left>=0&&geometry.right<=width,'Period selector overflows header');
     assert.ok(geometry.width>=geometry.label+32,'Period label is clipped');
     await period.selectOption('month');
     if(width<=1020){
      const register=page.locator('#quick-register');
      const box=await register.boundingBox();
      assert.ok(box&&box.width>=44&&box.height>=44&&box.x+box.width<=width,'Mobile register button is clipped');
      const insideHeader=await register.evaluate(el=>el.closest('.topbar').contains(el)&&!document.getElementById('eb6-mobile-add'));
      assert.ok(insideHeader,'The register action must not float over content');
     }
    });
    await check('global command open and close',async()=>{
     await page.locator('#command-trigger').click();await page.locator('#v3-command-input').fill('inventario');
     assert.ok(await page.locator('#v3-command-back').evaluate(e=>e.classList.contains('open')));
     await page.locator('.ae-command-close').click();assert.ok(await page.locator('#v3-command-back').evaluate(e=>!e.classList.contains('open')));
    });
    if([390,1440].includes(width))await check('global search across group and company',async()=>{
     await page.evaluate(()=>go('dashboard'));
     const trigger=page.locator('#command-trigger');
     const search=page.locator('#v3-command-input');
     await trigger.click();
     await search.fill('filosofia');
     await page.locator('#v3-command-results button').getByText('Filosofía').waitFor();
     await search.press('Enter');
     await page.waitForFunction(()=>view==='filosofia');
     await trigger.click();
     await search.fill('inventario');
     const result=page.locator('#v3-command-results button').filter({hasText:'Inventario'}).first();
     await result.focus();
     await result.press('Enter');
     await page.waitForFunction(()=>view==='inventario');
     await trigger.click();
     await search.fill('zz-no-result');
     assert.equal(await page.locator('#oken-command-status').innerText(),'Sin coincidencias');
     await search.press('Escape');
     assert.ok(await trigger.evaluate(el=>document.activeElement===el));
    });
    await check('product form opens and closes',async()=>{
     await page.evaluate(()=>{go('inventario');formProduct(null);});
     await page.locator('#p-name').fill('Producto QA');
     assert.equal(await page.locator('#p-name').inputValue(),'Producto QA');
     await page.evaluate(()=>closeModal());
    });
    if([390,1440].includes(width))await check('create product and persist IndexedDB after reload',async()=>{
     await page.evaluate(()=>{go('catalogo');formProduct(null);});
     const fixture='Café QA '+width;
     for(const [id,value] of Object.entries({'p-name':fixture,'p-sku':'QA-'+width,'p-niche':'QA','p-group':'Pruebas','p-category':'Temporal','p-price':'125','p-cost':'75','p-initial':'5'}))await page.locator('#'+id).fill(value);
     await page.locator('#modal-content form button[type=submit]').click();
     await page.waitForFunction(name=>state.catalogo.some(p=>p.nombre===name)&&!document.querySelector('#modal-back').classList.contains('open'),fixture,{timeout:10000});
     const snapshot=await page.evaluate(name=>{const p=state.catalogo.find(p=>p.nombre===name);return {price:p.precio,stock:stock(p.id)}},fixture);
     assert.deepEqual(snapshot,{price:125,stock:5});
     await page.reload();
     await page.waitForFunction(name=>state?.catalogo?.some(p=>p.nombre===name),fixture,{timeout:15000});
     assert.equal(await page.evaluate(name=>stock(state.catalogo.find(p=>p.nombre===name).id),fixture),5);
     await page.evaluate(()=>go('catalogo'));
     const catalog=page.locator('#view-catalogo');
     await catalog.locator('#list-search').fill('cafe qa '+width);
     await catalog.getByText(fixture,{exact:true}).waitFor();
     await catalog.locator('#list-search').fill('');
     await page.evaluate(()=>go('inventario'));
     const inventory=page.locator('#view-inventario');
     const filters=inventory.locator('#oken-inventory-filters');
     const search=inventory.locator('#eb5-inv-search');
     const stockRows=inventory.locator('.eb5-inv-tablecard tbody');
     assert.equal(await filters.evaluate(el=>el.open),width!==390);
     await search.fill('  cafe qa '+width+'  ');
     await stockRows.getByText(fixture,{exact:true}).waitFor();
     assert.ok(await search.evaluate(el=>document.activeElement===el));
     if(width===390){
      const toggle=inventory.locator('.eb5-inv-tablecard .ae-record-toggle');
      assert.equal(await toggle.innerText(),'Ver como tabla');
      await toggle.click();
      assert.equal(await toggle.innerText(),'Ver como tarjetas');
      await toggle.click();
      await filters.locator('summary').click();
     }
     const availability=inventory.locator('#eb5-inv-state');
     await availability.selectOption('empty');
     assert.ok(await availability.evaluate(el=>document.activeElement===el));
     await stockRows.getByText('No hay productos',{exact:true}).waitFor();
     await availability.selectOption('available');
     await stockRows.getByText(fixture,{exact:true}).waitFor();
     const fifo=inventory.getByRole('button',{name:'Lotes FIFO'});
     await fifo.press('Enter');
     await inventory.getByRole('heading',{name:'Lotes de compra · FIFO'}).waitFor();
     assert.equal(await fifo.getAttribute('aria-pressed'),'true');
     assert.ok(await fifo.evaluate(el=>document.activeElement===el));
     await inventory.getByRole('button',{name:'Existencias',exact:true}).click();
     await filters.getByRole('button',{name:'Restablecer filtros'}).click();
     assert.equal(await search.inputValue(),'');
     if(width===390){
      await page.evaluate(()=>go('ventas'));
      await page.locator('#pos-search').fill('cafe qa '+width);
      await page.locator('#pos-products [data-action="pos-quick-add"]').first().click();
      const before=await page.evaluate(()=>JSON.stringify(cart));
      await page.locator('.oken-mobile-ticket').click();
      await page.locator('#s-paid').fill('50');
      await page.locator('.oken-pos-back').click();
      await page.locator('.oken-pos-stages [data-oken-pos-stage="ticket"]').click();
      assert.equal(await page.locator('#s-paid').inputValue(),'50');
      assert.equal(await page.evaluate(()=>JSON.stringify(cart)),before);
      await page.locator('.oken-pos-back').click();
      await page.locator('.oken-mobile-ticket').click();
      const checkout=page.locator('.oken-mobile-checkout');await checkout.waitFor({state:'visible'});
      assert.ok(await checkout.isEnabled());
      const box=await checkout.boundingBox();assert.ok(box&&box.y+box.height<=height&&box.x>=0&&box.x+box.width<=width+1,'Checkout outside viewport');
      const countBefore=await page.evaluate(()=>state.ventas.length);
      await checkout.click();
      await page.waitForFunction(count=>state.ventas.length===count+1&&cart.length===0,countBefore,{timeout:10000});
      const sale=await page.evaluate(name=>({total:state.ventas.at(-1).total,paid:state.ventas.at(-1).cobrado,stock:stock(state.catalogo.find(p=>p.nombre===name).id)}),fixture);
      assert.deepEqual(sale,{total:125,paid:50,stock:4});
      await page.waitForFunction(()=>document.querySelector('.oken-mobile-checkout')?.disabled===true);
      const receipt=page.locator('.oken-sale-result');await receipt.waitFor({state:'visible'});
      assert.ok((await receipt.innerText()).includes('Venta registrada'));
      assert.ok((await receipt.innerText()).includes('Pendiente'));
      await receipt.getByRole('button',{name:'Ver comprobante'}).click();
      await page.locator('#modal-back.open').waitFor({state:'visible'});
      await page.evaluate(()=>closeModal());
      await receipt.getByRole('button',{name:'Nueva venta'}).click();
      await page.locator('.pos-catalog').waitFor({state:'visible'});
      assert.equal(await page.evaluate(()=>cart.length),0);


     }
     await page.evaluate(()=>go('inventario'));
    });
    await check('accessibility scan (report only)',async()=>{
     await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
     const audit=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return {violations:r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.length,help:v.help})),passes:r.passes.length};});
     fs.writeFileSync(path.join(out,label+'-accessibility.json'),JSON.stringify(audit,null,2));
    });
    if(width<=1020)await check('mobile menu and POS ticket shortcut',async()=>{
     await page.evaluate(()=>go('ventas'));
     const shortcut=page.locator('.oken-mobile-ticket');await shortcut.waitFor({state:'visible'});
     assert.ok((await shortcut.innerText()).includes('Ticket actual'));
     await shortcut.click();assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('pos-ticket')),true);
     await page.locator('.oken-pos-back').click();await shortcut.waitFor({state:'visible'});
     await page.locator('.oken-pos-stages [data-oken-pos-stage="history"]').click();await page.locator('#view-ventas .os-records').waitFor({state:'visible'});
     await page.locator('.oken-pos-stages [data-oken-pos-stage="catalog"]').click();await page.locator('.pos-catalog').waitFor({state:'visible'});
     await page.locator('#mobile-nav [data-view="more"]').click();
     await page.locator('#sidetray .oken-menu-close').click();
     assert.equal(await page.locator('#sidetray').evaluate(el=>el.classList.contains('open')),false);
     await page.evaluate(()=>go('inventario'));await shortcut.waitFor({state:'hidden'});
    });
    if(width<=1020)await check('mobile quick actions and menu search',async()=>{
     await page.evaluate(()=>go('dashboard'));
     const quick=page.locator('#view-dashboard.active .oken-home-quick');await quick.waitFor({state:'visible'});
     assert.equal(await quick.locator('button').count(),4);
     await quick.locator('[data-view="caja"]').click();
     await page.waitForFunction(()=>view==='caja');
     await page.locator('#mobile-nav [data-view="more"]').click();
     const search=page.locator('.oken-menu-search input');await search.fill('zz-no-module');
     await page.locator('.oken-menu-empty').waitFor({state:'visible'});
     await search.fill('inventario');
     await page.locator('.oken-menu-empty').waitFor({state:'hidden'});
     const matches=page.locator('#sidetray .navscroll button[data-view="inventario"]:visible');assert.ok(await matches.count()>0);
     await matches.first().click();await page.waitForFunction(()=>view==='inventario');
    });
    if(width<=1020)await check('mobile dock stays within viewport',async()=>{
     const b=await page.locator('#mobile-nav').boundingBox();assert.ok(b&&b.y+b.height<=height+1&&b.x>=0&&b.x+b.width<=width+1,'Dock outside viewport');
     const buttons=await page.locator('#mobile-nav button').all();assert.equal(buttons.length,5);
     for(const btn of buttons){const box=await btn.boundingBox();assert.ok(box&&box.width>=44&&box.height>=44,'Small dock target');}
     assert.ok(b.width<=390&&b.height<=58,'Dock should be compact');
     assert.equal(await page.locator('#mobile-nav [aria-current="page"]').count(),1);
     const active=page.locator('#mobile-nav [aria-current="page"] .oken-dock-icon');
     assert.equal(await active.count(),1);
     await page.evaluate(()=>document.body.classList.add('ae-keyboard'));
     await page.locator('#mobile-nav').waitFor({state:'hidden'});
     await page.evaluate(()=>document.body.classList.remove('ae-keyboard'));
     await page.locator('#mobile-nav').waitFor({state:'visible'});
     await page.locator('#mobile-nav [data-view="more"]').click();
     await page.locator('#mobile-nav').waitFor({state:'hidden'});
     await page.locator('#sidetray .oken-menu-close').click();
     await page.locator('#mobile-nav').waitFor({state:'visible'});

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