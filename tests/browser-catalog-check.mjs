import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHistoryHandler} from '../history-api/worker.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const jszip=fs.readFileSync(new URL('../vendor/jszip.min.js',import.meta.url),'utf8');
const defaults=JSON.parse(html.match(/id="activeCatalogData" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const files=new Map([['parts.json',JSON.stringify(defaults)]]),revisions=new Map([['parts.json','sha-0']]);
let revision=0,failSave=false;
const handler=createHistoryHandler({fetch:async(url,init)=>{
 const file=new URL(url).pathname.split('/contents/')[1];assert.ok(['parts.json','history.json'].includes(file));assert.equal(init.redirect,'manual');
 if(init.method==='PUT'){const body=JSON.parse(init.body);if(files.has(file)&&body.sha!==revisions.get(file))return Response.json({},{status:409});files.set(file,Buffer.from(body.content,'base64').toString('utf8'));revisions.set(file,'sha-'+ ++revision);return Response.json({commit:{sha:'test'},content:{sha:revisions.get(file)}},{status:201})}
 return files.has(file)?Response.json({content:Buffer.from(files.get(file)).toString('base64'),encoding:'base64',size:Buffer.byteLength(files.get(file)),sha:revisions.get(file)}):Response.json({},{status:404});
}});
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'}),errors=[];
async function makePage(width=1440){
 const context=await browser.newContext({viewport:{width,height:1050}});
 await context.addInitScript(()=>{window.copied=[];Object.defineProperty(navigator,'clipboard',{value:{write:async items=>{for(const item of items)for(const type of item.types)window.copied.push({type,text:await(await item.getType(type)).text()})},writeText:async text=>window.copied.push({type:'text/plain',text})}})});
 await context.route('**/*',async route=>{
  const req=route.request();
  if(req.url().includes('.workers.dev/api/')){
   const headers=new Headers(await req.allHeaders());headers.set('Origin','https://lawcombo.github.io');
   if(failSave&&req.method()==='PUT')return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':'https://lawcombo.github.io'},contentType:'application/json',body:JSON.stringify({error:'시험: 저장 연결 오류'})});
   const response=await handler(new Request(req.url(),{method:req.method(),headers,...(req.postData()?{body:req.postData()}:{})}),{GITHUB_TOKEN:'github_pat_TestOnly'});
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
  }
  if(new URL(req.url()).pathname.endsWith('/vendor/jszip.min.js'))return route.fulfill({contentType:'application/javascript',body:jszip});
  return route.fulfill({contentType:'text/html',body:html});
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto('https://lawcombo.github.io/kiosk-order/');return{page,context};
}
async function openManager(page){await page.getByRole('button',{name:'부품 P/N·단가 관리',exact:true}).click();await page.waitForFunction(()=>manager.loaded&&!manager.loading)}
async function saveManager(page){await page.locator('#saveCatalogButton').click();await page.waitForFunction(()=>!manager.saving&&!manager.dirty)}
async function screenshot(page,name){if(process.env.CHECK_SCREENSHOTS_DIR)await page.screenshot({path:path.join(process.env.CHECK_SCREENSHOTS_DIR,name+'.png')})}
try{
 const {page,context}=await makePage();
 assert.equal(await page.locator('body>header .brand').textContent(),'무인숙박 설치 품목 관리 및 출하 신청');
 const headerBrandBox=await page.locator('body>header .brand').boundingBox(),firstPanelBox=await page.locator('main>div>.panel').first().boundingBox(),headerActionsBox=await page.locator('body>header .toolbar').boundingBox(),summaryBox=await page.locator('main>.summary').boundingBox();
 assert.ok(Math.abs(headerBrandBox.x-firstPanelBox.x)<=1,'header left edge aligns with the body');
 assert.ok(Math.abs((headerActionsBox.x+headerActionsBox.width)-(summaryBox.x+summaryBox.width))<=1,'header right edge aligns with the body');
 assert.equal(await page.getByRole('button',{name:'신청서 불러오기',exact:true}).count(),0);
 assert.equal(await page.locator('#saveHistoryButton').textContent(),'이력 저장');
 assert.equal(await page.getByText('이 모델의 기본 부품·P/N 보기',{exact:true}).count(),0);
 assert.equal(await page.locator('#baseTable').count(),0);
 assert.equal(await page.locator('#infoForm [data-emphasis]').count(),14);
 assert.equal(await page.locator('#sumPn').count(),0);
 assert.equal(await page.locator('.summary-cost-card').count(),1);
 assert.equal((await page.locator('.summary-actions').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)),2);
 assert.ok((await page.locator('.summary').textContent()).includes('자료 내려받기'));
 const typeCardsText=await page.locator('#types').textContent();for(const removedCopy of ['현금 입·출금기 기본 포함','슬림 함체 · 여권스탠드 기본 포함','키오스크 없이 필요한 장비만 선택'])assert.ok(!typeCardsText.includes(removedCopy));assert.ok(typeCardsText.includes('NO KIOSK'));
 assert.deepEqual(await page.locator('#models .model .tag').allTextContents(),['G1','G2']);
 assert.deepEqual(await page.locator('#models .model strong').allTextContents(),['AIBOX 토출형','AIBOX 발행형']);
 assert.equal((await page.locator('#models').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)),2);
 const modelCardRows=await page.locator('#models .model').evaluateAll(cards=>cards.map(card=>Math.round(card.getBoundingClientRect().top)));assert.equal(new Set(modelCardRows).size,1,'desktop model cards stay on one row');
 assert.equal(await page.locator('#models .model-head').count(),2);const generalModelHeader=await page.locator('#models .model-head').nth(1).evaluate(el=>getComputedStyle(el).backgroundColor);await page.evaluate(()=>{state.type='slim';state.model=1;render()});assert.deepEqual(await page.locator('#models .model .tag').allTextContents(),['S1','S2']);const slimModelHeader=await page.locator('#models .model-head').nth(1).evaluate(el=>getComputedStyle(el).backgroundColor);assert.notEqual(generalModelHeader,slimModelHeader,'general and slim model headers use different backgrounds');assert.ok(await page.locator('#models .model').first().evaluate(el=>el.classList.contains('model-slim')));await screenshot(page,'slim-model-card-headers');await page.evaluate(()=>{state.type='general';state.model=1;render()});
 await screenshot(page,'two-model-cards');
 for(const key of ['date','install','installTime']){const picker=page.locator(`[data-key="${key}"]`);await picker.evaluate(el=>Object.defineProperty(el,'showPicker',{value:()=>{el.dataset.pickerOpened='true'}}));await picker.click({position:{x:12,y:12}});assert.equal(await picker.getAttribute('data-picker-opened'),'true',key+' picker opens from the input body')}
 const initial=await page.evaluate(()=>calc().total);
 for(const type of ['general','slim'])for(const model of [1,2]){await page.evaluate(([kind,value])=>{state.type=kind;state.model=value;render()},[type,model]);const messages=await page.locator('#warnings').textContent();for(const obsolete of ['슬림형 브라켓은 잠정단가 적용','카드발행기: 도어락 연동·장착 부속 확인','AI BOX의 녹화·저장·조회 구성 확인'])assert.ok(!messages.includes(obsolete))}await page.evaluate(()=>{state.type='general';state.model=1;render()});
 for(const type of ['general','slim']){await page.evaluate(kind=>{state.type=kind;state.model=1;state.showCost=true;render()},type);const breakdown=page.locator('#costBreakdown'),label=type==='general'?'일반형':'슬림형',text=await breakdown.textContent();assert.ok(text.includes(label+' 고정 부품'));assert.ok(text.includes(label+' 고정 부품 소계'));assert.ok(text.includes('모델별 포함 장비 소계'));assert.deepEqual(await breakdown.locator('.breakdown-section').allTextContents(),[label+' 고정 부품','모델별 포함 장비']);assert.deepEqual(await breakdown.locator('.breakdown-section td').evaluateAll(cells=>cells.map(cell=>getComputedStyle(cell).textAlign)),['left','left']);assert.ok(!text.includes('카드토출기는 함체, NVR은 저장용 HDD를 함께 포함합니다.'));assert.equal(await breakdown.getByRole('button',{name:/고정/}).count(),0)}await page.evaluate(()=>{state.type='general';state.model=1;state.showCost=false;render()});
 await page.evaluate(()=>scrollTo(0,300));const modalBackgroundY=await page.evaluate(()=>scrollY);await openManager(page);
 assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).overflow),'hidden');await page.mouse.move(5,5);await page.mouse.wheel(0,600);await page.waitForTimeout(50);assert.equal(await page.evaluate(()=>scrollY),modalBackgroundY,'main page stays fixed while a modal is open');
 assert.equal(await page.getByRole('tab',{name:/모델 구성/}).getAttribute('aria-selected'),'true');
 assert.deepEqual(await page.locator('.manager-model-tabs .btn').allTextContents(),['G1 일반형','G2 일반형','S1 슬림형','S2 슬림형']);
 await page.getByRole('tab',{name:/필수항목/}).click();
 await page.getByRole('button',{name:'+ 필수항목 추가',exact:true}).click();
 const addedRequired=page.locator('.manager-part-row').last(),requiredId=await addedRequired.getAttribute('data-required-row');
 await addedRequired.getByLabel('필수항목명',{exact:true}).fill('관리 시험 필수품');
 await addedRequired.getByLabel('P/N',{exact:true}).fill('REQ-PN');
 await addedRequired.getByLabel('금액',{exact:true}).fill('');
 await addedRequired.getByLabel('기본 수량',{exact:true}).fill('2');
 await page.locator('[data-required-row="g8"]').getByLabel('금액',{exact:true}).fill('100000');
 await page.getByRole('tab',{name:/추가 옵션/}).click();
 await page.getByLabel('새 옵션 그룹 이름',{exact:true}).fill('시험 옵션');await page.getByRole('button',{name:'+ 그룹 추가',exact:true}).click();
 await page.getByRole('button',{name:'+ 이 그룹에 옵션 추가',exact:true}).click();
 const option=page.locator('.manager-option-row').last(),optionId=await option.getAttribute('data-option-row');
 await option.getByLabel('옵션명',{exact:true}).fill('관리 시험 장치 <b>표시</b>');
 await option.getByLabel('옵션 P/N',{exact:true}).fill('');
 await option.getByLabel('옵션 금액',{exact:true}).fill('');
 await option.getByLabel('옵션 단위',{exact:true}).selectOption('대');
 const newGroupBox=await page.locator('.manager-new-group').boundingBox(),groupTabsBox=await page.locator('.manager-group-tabs').boundingBox(),currentGroupBox=await page.locator('.manager-current-group').boundingBox();
 assert.ok(newGroupBox.y<groupTabsBox.y&&groupTabsBox.y<currentGroupBox.y,'option group controls follow create, tabs, current-group order');
 const currentControls=await page.locator('.manager-current-group').locator('input,button').evaluateAll(elements=>elements.map(el=>Math.round(el.getBoundingClientRect().top)));
 assert.equal(new Set(currentControls).size,1,'current group name, rename and add-option controls stay on one desktop row');
 await page.locator(`[data-option-row="${optionId}"]`).getByLabel('옵션 그룹',{exact:true}).selectOption('교체·기타');
 assert.equal(await page.evaluate(id=>manager.draft.options.find(o=>o.id===id).group,optionId),'교체·기타');
 const groupRows=page.locator('.manager-option-row');
 const currentOrder=()=>groupRows.evaluateAll(rows=>rows.map(row=>row.dataset.optionRow));
 const originalOrder=await currentOrder();
 const reorderedOption=page.locator('[data-option-row="'+optionId+'"]');
 const moveUp=reorderedOption.getByRole('button',{name:/위로 이동/});
 const moveDown=reorderedOption.getByRole('button',{name:/아래로 이동/});
 assert.equal(originalOrder.at(-1),optionId);
 assert.equal(await moveDown.isDisabled(),true);
 assert.equal(await groupRows.first().getByRole('button',{name:/위로 이동/}).isDisabled(),true);
 const expectedOrder=[...originalOrder.slice(0,-2),optionId,originalOrder.at(-2)];
 await moveUp.click();
 assert.deepEqual(await currentOrder(),expectedOrder);
 await moveDown.click();
 assert.deepEqual(await currentOrder(),originalOrder);
 await moveUp.click();
 assert.equal(await page.evaluate(id=>catalog.options.some(option=>option.id===id),optionId),false);
 assert.equal(await groupRows.first().evaluate(row=>row.scrollWidth<=row.clientWidth),true,'option controls fit the desktop row');
 const optionPartId=await page.evaluate(id=>manager.draft.options.find(o=>o.id===id).ids[0],optionId);
 await page.getByRole('tab',{name:/모델 구성/}).click();
 assert.ok((await page.locator('.manager-readonly').textContent()).includes('관리 시험 필수품'));
 assert.equal(await page.locator('.manager-readonly input').count(),0);
 const modelFieldTops=await page.locator('.manager-model-fields input').evaluateAll(elements=>elements.map(el=>Math.round(el.getBoundingClientRect().top)));
 assert.equal(new Set(modelFieldTops).size,1,'model name and description fields stay on one desktop row');
 await page.locator('#modelPartPicker').selectOption(optionId);await page.getByRole('button',{name:'+ 모델에 추가',exact:true}).click();
 await page.locator(`[data-model-part="${optionPartId}"]`).getByLabel(/수량/).fill('3');
 const previousSpecific=await page.evaluate(id=>{const m=manager.draft.models.find(model=>model.id==='G1'),required=requiredPartIds(manager.draft,m.type),specific=m.items.filter(row=>!required.has(row.partId)),position=specific.findIndex(row=>row.partId===id);return position>0?{id:specific[position-1].partId,van:specific[position-1].van}:null},optionPartId);assert.ok(previousSpecific);
 await page.locator(`[data-model-part="${optionPartId}"]`).getByRole('button',{name:/위로 이동/}).click();
 assert.equal(await page.evaluate(([id,previous])=>{const m=manager.draft.models.find(model=>model.id==='G1');return m.items.findIndex(row=>row.partId===id)<m.items.findIndex(row=>row.partId===previous)},[optionPartId,previousSpecific.id]),true);
 for(const selector of ['.manager-header','.manager-footer']){const box=await page.locator(selector).boundingBox();assert.ok(box.y>=0&&box.y+box.height<=1050,'editor chrome remains visible: '+selector)}
 await screenshot(page,'catalog-model-editor');
 assert.equal(await page.evaluate(()=>calc().total),initial);
 failSave=true;await page.locator('#saveCatalogButton').click();await page.waitForFunction(()=>!manager.saving&&document.getElementById('managerStatus').classList.contains('error'));
 assert.equal(await page.evaluate(()=>manager.dirty),true);assert.equal(await page.evaluate(()=>calc().total),initial);
 failSave=false;await saveManager(page);
 const stored=JSON.parse(files.get('parts.json')),newOption=stored.options.find(o=>o.id===optionId);
 assert.deepEqual(stored.options.filter(option=>option.group==='교체·기타').map(option=>option.id),expectedOrder);
 assert.equal(stored.parts.find(p=>p.id===optionPartId).pn,'-');assert.equal(stored.parts.find(p=>p.id===optionPartId).price,null);assert.equal(stored.models[0].items.find(row=>row.partId===optionPartId).qty,3);assert.ok(stored.models[0].items.findIndex(row=>row.partId===optionPartId)<stored.models[0].items.findIndex(row=>row.partId===previousSpecific.id));
 assert.ok(stored.models.filter(m=>m.type==='general').every(m=>m.items.some(row=>row.partId===requiredId&&row.qty===2)));
 await page.getByRole('button',{name:'G2 일반형',exact:true}).click();assert.equal(await page.evaluate(()=>manager.model),'G2');
 await page.locator('#closeSettingsButton').click();
 const mainOrder=await page.locator('#options .option input[type=number]').evaluateAll((inputs,ids)=>
  inputs.map(input=>input.getAttribute('aria-label').replace(/ 수량$/,'')).filter(id=>ids.includes(id)),expectedOrder);
 assert.deepEqual(mainOrder,expectedOrder);
 assert.equal(await page.evaluate(([id,previous,van])=>{const rows=baseParts('general',1,van==='ALL'?'NICE':van);return rows.findIndex(row=>row.id===id)<rows.findIndex(row=>row.id===previous)},[optionPartId,previousSpecific.id,previousSpecific.van]),true,'saved model-part order reaches the main configuration');
 assert.equal((await page.locator('#options .optionalGroup').allTextContents()).filter(group=>group==='교체·기타').length,1,'existing option group heading remains unique after moving an option');
 assert.equal(await page.locator('body>header').evaluate(el=>getComputedStyle(el).position),'sticky');await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(50);assert.ok((await page.locator('body>header').boundingBox()).y<=1,'main header stays visible while scrolling');await page.evaluate(()=>scrollTo(0,0));
 assert.equal(await page.evaluate(()=>calc().total),initial-1250000+100000);
 await page.evaluate(()=>{state.showCost=true;render()});const unneededRow=page.locator('#costBreakdown tbody tr').filter({hasText:'함체'}).first(),unneededButton=unneededRow.getByRole('button',{name:'불필요',exact:true}),unneededButtonBox=await unneededButton.boundingBox(),unneededNameBox=await unneededRow.locator('.breakdown-name').boundingBox(),unneededCost=await page.evaluate(()=>{const part=calc().base.find(p=>p.id==='g8');return part.price*part.qty*state.qty}),totalBeforeUnneeded=await page.evaluate(()=>calc().total);assert.ok(unneededButtonBox.x<unneededNameBox.x,'unneeded button is left of the equipment name');await unneededButton.click();assert.equal(await page.evaluate(()=>calc().base.find(p=>p.id==='g8').unneeded),true);assert.equal(await page.evaluate(()=>calc().total),totalBeforeUnneeded-unneededCost);assert.ok((await unneededRow.getAttribute('class')).includes('breakdown-unneeded'));assert.equal(await unneededRow.locator('.breakdown-name').evaluate(el=>getComputedStyle(el).textDecorationLine),'line-through');await screenshot(page,'unneeded-part-control');
 assert.ok((await page.locator('#options').textContent()).includes('관리 시험 장치 <b>표시</b>'));
 assert.equal(await page.locator('#options b b').count(),0);
 await page.getByLabel('passport 수량',{exact:true}).fill('3');await page.getByLabel('passport 수량',{exact:true}).press('Tab');
 assert.equal(await page.evaluate(()=>calc().lines.find(row=>row.id==='g20').qty),1);assert.equal(await page.evaluate(()=>calc().lines.find(row=>row.id==='o52').qty),3);assert.equal(await page.evaluate(()=>calc().adjust),0);assert.equal(await page.evaluate(()=>calc().total),totalBeforeUnneeded-unneededCost+2700000);assert.match(await page.locator('#sumOptions').textContent(),/여권인식기 \(다윈\) 3개/);assert.doesNotMatch(await page.locator('#sumOptions').textContent(),/차감/);
 await page.locator('[data-key="applicant"]').fill('강조 신청자 / 운영팀');await page.locator('[data-key="nickname"]').fill('강조 키오스크');await page.locator('[data-emphasis="applicant"]').check();await page.locator('[data-emphasis="nickname"]').check();
 await page.getByRole('button',{name:'요청 내용 복사',exact:true}).click();await page.waitForFunction(()=>window.copied.length>0);assert.ok(await page.evaluate(()=>window.copied.some(item=>item.text.includes('관리 시험 장치'))));assert.ok(await page.evaluate(()=>window.copied.some(item=>item.type==='text/plain'&&item.text.includes('여권인식기 (다윈) 3개')&&item.text.includes('KI00516')&&!item.text.includes('와이즈큐브 제외 금액'))));assert.ok(await page.evaluate(()=>window.copied.some(item=>item.type==='text/plain'&&item.text.includes('[불필요 · 출하 제외] 함체'))));assert.ok(await page.evaluate(()=>window.copied.some(item=>item.type==='text/plain'&&item.text.includes('★ 신청자: 강조 신청자 / 운영팀')&&item.text.includes('★ 키오스크 닉네임: 강조 키오스크'))));const copiedHtml=await page.evaluate(()=>window.copied.find(item=>item.type==='text/html').text);assert.ok(copiedHtml.includes('<span class="info-emphasis-label" style="color:#c62828;font-weight:700">★ 신청자 / 소속</span>'));assert.ok(copiedHtml.includes('<span class="info-emphasis" style="color:#c62828;font-weight:700">강조 신청자 / 운영팀</span>'));assert.ok(copiedHtml.includes('<span class="info-emphasis-label" style="color:#c62828;font-weight:700">★ 키오스크 닉네임</span>'));assert.ok(copiedHtml.includes('<span class="info-emphasis" style="color:#c62828;font-weight:700">강조 키오스크</span>'));assert.ok(copiedHtml.includes('req-unneeded-row'));assert.ok(copiedHtml.includes('text-decoration:line-through'));assert.ok(copiedHtml.includes('<th style="background:#edf3f8;border:1px solid #dce4ed;padding:8px;text-align:left;vertical-align:middle;overflow-wrap:anywhere"><span class="info-emphasis-label"'));
 await page.getByRole('button',{name:'인쇄',exact:true}).click();const previewText=await page.locator('#previewPaper').textContent();assert.ok(previewText.includes('관리 시험 장치'));assert.ok(previewText.includes('여권인식기 (다윈)'));assert.ok(!previewText.includes('와이즈큐브 제외 금액'));assert.equal(await page.locator('#previewPaper .req-unneeded-row').count(),1);assert.equal(await page.locator('#previewPaper .req-unneeded').first().evaluate(el=>getComputedStyle(el).textDecorationLine),'line-through');assert.deepEqual(await page.locator('#previewPaper .info-emphasis').evaluateAll(nodes=>nodes.map(node=>({text:node.textContent,color:getComputedStyle(node).color}))),[{text:'강조 신청자 / 운영팀',color:'rgb(198, 40, 40)'},{text:'강조 키오스크',color:'rgb(198, 40, 40)'}]);assert.deepEqual(await page.locator('#previewPaper .info-emphasis-label').evaluateAll(nodes=>nodes.map(node=>({text:node.textContent,color:getComputedStyle(node).color}))),[{text:'★ 신청자 / 소속',color:'rgb(198, 40, 40)'},{text:'★ 키오스크 닉네임',color:'rgb(198, 40, 40)'}]);const copiedSections=await page.evaluate(html=>[...new DOMParser().parseFromString(html,'text/html').querySelectorAll('h3')].map(node=>node.textContent),copiedHtml),printedSections=await page.locator('#previewPaper h3').allTextContents();assert.deepEqual(printedSections,copiedSections);const a4Pages=page.locator('#previewPaper>.email-print-sheet');assert.equal(await a4Pages.count(),3);for(const box of await a4Pages.evaluateAll(nodes=>nodes.map(node=>({width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height}))))assert.ok(Math.abs(box.height/box.width-297/210)<.03,`A4 ratio: ${box.width}x${box.height}`);assert.deepEqual(await page.locator('#previewPaper .print-page-number').allTextContents(),['1 / 3','2 / 3','3 / 3']);assert.equal(await page.locator('#previewPaper .req-pn').first().evaluate(el=>getComputedStyle(el).fontSize),'11.5px');assert.ok((await page.locator('#printPreview small').textContent()).includes('요청 내용 복사와 동일'));await screenshot(page,'emphasized-field-star');await page.locator('#printPreview').getByRole('button',{name:'닫기',exact:true}).click();
 await page.getByRole('button',{name:'전체 모델 원가 구성 내려받기',exact:true}).click();const cover=page.locator('#catalogPaper .catalog-cover');assert.deepEqual(await cover.locator('.req-section').allTextContents(),['01일반형 모델별 원가 요약','02슬림형 모델별 원가 요약']);assert.equal(await cover.locator('.req-table').count(),2);assert.ok(!(await cover.textContent()).includes('원가 구성 기준'));assert.ok((await page.locator('[data-catalog-model="G1"]').textContent()).includes('관리 시험 장치'));
 const workbook=await page.evaluate(async()=>{const bytes=await buildCatalogExcel(),zip=await JSZip.loadAsync(bytes);return{size:bytes.length,names:Object.keys(zip.files),workbook:await zip.file('xl/workbook.xml').async('string'),summary:await zip.file('xl/worksheets/sheet1.xml').async('string'),general:await zip.file('xl/worksheets/sheet2.xml').async('string'),slim:await zip.file('xl/worksheets/sheet3.xml').async('string')}});
 assert.ok(workbook.size>5000);assert.ok(workbook.names.includes('[Content_Types].xml'));assert.ok(workbook.workbook.includes('모델별 원가 요약'));assert.ok(workbook.workbook.includes('일반형 부품 상세'));assert.ok(workbook.workbook.includes('슬림형 부품 상세'));assert.ok(workbook.summary.includes('NICE VAN 최종 원가'));assert.ok(workbook.summary.includes('SUMIFS'));assert.ok(workbook.general.includes('관리 시험 장치'));assert.ok(workbook.general.includes('REQ-PN'));assert.match(workbook.slim,/>S2</);assert.doesNotMatch(workbook.summary+workbook.general+workbook.slim,/>[GS][34]</);
 const downloadEvent=page.waitForEvent('download');await page.locator('#catalogPreview').getByRole('button',{name:'EXCEL로 내려받기',exact:true}).click();const excelDownload=await downloadEvent;assert.equal(excelDownload.suggestedFilename(),'키오스크_제품유형별_모델별_원가구성.xlsx');if(process.env.CHECK_EXCEL_PATH)await excelDownload.saveAs(path.resolve(process.env.CHECK_EXCEL_PATH));const excelPath=await excelDownload.path(),excelBytes=fs.readFileSync(excelPath);assert.equal(excelBytes.subarray(0,4).toString('hex'),'504b0304');
 await page.locator('#catalogPreview').getByRole('button',{name:'닫기',exact:true}).click();
 await page.getByRole('button',{name:'추가옵션 구성 내려받기',exact:true}).click();assert.ok((await page.locator('#optionsCatalogPaper').textContent()).includes('관리 시험 장치'));await page.locator('#optionsCatalogPreview').getByRole('button',{name:'닫기',exact:true}).click();
 await page.locator('[data-key="site"]').fill('관리 변경 전 신청서');await page.locator('#saveHistoryButton').click();await page.waitForFunction(()=>document.getElementById('saveHistoryStatus').textContent.startsWith('저장 완료'));
 const historical=files.get('history.json');assert.ok(JSON.parse(historical).entries[0].state.catalogSnapshot.parts.some(p=>p.id===optionPartId));assert.equal(JSON.parse(historical).entries[0].state.options.passport.qty,3);assert.deepEqual(JSON.parse(historical).entries[0].state.infoEmphasis,{applicant:true,nickname:true});assert.deepEqual(JSON.parse(historical).entries[0].state.excludedParts,{'general|1|NICE':['g8']});
 await openManager(page);assert.equal(await page.getByRole('tab',{name:/모델 구성/}).getAttribute('aria-selected'),'true');assert.equal(await page.evaluate(()=>manager.model),'G1');await page.getByRole('tab',{name:/추가 옵션/}).click();await page.locator('.manager-group-tabs').getByRole('button',{name:/교체·기타/}).click();await page.locator(`[data-option-row="${optionId}"]`).getByRole('button',{name:/제거/}).click();await page.getByRole('tab',{name:/필수항목/}).click();await page.locator(`[data-required-row="${requiredId}"]`).getByRole('button',{name:/제거/}).click();await page.locator('[data-required-row="g8"]').getByLabel('금액',{exact:true}).fill('200000');await saveManager(page);await page.locator('#closeSettingsButton').click();
 assert.equal(files.get('history.json'),historical);assert.ok(!JSON.parse(files.get('parts.json')).parts.some(p=>p.id===optionPartId||p.id===requiredId));
 await page.getByRole('button',{name:'이력보기',exact:true}).click();await page.waitForFunction(()=>!historyView.busy);await page.locator('.history-load').first().click();await page.waitForFunction(()=>!document.getElementById('historyDialog').open);
 assert.equal(await page.evaluate(()=>calc().base.find(p=>p.id==='g8').price),100000);assert.equal(await page.evaluate(()=>calc().base.find(p=>p.id==='g8').unneeded),true);assert.deepEqual(await page.evaluate(()=>state.excludedParts),{'general|1|NICE':['g8']});assert.equal(await page.evaluate(id=>calc().base.find(p=>p.id===id).qty,optionPartId),3);assert.equal(await page.evaluate(id=>calc().base.find(p=>p.id===id).qty,requiredId),2);assert.equal(await page.evaluate(()=>calc().lines.find(row=>row.id==='g20').qty),1);assert.equal(await page.evaluate(()=>calc().lines.find(row=>row.id==='o52').qty),3);assert.equal(await page.locator('[data-emphasis="applicant"]').isChecked(),true);assert.equal(await page.locator('[data-emphasis="nickname"]').isChecked(),true);assert.deepEqual(await page.evaluate(()=>state.infoEmphasis),{applicant:true,nickname:true});
 await page.getByRole('button',{name:'새 신청서 작성',exact:true}).click();assert.equal(await page.evaluate(()=>calc().base.find(p=>p.id==='g8').price),200000);assert.equal(await page.evaluate(ids=>calc().base.some(p=>ids.includes(p.id)),[optionPartId,requiredId]),false);assert.equal(await page.evaluate(()=>calc().lines.find(row=>row.id==='g20').qty),1);assert.equal(await page.evaluate(()=>calc().lines.some(row=>row.id==='o52')),false);assert.deepEqual(await page.evaluate(()=>state.infoEmphasis),{});assert.deepEqual(await page.evaluate(()=>state.excludedParts),{});
 await context.close();
 const mobile=await makePage(320);await openManager(mobile.page);
 for(const tab of [/필수항목/,/모델 구성/,/추가 옵션/]){await mobile.page.getByRole('tab',{name:tab}).click();assert.equal(await mobile.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);const footer=await mobile.page.locator('.manager-footer').boundingBox();assert.ok(footer.y+footer.height<=1050);await screenshot(mobile.page,'catalog-mobile-'+(tab.source.includes('모델')?'models':tab.source.includes('옵션')?'options':'required'))}
 await mobile.page.locator('#closeSettingsButton').click();
 await mobile.page.setViewportSize({width:703,height:1100});await mobile.page.emulateMedia({media:'print'});
 const heights=await mobile.page.evaluate(()=>{state=fresh();catalog=structuredClone(DEFAULT_CATALOG);syncCatalogBindings();document.getElementById('printArea').innerHTML=catalogMarkup();return[...document.querySelectorAll('.catalog-sheet')].map(el=>Math.ceil(el.getBoundingClientRect().height))});
 assert.equal(heights.length,5);assert.ok(heights.every(h=>h<=1032),'default model report overflows A4: '+JSON.stringify(heights));
 await mobile.context.close();assert.deepEqual(errors,[]);
 console.log(JSON.stringify({result:'PASS',checks:['required/model/option editing','failed save keeps draft','shared catalog replacement','request-only unneeded parts in cost/copy/print/history','additive Darwin option in copy/print/history','main/copy/print/reports use configured parts','three-sheet Excel download','past history keeps original configuration','fresh request uses latest master','mobile editor layout','default 5-page A4 report'],reportHeights:heights,realGithubWrites:0}));
}finally{await browser.close()}
