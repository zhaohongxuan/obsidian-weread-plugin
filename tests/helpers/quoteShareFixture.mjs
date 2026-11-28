import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const obsidian = `
export class App {}
export function setIcon(el,name){
 const svg=el.ownerDocument.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('data-icon',name);svg.setAttribute('class','svg-icon');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','16');svg.setAttribute('height','16');
 const path=el.ownerDocument.createElementNS(svg.namespaceURI,'path');
 path.setAttribute('d',name==='download'?'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5':'M9 9h12v12H9z M5 15H3V3h12v2');
 svg.setAttribute('stroke','currentColor');svg.setAttribute('fill','none');svg.append(path);el.replaceChildren(svg);
}
export class Notice { constructor(text) { window.shareFixture.notices.push(text); } }
export const requestUrl = options => window.shareFixture.request(options);
export class Modal {
 constructor(app) { this.app=app; this.modalEl=document.createElement('div');this.modalEl.className='modal';this.contentEl=this.modalEl.createDiv({cls:'modal-content'}); }
 open() { this.modalEl.ownerDocument.body.append(this.modalEl);this.onOpen(); }
 close() { this.onClose();this.modalEl.remove(); }
}`;
const settings = `
let value={user:'示例读者',quoteShareTemplate:'paper',quoteShareUsername:'',journalIncludeArticles:false};
const listeners=new Set();
let saved={...value},queue=Promise.resolve();
function update(key,next) { value={...value,[key]:next};window.shareFixture.saves.push({key,value:next});for(const fn of listeners)fn(value);const gate=window.shareFixture.settingsGate;window.shareFixture.settingsGate=undefined;const receipt=queue.then(async()=>{if(gate)await new Promise((resolve,reject)=>{gate.resolve=resolve;gate.reject=reject});saved={...saved,[key]:next}});queue=receipt.catch(()=>{});return receipt; }
export const settingsStore={subscribe(fn){listeners.add(fn);fn(value);return()=>listeners.delete(fn)},
 actions:{setQuoteShareTemplate(value){return update('quoteShareTemplate',value)},setQuoteShareUsername(value){return update('quoteShareUsername',value.trim())}}};
window.shareSettings={current:()=>value,saved:()=>saved,reload(){value={...saved};for(const fn of listeners)fn(value)},set(next){value={...value,...next};for(const fn of listeners)fn(value)},saveUsername:next=>settingsStore.actions.setQuoteShareUsername(next)};
`;

// Exported so another browser engine can replay the same production modal fixture.
export async function bundleQuoteShareFixture() {
 const result=await build({stdin:{contents:fixture,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'browser',format:'iife',write:false,
 plugins:[{name:'quote-share-fixtures',setup(builder){
  builder.onResolve({filter:/^obsidian$/},()=>({path:'obsidian',namespace:'share-mock'}));
  builder.onResolve({filter:/(?:^|\/)settings$/},()=>({path:'settings',namespace:'share-mock'}));
  builder.onLoad({filter:/.*/,namespace:'share-mock'},({path})=>({contents:path==='obsidian'?obsidian:settings}));
  builder.onLoad({filter:/\.css$/},async({path})=>({contents:'const style=document.createElement("style");style.textContent='+JSON.stringify(await readFile(path,'utf8'))+';document.head.append(style);',loader:'js'}));
 }}]});return result.outputFiles[0].text;
}

const fixture=String.raw`
import { WereadQuoteShareModal } from './src/components/wereadQuoteShare';
window.shareFixtureReady=(async()=>{
const check=(value,message)=>{if(!value)throw new Error(message);window.shareFixture.assertions++};
// Native canvas encoding can wait for Chrome idle work for over 6s under CPU pressure.
// Keep each wait below the CDP harness's 15s command budget and report the stalled phase.
const wait=async(predicate,phase='fixture condition')=>{const deadline=performance.now()+10000;while(performance.now()<deadline){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,25))}throw new Error('Timed out waiting for production modal: '+phase+' '+JSON.stringify({status:modal?.status?.textContent,generation:modal?.generation,closed:modal?.closed,hasCanvas:!!modal?.canvas,hasBlob:!!modal?.blob,blobGate:!!window.shareFixture.blobGate,condition:String(predicate)}))};
function createEl(tag,options={}){const el=document.createElement(tag);if(options.cls)el.className=options.cls;if(options.text)el.textContent=options.text;if(options.type)el.type=options.type;for(const [key,value]of Object.entries(options.attr||{}))el.setAttribute(key,value);this.append(el);return el}
HTMLElement.prototype.createEl=createEl;HTMLElement.prototype.createDiv=function(options){return this.createEl('div',options)};HTMLElement.prototype.createSpan=function(options){return this.createEl('span',options)};
HTMLElement.prototype.addClass=function(...names){this.classList.add(...names)};HTMLElement.prototype.empty=function(){this.replaceChildren()};HTMLElement.prototype.setText=function(value){this.textContent=value};
const style=document.createElement('style');style.textContent='*{box-sizing:border-box}body{margin:0;padding:12px;background:#e8e6df;color:#292b26;font:14px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;--background-primary:#fffdf8;--background-secondary:#efede7;--background-modifier-border:#d6d3c8;--interactive-accent:#63825d;--text-muted:#73766e;--text-faint:#85867c}.modal{margin:0 auto;padding:24px;background:var(--background-primary);border-radius:12px;overflow:auto;max-width:100%}.modal-content{min-width:0}button,input{font:inherit}button{padding:8px;border:1px solid #d6d3c8;border-radius:6px;background:#fffdf8}input{padding:8px;border:1px solid #d6d3c8;border-radius:5px}';document.head.append(style);
const originalURL=URL.createObjectURL.bind(URL),revokeURL=URL.revokeObjectURL.bind(URL);
const originalText=CanvasRenderingContext2D.prototype.fillText,originalDraw=CanvasRenderingContext2D.prototype.drawImage;
const originalToBlob=HTMLCanvasElement.prototype.toBlob;
const state=window.shareFixture={assertions:0,saves:[],notices:[],requests:[],downloads:[],created:[],revoked:[],texts:[],textCalls:[],draws:[],shares:[],canShare:false,coverMode:'ok',blobGate:undefined};
URL.createObjectURL=blob=>{const url=originalURL(blob);state.created.push(url);return url};URL.revokeObjectURL=url=>{state.revoked.push(url);revokeURL(url)};
CanvasRenderingContext2D.prototype.fillText=function(text){state.texts.push(text);state.textCalls.push({text,font:this.font,width:text==='AAAA'?this.measureText(text).width:undefined});return originalText.apply(this,arguments)};
CanvasRenderingContext2D.prototype.drawImage=function(image,x,y,w,h){state.draws.push({x,y,w,h,isCover:image instanceof HTMLImageElement});return originalDraw.apply(this,arguments)};
HTMLCanvasElement.prototype.toBlob=function(callback,...args){if(state.blobGate){const gate=state.blobGate;state.blobGate=undefined;originalToBlob.call(this,blob=>{gate.release=()=>callback(blob)},...args)}else originalToBlob.call(this,callback,...args)};
HTMLAnchorElement.prototype.click=function(){if(this.download)state.downloads.push({name:this.download,url:this.href});else throw new Error('Unexpected navigation')};
Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>state.canShare});
Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{state.shares.push({file:data.files[0],title:data.title,active:navigator.userActivation?.isActive});if(state.cancelShare)throw new DOMException('Cancelled','AbortError')}});
const cover=document.createElement('canvas');cover.width=180;cover.height=260;const ctx=cover.getContext('2d');ctx.fillStyle='#a32e72';ctx.fillRect(0,0,180,260);ctx.fillStyle='#fff';ctx.font='22px serif';ctx.fillText('真实书封',10,70);
const coverBytes=await fetch(cover.toDataURL()).then(response=>response.arrayBuffer());
state.request=async options=>{state.requests.push(options);if(state.coverMode==='pending')await new Promise(resolve=>state.releaseCover=resolve);if(state.coverMode==='fail')throw new Error('Synthetic offline');return{status:200,headers:{'content-type':'image/png'},arrayBuffer:coverBytes}};
const note={id:'synthetic:bookmark',bookId:'synthetic',kind:'highlight',text:'把日子过成一首慢慢读的诗。\n\n在平凡的生活里，仍然记得看见光。',bookTitle:'阅读与生活',author:'示例作者',chapterTitle:'第三章 日常的微光',createTime:1700000000000,cover:'https://synthetic.invalid/cover.png'};
const app={};
let modal;
let restoreClipboard;
function mockClipboard(){
 const clipboardDescriptor=Object.getOwnPropertyDescriptor(navigator,'clipboard');
 const itemDescriptor=Object.getOwnPropertyDescriptor(window,'ClipboardItem');
 const calls=[];
 class PNGItem {constructor(data){this.data=data;this.types=Object.keys(data)}async getType(type){return this.data[type]}}
 Object.defineProperty(window,'ClipboardItem',{configurable:true,value:PNGItem});
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{write(items){
  calls.push({items,blob:items[0].data['image/png'],active:navigator.userActivation?.isActive});
  if(state.copyMode==='throw')throw new DOMException('Denied','NotAllowedError');
  if(state.copyMode==='reject')return Promise.reject(new DOMException('Denied','NotAllowedError'));
  if(state.copyMode==='pending')return new Promise((resolve,reject)=>{state.resolveCopy=resolve;state.rejectCopy=reject});
  return Promise.resolve();
 }}});
 restoreClipboard=()=>{if(clipboardDescriptor)Object.defineProperty(navigator,'clipboard',clipboardDescriptor);else delete navigator.clipboard;if(itemDescriptor)Object.defineProperty(window,'ClipboardItem',itemDescriptor);else delete window.ClipboardItem;state.copyMode=undefined;state.resolveCopy=undefined;state.rejectCopy=undefined;restoreClipboard=undefined};
 return calls;
}
async function verifyCopy(call){
 check(call.items.length===1&&call.items[0].types.join(',')==='image/png','clipboard receives one PNG ClipboardItem');
 check(call.blob instanceof Blob&&call.blob.type==='image/png'&&call.blob===modal.blob,'clipboard uses exact prepared Blob');
 const bytes=new Uint8Array(await call.blob.arrayBuffer()),preview=new Uint8Array(await fetch(image().src).then(r=>r.arrayBuffer()));
 check(bytes.length===preview.length&&bytes.every((value,index)=>value===preview[index]),'copied PNG bytes exactly match current preview');
 check(Array.from(bytes.slice(0,8)).join(',')==='137,80,78,71,13,10,26,10','clipboard binary has PNG signature');
 const bitmap=await createImageBitmap(call.blob);check(bitmap.width===image().naturalWidth&&bitmap.height===image().naturalHeight&&bitmap.width===1080&&bitmap.height>=1440,'copied PNG dimensions match preview');bitmap.close();
 return{width:image().naturalWidth,height:image().naturalHeight,size:bytes.length,active:call.active};
}
const root=()=>modal.contentEl,button=text=>[...root().querySelectorAll('button')].find(el=>el.textContent===text),image=()=>root().querySelector('.weread-quote-share-preview img');
async function ready(previous){await wait(()=>image()&&image().src!==previous&&root().querySelector('.weread-quote-share-status').textContent.includes('PNG'),'PNG preview');await image().decode();return image()}
async function open(options={},base=note){if(modal)modal.close();state.texts=[];state.draws=[];modal=new WereadQuoteShareModal(app,{...base,...options});modal.open();await ready();return modal}
async function template(id){const previous=image().src;root().querySelector('[data-template='+id+']').click();await ready(previous)}
async function username(value){const previous=image().src;const input=root().querySelector('input[type=text]');input.value=value;input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));await ready(previous)}
const fontControl=()=>root().querySelector('.weread-quote-share-controls select');
function selectFont(value){
 const select=fontControl();
 select.value=value;
 check(select.value===value,'font menu offers '+value);
 select.dispatchEvent(new Event('change',{bubbles:true}));
}
function uploadFont(input,file){
 const transfer=new DataTransfer();
 transfer.items.add(file);
 input.files=transfer.files;
 input.dispatchEvent(new Event('change',{bubbles:true}));
}
function renderedFont(faces){
 const draw=state.textCalls.find(call=>call.text==='AAAA');
 check(draw,'excerpt reaches the preview canvas');
 const face=[...faces].find(face=>draw.font.includes(face.family.replace(/^["']|["']$/g,'')));
 check(face?.status==='loaded','excerpt uses a loaded face registered in the modal document');
 return draw;
}
const recentFonts=()=>fontControl().querySelector('optgroup[label="最近使用"]');
const recentNames=()=>Array.from(recentFonts()?.children??[],option=>option.text);
function checkFontExport(){
 const count=state.downloads.length;
 button('保存图片').click();
 check(state.downloads.length===count+1&&state.downloads.at(-1).url===modal.canvas.toDataURL('image/png'),'download exports the current font preview');
}
window.shareSmoke={
 async exportControls(){
  await open();
  for(const [label,name] of [['保存图片','download'],['复制图片','copy']]){
   const action=button(label);
   check(action?.innerText===label,label+' retains its visible label');
   const svg=action.querySelector('span[aria-hidden="true"] > svg');
   check(svg?.dataset.icon===name,label+' uses the decorative '+name+' icon');
   check(!svg.parentElement.textContent,label+' keeps its label outside the decorative span');
  }
  check(!button('保存到笔记库'),'vault export button is absent');
  modal.close();
 },
 async fontScale(){
  const calls=mockClipboard();
  try{
   await open({text:'AAAA'});
   const size=()=>Number(state.textCalls.findLast(call=>call.text==='AAAA').font.match(/([\d.]+)px/)[1]);
   const slider=root().querySelector('input[type=range]');
   check(slider&&slider.min==='75'&&slider.max==='150'&&slider.step==='5'&&slider.value==='100','font size slider opens at 100% with 5% increments');
   const paperSize=size();await template('cover');const coverSize=size();await template('paper');
   const previous=image().src;slider.value='125';slider.dispatchEvent(new Event('input',{bubbles:true}));
   await ready(previous);
   check(root().innerText.includes('125%')&&size()===paperSize*1.25,'adjusted percentage is visible and scales the rendered excerpt');
   await template('cover');
   check(slider.value==='125'&&size()===coverSize*1.25,'switching templates retains the selected scale');
   checkFontExport();
   button('复制图片').click();
   await wait(()=>state.notices.at(-1)==='图片已复制','scaled image copied');
   await verifyCopy(calls.at(-1));
  }finally{modal?.close();restoreClipboard()}
 },
 async selectRecentFile(base64){
  window.shareSettings.set({quoteShareTemplate:'linen'});
  await open({text:'AAAA'});
  const input=root().querySelector('input[type=file]');
  const bytes=Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0));
  for(let i=0;i<2;i++){
   const previous=image().src;
   state.textCalls=[];
   uploadFont(input,new File([bytes],'最近字形.ttf',{lastModified:1700000000000}));
   await ready(previous);
   renderedFont(document.fonts);
  }
  checkFontExport();
  uploadFont(input,new File(['bad font'],'损坏字形.ttf'));
  await wait(()=>root().querySelector('[role=status]')?.textContent.includes('无法加载所选字体'),'invalid font error');
  modal.close();
 },
 async recallFonts(systemWidth){
  let enumerations=0,pickers=0;
  document.addEventListener('click',event=>{
   if(event.target.matches('input[type=file]')){event.preventDefault();pickers++}
  },true);
  Object.defineProperty(window,'queryLocalFonts',{configurable:true,value:async()=>{enumerations++;throw new Error('unexpected enumeration')}});
  window.shareSettings.set({quoteShareTemplate:'linen'});
  const names=['最近字形.ttf','Fixture System Regular'];
  const initialSelections=[];
  for(const name of [...names].reverse()){
   state.textCalls=[];
   await open({text:'AAAA'});
   await wait(()=>recentFonts(),'persisted recent font menu');
   const initial=fontControl().selectedOptions[0].text;
   initialSelections.push(initial);
   if(fontControl().value!=='song'){
    check(initial===names[0],'restored selection matches the most recent successful font');
    renderedFont(document.fonts);
    checkFontExport();
   }
   check(fontControl().firstElementChild===recentFonts(),'recent font group appears at the top');
   check(JSON.stringify(recentNames())===JSON.stringify(names),'recent font order, uniqueness and successful selections: '+recentNames());
   const previous=image().src;
   state.textCalls=[];
   selectFont([...recentFonts().children].find(option=>option.text===name).value);
   await ready(previous);
   const draw=renderedFont(document.fonts);
   if(name.endsWith('.ttf')){
    const size=Number(draw.font.match(/(\d+(?:\.\d+)?)px/)[1]);
    check(Math.abs(draw.width-size)<0.1,'restored upload draws its original narrow glyphs');
   }else check(draw.width===systemWidth,'restored system face draws its original glyph widths');
   checkFontExport();
   names.splice(names.indexOf(name),1);
   names.unshift(name);
  }
  check(enumerations===0&&pickers===0,'recall uses neither enumeration nor the file picker');
  modal.close();
  return initialSelections;
 },
 async fontFiles(files){
  window.shareSettings.set({quoteShareTemplate:'linen'});
  const popout=document.createElement('iframe');
  document.body.append(popout);
  popout.contentWindow.CanvasRenderingContext2D.prototype.fillText=CanvasRenderingContext2D.prototype.fillText;
  modal=new WereadQuoteShareModal(app,{...note,text:'AAAA'});
  popout.contentDocument.adoptNode(modal.modalEl);
  modal.open();
  await ready();
  const faces=modal.modalEl.ownerDocument.fonts;
  const before=[...faces];
  const input=root().querySelector('.weread-quote-share-controls input[type=file]');
  check(input,'font file picker exists');
  for(const [ext,base64] of Object.entries(files)){
   check(input.accept.split(',').map(type=>type.trim().toLowerCase()).includes('.'+ext),'picker accepts .'+ext);
   const filename='字形样本.'+ext;
   const data=Uint8Array.from(atob(base64),ch=>ch.charCodeAt(0));
   const previous=image().src;
   state.textCalls=[];
   uploadFont(input,new File([data],filename));
   await ready(previous);
   check(fontControl().selectedOptions[0]?.text===filename,'menu displays the current font filename');
   const draw=renderedFont([...faces].filter(face=>!before.includes(face)));
   const size=Number(draw.font.match(/(\d+(?:\.\d+)?)px/)[1]);
   check(Math.abs(draw.width-size)<0.1,'four A glyphs use the one-em fixture advance in '+ext+' preview');
  }
  const loaded=[...faces];
  uploadFont(input,new File(['invalid font data'],'invalid.ttf'));
  await wait(()=>root().querySelector('[role=status]')?.textContent.includes('无法加载所选字体'),'font decode failure');
  check(button('保存图片').disabled&&button('复制图片').disabled,'failed decode disables PNG exports');
  check([...faces].every(face=>loaded.includes(face)),'invalid font is never registered');
  const previous=image()?.src;
  selectFont('song');
  await ready(previous);
  check(!button('保存图片').disabled,'selecting a preset restores export');
  const presetPreview=image().src;
  const data=Uint8Array.from(atob(files.ttf),ch=>ch.charCodeAt(0));
  uploadFont(input,new File([data],'close-test.ttf'));
  await ready(presetPreview);
  check(faces.size>before.length,'imported font is registered before close');
  modal.close();
  check(faces.size===before.length&&before.every(face=>faces.has(face)),'close releases imported fonts and preserves existing faces');
  popout.remove();
 },
 async systemFonts(){
  let calls=0,denied=true;
  // Chrome on macOS, Linux and Windows ships with different installed fonts.
  let postscriptName;
  for(const candidate of ['Arial','LiberationSans','DejaVuSans']){
   try{await new FontFace('System font probe','local("'+candidate+'")').load();postscriptName=candidate;break}catch{}
  }
  check(postscriptName,'a real system font is available for the local() source');
  const fullName='Fixture System Regular';
  Object.defineProperty(window,'queryLocalFonts',{configurable:true,value:async()=>{
   calls++;
   if(denied)throw new DOMException('Denied','NotAllowedError');
   const face = (family, style) => ({family, style, fullName:family+' '+style, postscriptName:(family+'-'+style).replaceAll(' ','')});
   return [face('Fixture System','Book'), face('Fixture System','Italic'),
    face('Cascadia Code PL','Regular'), face('SFMono','Regular'), face('Menlo','Regular'),
    face('Bodoni 72','Book Italic'), face('Canela Text','Medium'), face('Canela Text','Bold'),
    face('Brush Script MT Italic','Regular'), face('正文等宽','常规'),
    face('Bodoni 72','Book'), face('京華老宋体','常规'),
    {family:'Fixture System',style:'Regular',fullName,postscriptName}];
  }});
  window.shareSettings.set({quoteShareTemplate:'linen'});
  await open({text:'AAAA'});
  const select=fontControl(),original=select.value,notices=state.notices.length;
  const faces=modal.modalEl.ownerDocument.fonts,before=[...faces];
  check(original==='song','a fresh profile starts with the Song preset');
  check(calls===0,'opening the modal does not enumerate system fonts');
  selectFont('list-system');
  await wait(()=>state.notices.length>notices,'system font permission notice');
  check(calls===1&&select.value===original&&!button('保存图片').disabled,'permission denial preserves the current font and export');
  denied=false;
  selectFont('list-system');
  const systemOption=()=>[...select.options].find(option=>option.text===fullName);
  await wait(()=>systemOption(),'system font full name');
  const listed=[...select.querySelectorAll('optgroup option')].map(option=>option.text);
  check(listed.length===3&&['Bodoni 72 Book','京華老宋体 常规',fullName].every(name=>listed.includes(name)),'list retains one upright reading face per family and excludes mono and alternate styles');
  check(calls===2,'subsequent request retries font enumeration');
  selectFont([...select.options].find(option=>option.text==='京華老宋体 常规').value);
  await wait(()=>root().querySelector('[role=status]')?.textContent.includes('无法加载所选字体'),'unavailable system face');
  state.textCalls=[];
  const previous=image()?.src;
  selectFont(systemOption().value);
  await ready(previous);
  check(select.selectedOptions[0]?.text===fullName,'chosen system font is selected');
  const {width}=renderedFont([...faces].filter(face=>!before.includes(face)));
  modal.close();
  check(faces.size===before.length&&before.every(face=>faces.has(face)),'close releases registered system fonts');
  return width;
 },
 async paperCustomization(){
  window.shareSettings.set({quoteShareTemplate:'linen'});
  await open({text:'生活要有规律。花两年来想通一件事其实不算浪费人生。要把之前的那些习惯改掉，先全心全力地记取教训，然后再耐心地去学习。'});
  const inputs=[...root().querySelectorAll('[data-visibility]')];
  check(inputs.length===7&&inputs.every(input=>!input.checked),'plain paper starts with text only');
  check(state.requests.length===0,'plain paper needs no cover request');
  check(state.texts.join('')===modal.note.text,'plain paper draws the complete excerpt alone');
  const grain=modal.canvas.getContext('2d').getImageData(70,70,64,64).data;
  const tones=new Set();for(let i=0;i<grain.length;i+=4)tones.add(grain[i]);
  check(tones.size>=8,'paper background has visible tonal variation');
  check(Math.abs(modal.canvas.width-modal.canvas.height)<=120,'short excerpt fits a near-square page');
  const plainURL=modal.canvas.toDataURL();
  const select=root().querySelector('select');
  for(const font of ['hei','kai','song']){
   const previous=image().src;state.textCalls=[];select.value=font;select.dispatchEvent(new Event('change'));await ready(previous);
   check(state.textCalls.map(call=>call.text).join('')===modal.note.text,'font change retains all text');
   check(state.textCalls.every(call=>call.font.includes({song:'Song',hei:'sans-serif',kai:'Kai'}[font])),'canvas uses selected font '+font);
  }
  for(const [key,expected] of Object.entries({header:'分享此刻',bookTitle:'《阅读与生活》',author:'示例作者',chapter:'第三章 日常的微光',date:'2023.11.15',signature:'示例读者',cover:null})){
   const input=inputs.find(input=>input.dataset.visibility===key);
   for(const checked of [true,false]){
    const previous=image().src;
    state.texts=[];
    state.draws=[];
    input.click();
    await ready(previous);
    check(input.checked===checked,'checkbox reflects chosen state');
    if(expected)check(state.texts.includes(expected)===checked,key+' controls corresponding canvas text');
    else {
     check(state.requests.length===1,'visible cover loads once');
     check(state.draws.some(draw=>draw.isCover)===checked,'export includes the cover only when checked');
    }
   }
  }
  await template('night');check(inputs.every(input=>!input.checked),'template switch preserves explicit overrides');
  window.shareSettings.set({quoteShareTemplate:'night'});await open();check([...root().querySelectorAll('[data-visibility]')].every(input=>input.checked)&&root().querySelector('select').value==='song','new share restores template defaults');
  modal.close();state.coverMode='pending';modal=new WereadQuoteShareModal(app,note);modal.open();
  await wait(()=>state.releaseCover);
  root().querySelector('[data-visibility=cover]').click();await ready();
  check(!button('保存图片').disabled,'hiding a pending cover immediately allows export');
  const current=image().src;state.releaseCover();await modal.cover;
  check(image().src===current,'late cover response preserves the latest preview');
  return plainURL;
 },
  async slowEncoding(){
   const toBlob=HTMLCanvasElement.prototype.toBlob;let held=false;
   HTMLCanvasElement.prototype.toBlob=function(callback,...args){return toBlob.call(this,blob=>{held=true;setTimeout(()=>callback(blob),3500)},...args)};
   try{
    const opening=open();await wait(()=>held);
    check(!modal.blob&&button('复制图片').disabled&&button('保存图片').disabled,'pending native PNG callback keeps exports disabled');
    await opening;
    check(image().naturalWidth===1080&&image().naturalHeight>=1440&&modal.blob.type==='image/png','slow native encoding produces the real PNG preview');
    const before=state.downloads.length;button('保存图片').click();
    check(state.downloads.length===before+1&&state.downloads.at(-1).url===modal.canvas.toDataURL('image/png'),'slow preview exports the current rendered PNG');
    check(!button('复制图片').disabled,'copy enables only after delayed PNG preparation');
    return state.assertions;
   }finally{HTMLCanvasElement.prototype.toBlob=toBlob;modal?.close()}
  },
 async signaturePersistence(){
  const savedSettings={...window.shareSettings.current()};
  const type=value=>{const input=root().querySelector('input[type=text]');input.value=value;input.dispatchEvent(new Event('input'))};
  try{
   window.shareSettings.set({quoteShareUsername:''});await open();
   const before=state.saves.length;modal.close();check(state.saves.length===before,'untouched canonical fallback never becomes an override');
   await open();type('关闭前署名');modal.close();await wait(()=>window.shareSettings.saved().quoteShareUsername==='关闭前署名');
   window.shareSettings.reload();await open();check(root().querySelector('input[type=text]').value==='关闭前署名'&&state.texts.includes('关闭前署名'),'input-only close persists through settings reload and reopen');
   type('自动保存署名');await wait(()=>window.shareSettings.saved().quoteShareUsername==='自动保存署名');await wait(()=>state.texts.includes('自动保存署名'));
   check(state.texts.includes('自动保存署名'),'input-only debounce updates preview and disk');
   type('   ');modal.close();await wait(()=>window.shareSettings.saved().quoteShareUsername==='');window.shareSettings.reload();await open();check(state.texts.includes('示例读者'),'clear-only close persists empty override and canonical fallback');
   await window.shareSettings.saveUsername('设置页署名');await open();check(root().querySelector('input[type=text]').value==='设置页署名'&&state.texts.includes('设置页署名'),'global settings override is used by modal');
   const gate={};state.settingsGate=gate;type('较早署名');await wait(()=>gate.resolve);type('最新署名');modal.close();gate.resolve();await wait(()=>window.shareSettings.saved().quoteShareUsername==='最新署名');window.shareSettings.reload();await open();check(root().querySelector('input[type=text]').value==='最新署名','pending serialized writes preserve last typed value');
   const failure={};state.settingsGate=failure;type('重试署名');await wait(()=>failure.reject);const notices=state.notices.length;failure.reject(new Error('Synthetic disk failure'));await wait(()=>state.notices.length>notices);check(state.notices.at(-1).includes('分享署名保存失败'),'disk failure is visible');modal.close();await wait(()=>window.shareSettings.saved().quoteShareUsername==='重试署名');check(window.shareSettings.current().user===savedSettings.user,'retry never changes canonical username');
   await open();const olderFailure={};state.settingsGate=olderFailure;type('过期失败');await wait(()=>olderFailure.reject);type('失败后的新署名');modal.close();const afterCloseNotices=state.notices.length;olderFailure.reject(new Error('Older synthetic failure'));await wait(()=>window.shareSettings.saved().quoteShareUsername==='失败后的新署名');check(state.notices.length>afterCloseNotices&&state.notices.at(-1).includes('分享署名保存失败'),'closed persistence failure remains visible');
   await open();const externalFailure={};state.settingsGate=externalFailure;type('外部变更前');await wait(()=>externalFailure.reject);const externalSave=window.shareSettings.saveUsername('全局最新署名');externalFailure.reject(new Error('Obsolete failure'));await externalSave;await new Promise(resolve=>setTimeout(resolve,0));const saveCount=state.saves.length;modal.close();check(state.saves.length===saveCount&&window.shareSettings.saved().quoteShareUsername==='全局最新署名','obsolete failure and close never overwrite later global setting');
   return state.assertions;
  }finally{modal.close();window.shareSettings.set(savedSettings)}
 },
 async copy(){
  const calls=mockClipboard(),snapshots=[],savedSettings={...window.shareSettings.current()};
  const toBlob=HTMLCanvasElement.prototype.toBlob;
  let encodings=0;
  HTMLCanvasElement.prototype.toBlob=function(){encodings++;return toBlob.apply(this,arguments)};
  try{
   await open();
   for(const id of ['paper','cover','night']){
    await template(id);await username('复制署名-'+id);
    const count=calls.length,notices=state.notices.length,encoded=encodings;
    button('复制图片').click();
    check(calls.length===count+1,'clipboard write starts synchronously in click handler');
    await wait(()=>state.notices.length===notices+1);
    check(state.notices.at(-1)==='图片已复制','copy success notice follows fulfilled write');
    check(encodings===encoded,'copy never re-encodes the PNG');
    snapshots.push({id,...await verifyCopy(calls.at(-1))});
   }
   const clipboard=navigator.clipboard,Item=window.ClipboardItem;
   for(const missing of ['clipboard','write','ClipboardItem']){
    if(missing==='clipboard')Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});
    else if(missing==='write')Object.defineProperty(navigator,'clipboard',{configurable:true,value:{}});
    else Object.defineProperty(window,'ClipboardItem',{configurable:true,value:undefined});
    const count=calls.length;button('复制图片').click();
    check(calls.length===count&&state.notices.at(-1).includes('不支持复制图片')&&state.notices.at(-1).includes('保存图片'),'unsupported '+missing+' explains save fallback');
    check(!button('保存图片').disabled,'save remains available without clipboard support');
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:clipboard});Object.defineProperty(window,'ClipboardItem',{configurable:true,value:Item});
   }
   for(const mode of ['reject','throw']){
    state.copyMode=mode;const notices=state.notices.length;button('复制图片').click();await wait(()=>state.notices.length>notices);
    check(state.notices.at(-1).includes('图片复制失败')&&state.notices.at(-1).includes('保存图片'),'clipboard denial explains recovery');
    check(!state.notices.slice(notices).includes('图片已复制')&&!button('保存图片').disabled,'denied write never reports success or blocks saving');
   }
   state.copyMode='pending';let count=calls.length,notices=state.notices.length;button('复制图片').click();button('复制图片').click();void modal.copyImage();
   check(calls.length===count+1&&[...root().querySelectorAll('.weread-quote-share-export button')].every(el=>el.disabled),'rapid pending copy is deduplicated and exports stay busy');
   check(state.notices.length===notices,'pending copy does not claim success');state.resolveCopy();await wait(()=>!button('复制图片').disabled);
   check(state.notices.at(-1)==='图片已复制','resolved pending write reports success');
   notices=state.notices.length;button('复制图片').click();await template('paper');
   check(button('复制图片').disabled&&button('保存图片').disabled,'new preview cannot enable exports during pending copy');
   state.resolveCopy();await wait(()=>!button('复制图片').disabled);check(state.notices.length===notices,'old template copy has no misleading completion notice');
   button('复制图片').click();state.blobGate={};const gate=state.blobGate,previous=image().src;
   root().querySelector('[data-template=cover]').click();await wait(()=>gate.release);
   notices=state.notices.length;state.resolveCopy();await new Promise(resolve=>setTimeout(resolve,0));
   check(button('复制图片').disabled&&button('保存图片').disabled&&!modal.blob,'copy settlement cannot enable stale exports during encoding');
   count=calls.length;button('复制图片').click();void modal.copyImage();check(calls.length===count,'no copy while PNG is unprepared');
   gate.release();await ready(previous);check(!button('复制图片').disabled&&state.notices.length===notices,'prepared replacement restores exports without stale notice');
   state.copyMode=undefined;
   const input=root().querySelector('input[type=text]');input.value='输入中';input.dispatchEvent(new Event('input'));count=calls.length;
   check(button('复制图片').disabled&&!modal.blob,'username edit invalidates prepared image immediately');button('复制图片').click();void modal.copyImage();check(calls.length===count,'debounced username change cannot copy old template');await ready(image().src);
   modal.close();state.coverMode='pending';state.releaseCover=undefined;modal=new WereadQuoteShareModal(app,note);modal.open();await wait(()=>state.releaseCover);
   count=calls.length;check(button('复制图片').disabled&&!image(),'initial cover preparation disables copy');button('复制图片').click();void modal.copyImage();check(calls.length===count,'unprepared initial modal performs no clipboard write');state.coverMode='ok';state.releaseCover();await ready();
   state.copyMode='pending';button('复制图片').click();const detachedButton=button('复制图片');notices=state.notices.length;modal.close();count=calls.length;void modal.copyImage();state.resolveCopy();await new Promise(resolve=>setTimeout(resolve,0));
   check(calls.length===count&&detachedButton.disabled&&state.notices.length===notices,'normal close prevents late notice, copy, and detached re-enabling');
   await open();state.copyMode='pending';button('复制图片').click();notices=state.notices.length;modal.close();state.rejectCopy(new DOMException('Denied','NotAllowedError'));await new Promise(resolve=>setTimeout(resolve,0));check(state.notices.length===notices,'closed copy rejection is handled silently');
   await open();return snapshots;
  }finally{HTMLCanvasElement.prototype.toBlob=toBlob;state.coverMode='ok';state.blobGate=undefined;window.shareSettings.set(savedSettings);restoreClipboard?.()}
 },
 async prepareTrustedCopy(){await open();state.trustedCopies=mockClipboard();state.trustedNoticeCount=state.notices.length;button('复制图片').scrollIntoView({block:'nearest'});const rect=button('复制图片').getBoundingClientRect();return{x:rect.x+rect.width/2,y:rect.y+rect.height/2}},
 async finishTrustedCopy(){try{await wait(()=>state.notices.length>state.trustedNoticeCount);check(state.trustedCopies.length===1,'trusted click writes one PNG');const result=await verifyCopy(state.trustedCopies[0]);check(state.notices.at(-1)==='图片已复制','trusted copy succeeds');return result}finally{restoreClipboard?.()}},
 async basics(){await open();check(root().querySelector('h2').textContent==='分享阅读卡片','generic modal heading');check(modal.note.id===note.id&&modal.note.bookId===note.bookId&&modal.note.kind===note.kind,'full journal snapshot retains runtime fields');check(state.texts.includes('示例读者'),'canonical WeRead username rendered');check(root().querySelector('[data-template=paper]').getAttribute('aria-pressed')==='true','paper is default');check(state.requests.length===1&&state.requests[0].url===note.cover,'cover fetched through native requestUrl');check(state.draws.length===1,'real cover rendered');check(button('系统分享').hidden,'unsupported native share hidden');
 const snapshots=[];for(const id of ['paper','cover','night']){if(id!=='paper')await template(id);const img=image();const blob=await fetch(img.src).then(r=>r.blob());const bitmap=await createImageBitmap(blob);const pixels=document.createElement('canvas');pixels.width=bitmap.width;pixels.height=bitmap.height;pixels.getContext('2d').drawImage(bitmap,0,0);const d=state.draws.at(-2)||state.draws[0];const pixel=Array.from(pixels.getContext('2d').getImageData(Math.floor(d.x+d.w/2),Math.floor(d.y+d.h/2),1,1).data);snapshots.push({id,width:img.naturalWidth,height:img.naturalHeight,mime:blob.type,size:blob.size,pixel});check(img.alt.includes({paper:'纸间',cover:'书封',night:'夜读'}[id]),'preview label matches template');check(state.saves.length===0,'preview selection does not persist global default')}
 button('设为默认模板').click();check(state.saves.length===1&&state.saves[0].key==='quoteShareTemplate'&&window.shareSettings.current().quoteShareTemplate==='night','only explicit default action persists selected template');
 await username('  分享笔名  ');check(state.texts.includes('分享笔名'),'edited nickname renders');check(window.shareSettings.current().quoteShareUsername==='分享笔名'&&window.shareSettings.current().user==='示例读者','nickname override saves without changing canonical username');
 await username('');check(state.texts.at(-1)==='示例读者'||state.texts.slice(-20).includes('示例读者'),'clearing override renders canonical username');check(window.shareSettings.current().quoteShareUsername==='','cleared override persists');
 window.shareSettings.set({quoteShareUsername:'已存署名'});await open();check(state.texts.includes('已存署名'),'saved override used on next open');window.shareSettings.set({quoteShareUsername:'',quoteShareTemplate:'paper'});await open();
 return snapshots},
 async exports(){button('保存图片').click();check(state.downloads.length===1&&state.downloads[0].url.startsWith('data:image/png;base64,')&&state.downloads[0].name.startsWith('分享此刻-阅读与生活-')&&state.downloads[0].name.endsWith('-paper.png'),'local download contains prepared PNG and current template filename');
 state.canShare=true;await template('cover');check(!button('系统分享').hidden,'native share shown when file sharing supported');const notices=state.notices.length;state.cancelShare=true;button('系统分享').click();await wait(()=>state.shares.length===1);await new Promise(resolve=>setTimeout(resolve,0));const file=state.shares[0].file;check(file instanceof File&&file.type==='image/png'&&file.size>1000&&file.name.startsWith('分享此刻-阅读与生活-')&&file.name.endsWith('-cover.png'),'native share receives prepared PNG File');check(state.notices.length===notices,'user cancellation does not show error');state.cancelShare=false;
 state.coverMode='fail';await open();check(root().querySelector('.weread-quote-share-status').textContent.includes('文字书封')&&state.draws.length===0,'failed native cover request falls back to text cover');state.coverMode='ok';return state.assertions},
 async minimal(){
  const content={text:'来自社区的完整想法。👩🏽‍💻\n书评同样可以分享。',bookTitle:'社区书评',context:{source:'community'}};
  const requests=state.requests.length;await open({},content);
  check(root().querySelector('h2').textContent==='分享阅读卡片','minimal content uses generic modal title');
  check(!('id' in modal.note)&&!('bookId' in modal.note)&&!('kind' in modal.note)&&!('createTime' in modal.note)&&!('author' in modal.note),'minimal snapshot fabricates no identifiers, author or date');
  check(modal.note.context===content.context,'runtime extras survive spread snapshot');
  check(state.requests.length===requests,'minimal share does not fetch a fabricated cover');
  const snapshots=[];
  for(const id of ['paper','cover','night']) {
   state.texts=[];state.textCalls=[];await template(id);
   const values=state.texts;
   check(values.includes('分享此刻')&&values.includes('OBSIDIAN WEREAD'),'each modal template renders requested branding');
   check(!values.some(value=>/旧句重逢|READ & REMEMBER/.test(value)),'old branding absent from minimal share');
   check(values.includes('《社区书评》')&&values.includes('示例读者'),'minimal share preserves source and username');
   check(!values.some(value=>/^\d{4}\.\d{2}\.\d{2}$/.test(value)),'minimal share omits unknown date');
   const before=state.downloads.length;button('保存图片').click();const download=state.downloads.at(-1);
   check(state.downloads.length===before+1&&download.name.startsWith('分享此刻-社区书评-')&&download.name.endsWith('-'+id+'.png')&&download.url.startsWith('data:image/png;base64,'),'minimal share exports prepared PNG with generic filename');
   snapshots.push({id,texts:[...values],body:state.textCalls.filter(call=>call.font.startsWith(id==='cover'?'44px':'50px')).map(call=>call.text).join(''),filename:download.name});
  }
  return {content:content.text,snapshots};
 },
 async closePending(){modal.close();state.coverMode='pending';modal=new WereadQuoteShareModal(app,note);modal.open();const detached=root();await wait(()=>state.releaseCover);modal.close();state.releaseCover();await new Promise(resolve=>setTimeout(resolve,60));check(!detached.querySelector('img'),'close during cover request prevents late preview');state.coverMode='ok';
 state.blobGate={};const gate=state.blobGate;modal=new WereadQuoteShareModal(app,note);modal.open();await wait(()=>gate.release);const content=root();modal.close();gate.release();await new Promise(resolve=>setTimeout(resolve,30));check(!content.querySelector('img'),'close during PNG encoding discards later result');check(state.created.every(url=>state.revoked.includes(url)),'cover and preview object URLs revoked on replacement and close');return state.assertions},
 async geometry(){await open();await template('paper');const shell=modal.modalEl.getBoundingClientRect();check(document.documentElement.scrollWidth<=innerWidth,'modal does not overflow viewport');check(root().scrollWidth<=root().clientWidth,'modal content has no horizontal overflow');check(image().getBoundingClientRect().width>100,'production PNG preview remains visible');const controls=root().querySelector('.weread-quote-share-controls').getBoundingClientRect();for(const el of root().querySelectorAll('.weread-quote-share-export button:not([hidden])')){const rect=el.getBoundingClientRect();check(rect.width>40&&rect.left>=controls.left-1&&rect.right<=controls.right+1&&el.scrollWidth<=el.clientWidth,'visible export action fits controls at '+innerWidth)}return{shellWidth:shell.width,viewport:innerWidth,assertions:state.assertions}},
 async capture(){window.shareSettings.set({quoteShareUsername:'',quoteShareTemplate:'paper'});await open();return image().src},
 nativeTarget(){button('系统分享').scrollIntoView({block:'nearest'});const rect=button('系统分享').getBoundingClientRect();return{x:rect.x+rect.width/2,y:rect.y+rect.height/2}},
 png:async()=>Array.from(new Uint8Array(await fetch(image().src).then(r=>r.arrayBuffer())))
};
})();
`;
