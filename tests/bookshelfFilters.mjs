// Run: node --test tests/bookshelfFilters.mjs
// Missing Chrome explicitly skips these tests; set CHROME_BIN to exercise the UI.
// Optional BOOKSHELF_FILTER_SCREENSHOTS=/tmp/bookshelf-ui writes 320/390/1100px PNGs.
// Production bookshelf panel/CSS in isolated Chrome; synthetic services, zero vault/API I/O.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { browserHarness, chromeAvailable } from './helpers/detailBrowserHarness.mjs';

const obsidian = String.raw`
export class Component { constructor(){this.children=new Set();this.disposers=[];} addChild(c){this.children.add(c);return c;} removeChild(c){this.children.delete(c);c.unload();} registerDomEvent(el,event,handler,options){el.addEventListener(event,handler,options);this.disposers.push(()=>el.removeEventListener(event,handler,options));} unload(){this.onunload?.();for(const dispose of this.disposers.splice(0))dispose();} }
export class ItemView extends Component {}
export class Modal { constructor(){this.contentEl=document.createElement('div');} open(){throw new Error('Unexpected modal');} }
export class Menu {}
export class Notice { constructor(text){window.notices.push(text);} }
export const Platform={isDesktopApp:true};
export function setIcon(el,name){el.replaceChildren();const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('data-icon',name);svg.setAttribute('aria-hidden','true');el.append(svg);}
export function setTooltip(el,text){el.setAttribute('aria-label',text);}
export function moment(value){const d=new Date(value);return {isValid:()=>Number.isFinite(d.valueOf()),unix:()=>d.valueOf()/1000,format:()=>String(d.getFullYear())};}
`;
const settings = String.raw`
const value={wereadApiKey:'synthetic-not-a-real-key',cookies:[],isCookieValid:false,bookshelfSourceMode:'bookshelf',bookshelfDefaultSyncStatusFilter:'all',bookshelfViewMode:'cover',bookshelfSortMode:'title',bookshelfGroupByYear:false,bookshelfShowCoverTitle:true,saveArticleToggle:true,lastSyncTime:0,lastSyncBookCount:0};
const listeners=new Set();
export const normalizeBookshelfViewMode=v=>v==='shelf'?'shelf':v==='card'||v==='list'?'card':'cover';
export const settingsStore={subscribe(fn){listeners.add(fn);fn(value);return ()=>listeners.delete(fn);},listenerCount:()=>listeners.size,current:()=>value,actions:{setBookshelfViewMode(mode){value.bookshelfViewMode=mode;},setBookshelfSortMode(mode){value.bookshelfSortMode=mode;}}};
`;
async function bundle() {
	const output = await build({
		stdin: { contents: fixture, resolveDir: process.cwd(), loader: 'ts' },
		bundle: true,
		platform: 'browser',
		format: 'iife',
		write: false,
		plugins: [
			{
				name: 'bookshelf-filter-fixture',
				setup(builder) {
					builder.onResolve({ filter: /^obsidian$/ }, () => ({
						path: 'obsidian',
						namespace: 'fixture'
					}));
					builder.onResolve({ filter: /(?:^|\/)settings$/ }, () => ({
						path: 'settings',
						namespace: 'fixture'
					}));
					builder.onResolve({ filter: /(?:^|\/)syncLogModal$/ }, () => ({
						path: 'syncLogModal',
						namespace: 'fixture'
					}));
					builder.onResolve({ filter: /(?:^|\/)parser\/parseResponse$/ }, () => ({
						path: 'parseResponse',
						namespace: 'fixture'
					}));
					builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
						contents:
							path === 'obsidian'
								? obsidian
								: path === 'settings'
									? settings
									: path === 'parseResponse'
										? 'export const getPcUrl=id=>"https://fixture.invalid/"+id; export const parseMetadata=entry=>entry.book;'
										: 'export class SyncLogModal { open(){window.historyOpened=(window.historyOpened||0)+1;} }',
						loader: 'js'
					}));
					builder.onLoad({ filter: /\.css$/ }, async ({ path }) => ({
						contents: `const style=document.createElement('style');style.textContent=${JSON.stringify(await readFile(path, 'utf8'))};document.head.append(style);`,
						loader: 'js'
					}));
				}
			}
		]
	});
	return output.outputFiles[0].text;
}

const fixture = String.raw`
import './style.css';
import { WereadBookshelfPanel } from './src/components/wereadBookshelf';
import { settingsStore } from './src/settings';
window.notices=[];
const errors=[];
window.addEventListener('error',e=>errors.push(e.message));
window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
const assertions=[];
const check=(condition,label)=>{if(!condition)throw new Error(label);assertions.push(label);};
const same=(actual,expected,label)=>check(JSON.stringify([...actual].sort())===JSON.stringify([...expected].sort()),label+'; got '+JSON.stringify(actual));
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const create=function(tag,options={}){if(typeof options==='string')options={cls:options};const node=document.createElement(tag);if(options.cls)node.className=options.cls;if(options.text!==undefined)node.textContent=options.text;for(const key of ['type','value','href'])if(options[key]!==undefined)node[key]=options[key];for(const [key,value]of Object.entries(options.attr||{}))node.setAttribute(key,value);this.append(node);return node;};
HTMLElement.prototype.createEl=create;
HTMLElement.prototype.createDiv=function(options){return create.call(this,'div',options);};
HTMLElement.prototype.createSpan=function(options){return create.call(this,'span',options);};
HTMLElement.prototype.empty=function(){this.replaceChildren();};
HTMLElement.prototype.addClass=function(...names){this.classList.add(...names);};
HTMLElement.prototype.removeClass=function(...names){this.classList.remove(...names);};
HTMLElement.prototype.toggleClass=function(name,enabled){this.classList.toggle(name,enabled);};
HTMLElement.prototype.setText=function(text){this.textContent=text;};
HTMLElement.prototype.setAttr=function(name,value){this.setAttribute(name,value);};
const style=document.createElement('style');style.textContent='*{box-sizing:border-box}body{margin:0;background:#fafaf8;color:#292d29;font-family:-apple-system,BlinkMacSystemFont,sans-serif;--background-primary:#fff;--background-secondary:#f3f1ec;--background-modifier-border:#dddcd5;--text-normal:#292d29;--text-muted:#72756d;--text-faint:#8a8e83;--interactive-accent:#5f765c;--text-accent:#5f765c;--interactive-normal:#fff;--background-modifier-hover:#e8eddf}main{width:100%;height:100vh}button,input,select{font:inherit;padding:7px 11px;border:1px solid var(--background-modifier-border);background:var(--background-primary);border-radius:6px;color:inherit}button{cursor:pointer}svg{width:18px;height:18px}';document.head.append(style);
const book=(bookId,title,category,extra={})=>({bookId,title,category,author:'合成作者 '+bookId,remoteExists:true,hasLocalFile:false,isLocalOnly:false,isArticle:false,noteCount:0,reviewCount:0,countsKnown:true,finished:false,progress:{state:'loaded',readingProgress:35},lastReadDate:'2026-10-01',...extra});
const books=[
 book('novel-read','小说在读','小说',{hasLocalFile:true,noteCount:2,reviewCount:1}),
 book('novel-done','小说读完','小说',{finished:true,progress:{state:'loaded',readingProgress:100}}),
 book('history-read','历史在读','历史'),
 book('philosophy-done','哲学读完','哲学宗教',{hasLocalFile:true,finished:true,noteCount:3,progress:{state:'loaded',readingProgress:100}}),
 book('unknown','分类缺失',undefined,{lastReadDate:undefined,progress:{state:'idle'}}),
 book('local','离线历史','历史',{remoteExists:false,hasLocalFile:true,isLocalOnly:true,localFile:{file:{path:'synthetic/local.md'}},noteCount:4}),
 book('article','文章样本','历史',{isArticle:true})
];
const collection={books,folders:[{id:'folder-one',name:'周末阅读',bookIds:['novel-read','novel-done','history-read','novel-read']},{id:'folder-two',name:'思考书单',bookIds:['novel-read','philosophy-done','unknown']}],albums:[],hasArticleCollection:false,remoteEntryCount:6};
let panel,root,detail,selection,syncCalls=[],resolveSync,loadCalls=0;
const unexpected=()=>{throw new Error('Unexpected native/upstream I/O');};
const plugin={app:{vault:{getFiles:unexpected,adapter:{read:unexpected,write:unexpected}},workspace:{getLeaf:unexpected}},startSync(force,signal){syncCalls.push({force,signal});return new Promise(resolve=>resolveSync=resolve);},syncBookById:unexpected,deleteLocalBookByPath:unexpected,openWereadSettingsTab:unexpected,openPreferredReadingView:unexpected};
const service={async getCollection(){loadCalls++;return collection;},getLocalCollection:unexpected,clearProgressCache(){},getProgress(id){return books.find(book=>book.bookId===id)?.progress||{state:'idle'};},async loadProgressForBooks(){}};
const mount=async()=>{if(panel){await panel.onClose();panel.unload();}root?.remove();detail?.remove();root=document.body.createEl('main');panel=new WereadBookshelfPanel(root,plugin,service,undefined,async value=>{selection=value;root.hidden=true;detail=document.body.createEl('section',{text:'合成详情'});detail.createEl('button',{text:'返回书架'}).onclick=()=>{detail.remove();root.hidden=false;};});await panel.onOpen();await tick();};
const search=()=>root.querySelector('.weread-bookshelf-search');
const actions=()=>[...root.querySelectorAll('.weread-bookshelf-toolbar-actions button')];
const syncAction=()=>root.querySelector('.weread-bookshelf-sync-button');
const historyAction=()=>actions().find(button=>button.getAttribute('aria-label')==='同步日志');
const chipGroup=key=>control(key).parentElement.querySelector('.weread-bookshelf-filter-chips');
const openFilters=()=>{const panel=root.querySelector('.weread-bookshelf-filter-panel');if(!panel.classList.contains('is-open'))root.querySelector('.weread-bookshelf-filter-toggle').click();return panel;};
const labels={genre:'筛选书籍分类',kind:'筛选书籍类型',sync:'筛选同步状态',reading:'筛选阅读状态'};
const control=key=>root.querySelector('select[aria-label="'+labels[key]+'"]');
const select=(key,value)=>{const node=control(key);check(node&&[...node.options].some(option=>option.value===value),'Native select option available: '+key+' / '+value);node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));check(node.value===value&&!node.multiple&&node.selectedOptions.length===1,'Native dropdown stays single-select: '+key+' / '+value);};
const cards=()=>[...root.querySelectorAll('.weread-bookshelf-grid .weread-bookshelf-cover-card')];
const noTitles=()=>root.querySelectorAll('.weread-bookshelf-cover-card-title').length===0;
const cardId=node=>books.find(book=>node.getAttribute('title')==='查看《'+book.title+'》详情')?.bookId;
const folderNames=()=>[...root.querySelectorAll('.weread-bookshelf-folder-title')].map(node=>node.textContent);
const expectBooks=(expected,label)=>{const ids=cards().map(cardId);check(ids.every(Boolean)&&new Set(ids).size===ids.length,'Rendered book IDs are known and unique: '+label);same(ids,expected,label);};
const expectCount=count=>check([...root.querySelectorAll('.weread-bookshelf-summary [aria-label]')].some(node=>node.getAttribute('aria-label').includes('筛选匹配 '+count+' 本')),'Original summary reports filtered book count '+count);
const emptyText=()=>root.querySelector('.weread-bookshelf-empty').textContent;
const setSearch=value=>{search().value=value;search().dispatchEvent(new Event('input',{bubbles:true}));};
const openFolder=name=>{const button=[...root.querySelectorAll('.weread-bookshelf-folder-card')].find(node=>node.querySelector('.weread-bookshelf-folder-title').textContent===name);check(button,'Folder available: '+name);button.click();};
const backFromFolder=()=>{const button=root.querySelector('.weread-bookshelf-folder-navigation button');check(button,'Folder back is available');button.click();};
window.bookshelfSmoke={assertions,errors,mount,
 header(){
  check(root.querySelector('.weread-bookshelf-toolbar')&&search().type==='search','Original toolbar and accessible search are retained');
  check(actions().length===5,'Toolbar actions: three view options, sync history and sync');
  same(actions().map(button=>button.querySelector('svg')?.getAttribute('data-icon')),['list','layout-grid','library','history','refresh-ccw'],'View segment, history, then sync as the last (primary) action');
  check(actions().every(button=>button.textContent===''),'Toolbar actions keep icon-button presentation');
  check(syncAction().classList.contains('mod-cta')&&actions().filter(button=>button.classList.contains('mod-cta')).length===1,'Sync is the only accent action');
  const filterToggle=root.querySelector('.weread-bookshelf-filter-toggle');
  check(getComputedStyle(filterToggle).display!=='none'&&filterToggle.textContent.includes('筛选'),'One 筛选 button replaces the four dropdowns on every width');
  check(!root.querySelector('.weread-bookshelf-filter-panel').classList.contains('is-open')&&getComputedStyle(root.querySelector('.weread-bookshelf-filter-panel')).display==='none','Filter panel starts closed');
  check(root.querySelector('.weread-bookshelf-sort-button')?.textContent==='书名','Sort button names the current order');
  check(cards().length>0&&noTitles(),'Cover view shows covers without titles underneath');
  const mid=el=>{const r=el.getBoundingClientRect();return r.top+r.height/2;};
  const nums=[...root.querySelectorAll('.weread-bookshelf-summary-num')],items=[...root.querySelectorAll('.weread-bookshelf-summary-item')].slice(1);
  const dots=items.map(item=>{const r=item.getBoundingClientRect(),b=getComputedStyle(item,'::before');return r.top+r.height/2;});
  check(dots.every(y=>Math.abs(y-mid(nums[0]))<1.5)&&Math.abs(mid(nums[0])-mid(root.querySelector('.weread-bookshelf-sync-button')))<1.5,'Stats separators and figures share the toolbar midline');
  const tiles=[...root.querySelectorAll('.weread-bookshelf-folder-card')];
  check(tiles.length>0&&tiles.every(tile=>getComputedStyle(tile.querySelector('.weread-bookshelf-folder-title')).display==='none'&&getComputedStyle(tile.querySelector('.weread-bookshelf-folder-mark')).display==='none'),'Cover view folders show neither a name nor the folder icon');
  check(tiles.every(tile=>tile.getAttribute('title')&&tile.getAttribute('aria-label').startsWith('打开文件夹')),'Folder names stay in the tooltip and accessible name');
  const grid=root.querySelector('.weread-bookshelf-mixed-grid');const gcss=getComputedStyle(grid);
  check(parseFloat(gcss.columnGap)<=12&&parseFloat(gcss.rowGap)<=14,'Flat view uses tight grid gaps');
  check([...grid.children].every(node=>parseFloat(getComputedStyle(node).paddingLeft)===0),'Flat view tiles have no extra padding');
  check(syncAction().getAttribute('aria-label')?.includes('同步'),'Sync icon has an accessible action name');
  check(root.querySelectorAll('.weread-bookshelf-toolbar select').length===4,'One category dropdown is added alongside the original three');
  same([...control('genre').options].map(option=>option.textContent),['全部分类','小说','历史','哲学宗教','暂未获取分类'],'Category dropdown uses official primary categories and an honest unknown label');
  for(const key of Object.keys(labels))check(control(key)&&!control(key).multiple&&control(key).value==='all','Named native dropdown starts with ALL: '+key);
  check(root.querySelector('.weread-bookshelf-summary-card'),'Original summary-card layout is retained');
  check(syncCalls.length===0,'Opening the panel never synchronizes notes implicitly');
  historyAction().click();check(window.historyOpened===1,'Retained history icon opens the mocked sync-history modal');
 },
 startSync(){syncAction().click();check(syncCalls.length===1&&!syncCalls[0].force,'Sync icon starts normal synchronization');check(syncAction().querySelector('[data-icon="square"]')&&syncAction().getAttribute('aria-label')?.includes('取消'),'Pending sync exposes its original cancellation icon and accessible name');},
 cancelSync(){syncAction().click();check(syncCalls[0].signal.cancelled,'Cancellation reaches the original sync signal');check(syncCalls.length===1,'Cancel never starts another sync');},
 async finishSync(){resolveSync(0);await tick();check(syncAction().querySelector('[data-icon="refresh-ccw"]')&&!syncAction().disabled,'Cancelled sync restores its original icon action');},
 forceSync(){check(syncAction().getAttribute('aria-label')?.includes('强制'),'Alt exposes the original force-sync accessible name');syncAction().click();check(syncCalls.length===2&&syncCalls[1].force===true,'Alt-key force reaches the original sync API');},
 async finishForce(){resolveSync(0);await tick();check(syncAction().querySelector('[data-icon="refresh-ccw"]')&&loadCalls===1,'Zero-change sync completion preserves the shelf without native file work');},
 async layout(width){
  root.scrollTop=0;
  const searchToggle=root.querySelector('.weread-bookshelf-search-toggle');
  const toolbar=root.querySelector('.weread-bookshelf-toolbar');const mid=el=>{const r=el.getBoundingClientRect();return r.top+r.height/2;};
  check(root.querySelector('.weread-bookshelf-toolbar > .weread-bookshelf-summary')&&Math.abs(mid(root.querySelector('.weread-bookshelf-summary-num'))-mid(syncAction()))<6,'Stats and tools share one row at '+width);
  check(toolbar.getBoundingClientRect().height<=52,'Toolbar stays a single row at '+width);
  check(search().getBoundingClientRect().width<2&&searchToggle.getBoundingClientRect().width>=24,'Search starts as an icon at '+width);
  searchToggle.click();await new Promise(resolve=>setTimeout(resolve,260));check(document.activeElement===search()&&search().getBoundingClientRect().width>90,'Search icon expands into a focused input at '+width);
  search().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await new Promise(resolve=>setTimeout(resolve,260));check(!root.querySelector('.weread-bookshelf-search-box').classList.contains('is-open')&&search().getBoundingClientRect().width<2,'Escape collapses search back to the icon at '+width);
  const panel=openFilters();
  check(panel.classList.contains('is-open')&&getComputedStyle(panel).display==='flex','Filter panel opens at '+width);
  const panelRect=panel.getBoundingClientRect();check(panelRect.left>=-1&&panelRect.right<=width+1,'Filter panel stays inside the pane at '+width);
  check(document.documentElement.scrollWidth<=width+1&&document.body.scrollWidth<=width+1,'Page has no horizontal overflow at '+width);
  check(root.scrollWidth<=root.clientWidth+1,'Production pane has no horizontal overflow at '+width);
  const viewOptions=[...root.querySelectorAll('.weread-bookshelf-view-option')].filter(node=>node.getBoundingClientRect().width>0);
  if(width<=380)check(viewOptions.length===1&&viewOptions[0].classList.contains('is-active'),'A very narrow pane shows only the current view at '+width);
  for(const node of [root.querySelector('.weread-bookshelf-search-toggle'),...actions().filter(button=>button.getBoundingClientRect().width>0),root.querySelector('.weread-bookshelf-filter-toggle'),root.querySelector('.weread-bookshelf-sort-button'),...Object.keys(labels).flatMap(key=>[...chipGroup(key).children])]){node.scrollIntoView({block:'nearest',inline:'nearest'});const rect=node.getBoundingClientRect();const css=getComputedStyle(node);check(rect.width>0&&rect.height>=24&&rect.left>=-1&&rect.right<=width+1,'Original control is visible and contained at '+width+': '+(node.getAttribute('aria-label')||node.tagName));check(parseFloat(css.fontSize)>=12,'Original control stays readable at '+width);}
  check(Object.keys(labels).every(key=>chipGroup(key).getAttribute('role')==='group'&&[...chipGroup(key).children].some(chip=>chip.getAttribute('aria-pressed')==='true')),'Every filter group exposes pressed-state chips at '+width);
 },
 resetScroll(){root.scrollTop=0;root.scrollLeft=0;},
 showView(mode){const button=root.querySelector('.weread-bookshelf-view-option[data-view="'+mode+'"]');check(button,'View option exists: '+mode);if(!button.classList.contains('is-active'))button.click();},
 async cycleView(){
  const visible=()=>[...root.querySelectorAll('.weread-bookshelf-view-option')].filter(node=>node.getBoundingClientRect().width>0);
  const current=()=>root.querySelector('.weread-bookshelf-view-option.is-active')?.dataset.view;
  const order=['card','cover','shelf'];
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const start=current();
  check(visible().length===1&&visible()[0].dataset.view===start,'A 320px pane shows only the current view');
  visible()[0].click();check(current()===order[(order.indexOf(start)+1)%3]&&settingsStore.current().bookshelfViewMode===current(),'Clicking the only visible view cycles to the next view');
  visible()[0].click();visible()[0].click();check(current()===start&&settingsStore.current().bookshelfViewMode===start,'Three clicks return to the starting view');
 },
 async searchIcon(){
  const toggle=root.querySelector('.weread-bookshelf-search-toggle'),box=root.querySelector('.weread-bookshelf-search-box');
  check(!box.classList.contains('is-open'),'Search starts collapsed');
  root.querySelector('.weread-bookshelf-grid').dispatchEvent(new KeyboardEvent('keydown',{key:'/',bubbles:true}));
  check(box.classList.contains('is-open')&&document.activeElement===search(),'"/" opens and focuses search');
  setSearch('小说');check(box.classList.contains('has-query'),'A query keeps search open');
  search().blur();await new Promise(resolve=>setTimeout(resolve,260));check(box.classList.contains('has-query')&&search().getBoundingClientRect().width>100,'Search stays open after blur while it has a query');
  check(root.querySelector('.weread-bookshelf-summary').textContent.includes('筛选出'),'Matched count shows while searching');
  search().focus();search().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  check(!box.classList.contains('is-open')&&search().value===''&&document.activeElement===toggle,'Escape clears and collapses search back to the icon');
  const unit=root.querySelector('.weread-bookshelf-summary-unit');check(unit.dataset.short==='本','Units carry a short form for narrow panes');
 },
 async shelfView(width){
  const option=mode=>root.querySelector('.weread-bookshelf-view-option[data-view="'+mode+'"]');
  const current=()=>root.querySelector('.weread-bookshelf-view-option.is-active')?.dataset.view;
  const cover='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="90"><rect width="60" height="90" fill="#3a6"/></svg>');
  const palette=[['#d23b2a',60,90],['#f2f0e8',62,88],['#1d1d1f',58,90],['#e9c341',64,86],['#2456c8',60,92],['#ef5a24',60,90],['#7b8a92',66,84]];
  books.forEach((entry,i)=>{const [fill,w,h]=palette[i%palette.length];entry.cover='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="'+w+'" height="'+h+'" fill="'+fill+'"/><rect x="8" y="14" width="'+(w-16)+'" height="6" fill="#fff" opacity=".7"/></svg>');});
  check(current()==='cover'&&option('cover').getAttribute('aria-pressed')==='true'&&option('card').getAttribute('aria-label')==='卡片视图'&&option('shelf').getAttribute('aria-label')==='拟物书架视图','A saved cover view opens as covers and all three view options are named');
  check(cards().length>0&&!root.querySelector('.weread-bookshelf-card'),'Cover view renders no detail cards');
  option('shelf').click();check(current()==='shelf'&&settingsStore.current().bookshelfViewMode==='shelf','Click switches to 拟物书架 and saves it');
  check(root.classList.contains('weread-bookshelf-shelf-view'),'The whole panel takes the shelf wall');
  const grid=root.querySelector('.weread-bookshelf-grid');
  check(grid.classList.contains('weread-bookshelf-shelf-mode'),'Shelf class is applied');
  await new Promise(resolve=>setTimeout(resolve,100));
  const measure=()=>{const shelf=root.querySelector('.weread-bookshelf-shelf-mode .weread-bookshelf-mixed-grid, .weread-bookshelf-shelf-mode .weread-bookshelf-cover-grid');
   const css=getComputedStyle(grid);const slot=parseFloat(css.getPropertyValue('--shelf-slot'));const setback=parseFloat(css.getPropertyValue('--shelf-setback'))||0;const depth=parseFloat(css.getPropertyValue('--shelf-depth'));const period=slot+parseFloat(css.getPropertyValue('--shelf-plank'));
   const top=shelf.getBoundingClientRect().top;const items=[...shelf.children].filter(node=>!node.classList.contains('weread-bookshelf-shelf-boards'));
   const boards=[...shelf.querySelectorAll('.weread-bookshelf-shelf-board')];
   const rows=new Set(items.map(node=>Math.round(node.getBoundingClientRect().bottom)));
   const boardOff=boards.filter(board=>{const lip=board.getBoundingClientRect();const front=lip.top+depth;return ![...rows].some(bottom=>Math.abs(front-setback-bottom)<1.5);}).length;
   return {boards,rows,boardOff,setback,depth,slot,period,shelf,items,top,off:items.filter(node=>{const r=node.getBoundingClientRect();const phase=(((r.bottom-top)%period)+period)%period;return r.height>slot+1||r.height<slot*0.55||Math.abs(phase-(slot-setback))>1.5;}).length};};
  let m=measure();
  check(m.items.length>0&&m.off===0,'Every book and folder fits its slot and stands on the top face at '+width);
  check(m.boards.length===m.rows.size&&m.boardOff===0,'One board per row; books stand on its top face, set back from the front edge at '+width+' ('+m.boards.length+' boards / '+m.rows.size+' rows)');
  check(m.setback>0&&m.setback<m.depth,'Setback stays within the top face depth');
  const shape=getComputedStyle(m.boards[0],'::before').clipPath;
  check(shape.startsWith('polygon'),'Board top face is a perspective trapezoid');
  const boardBox=m.boards[0].getBoundingClientRect(),first=m.items[0].getBoundingClientRect();
  check(boardBox.left<first.left-10,'Board extends beyond the books');
  const folders=[...root.querySelectorAll('.weread-bookshelf-shelf-mode .weread-bookshelf-folder-card')];
  check(folders.length>0&&folders.every(card=>{const face=card.querySelector('.weread-bookshelf-folder-face'),back=card.querySelector('.weread-bookshelf-folder-back');const f=face.getBoundingClientRect(),c=card.getBoundingClientRect();return getComputedStyle(face).display==='flex'&&getComputedStyle(back).display==='block'&&Math.abs(f.bottom-c.bottom)<1&&face.textContent.includes(card.querySelector('.weread-bookshelf-folder-title').textContent);}),'Folders are drawn as a folder: back panel and a front face naming the folder at '+width);
  check(folders.every(card=>{const name=card.querySelector('.weread-bookshelf-folder-face-name');return name.scrollWidth<=name.clientWidth+1||getComputedStyle(name).textOverflow==='ellipsis';}),'Folder names fit or end with an ellipsis at '+width);
  check(folders.every(card=>{const face=card.querySelector('.weread-bookshelf-folder-face').getBoundingClientRect();const cells=[...card.querySelectorAll('.weread-bookshelf-folder-cell')].filter(cell=>getComputedStyle(cell).display!=='none');return cells.length<=3&&cells.every(cell=>{const r=cell.getBoundingClientRect();return r.top<face.top-8;});}),'Up to three covers peek out above the front face at '+width);
  check(folders.every(card=>['.weread-bookshelf-folder-title','.weread-bookshelf-folder-count','.weread-bookshelf-folder-mark'].every(sel=>getComputedStyle(card.querySelector(sel)).display==='none')),'No separate label or badge on the shelf at '+width);
  check(m.items.some(node=>node.classList.contains('weread-bookshelf-folder-card'))&&m.items.some(node=>node.classList.contains('weread-bookshelf-cover-card')),'Folders and books share the shelf');
  check(root.querySelectorAll('.weread-bookshelf-shelf-mode .weread-bookshelf-cover-card-title').length===0||[...root.querySelectorAll('.weread-bookshelf-shelf-mode .weread-bookshelf-cover-card-title')].every(node=>getComputedStyle(node).display==='none'),'Shelf hides titles under covers so rows stay even');
  const img=root.querySelector('.weread-bookshelf-shelf-mode .weread-bookshelf-cover-card-img');
  const imgs=[...root.querySelectorAll('.weread-bookshelf-shelf-mode .weread-bookshelf-cover-card-img')];
  check(imgs.length>0&&imgs.every(i=>{const r=i.getBoundingClientRect(),c=i.parentElement.getBoundingClientRect();return Math.abs(r.height/r.width-i.naturalHeight/i.naturalWidth)<0.03&&Math.abs(r.width-c.width)<1&&Math.abs(r.height-c.height)<1&&(Math.abs(r.height-m.slot)<1.5||Math.abs(r.width-c.width)<1);}),'Covers keep their own ratio and the card wraps the cover exactly');
  check(Math.abs((m.shelf.getBoundingClientRect().height)%m.period)<1.5||Math.abs((m.shelf.getBoundingClientRect().height%m.period)-m.period)<1.5,'Shelf ends on a whole board');
  check(root.scrollWidth<=root.clientWidth+1,'Shelf view has no horizontal overflow at '+width);
  openFolder('思考书单');m=measure();
  check(m.items.length===3&&m.off===0,'Folder contents stay on shelves at '+width);
  backFromFolder();
  option('cover').click();check(current()==='cover'&&!grid.classList.contains('weread-bookshelf-shelf-mode')&&!root.classList.contains('weread-bookshelf-shelf-view')&&settingsStore.current().bookshelfViewMode==='cover','Second click returns to the cover view');
  check(cards().length>0,'Cover view renders cover cards again');
 },
 async cardView(width){
  const option=mode=>root.querySelector('.weread-bookshelf-view-option[data-view="'+mode+'"]');
  const current=()=>root.querySelector('.weread-bookshelf-view-option.is-active')?.dataset.view;
  const detailCards=()=>[...root.querySelectorAll('.weread-bookshelf-grid .weread-bookshelf-card')];
  const palette=[['#d23b2a',60,90],['#f2f0e8',62,88],['#1d1d1f',58,90],['#e9c341',64,86],['#2456c8',60,92],['#ef5a24',60,90],['#7b8a92',66,84]];
  books.forEach((entry,i)=>{const [fill,w,h]=palette[i%palette.length];entry.cover='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="'+w+'" height="'+h+'" fill="'+fill+'"/><rect x="8" y="14" width="'+(w-16)+'" height="6" fill="#fff" opacity=".7"/></svg>');});
  // The card view was saved as 'list' before 3.8.0; those vaults must land on it again.
  settingsStore.current().bookshelfViewMode='list';await mount();
  check(current()==='card'&&option('card').getAttribute('aria-pressed')==='true','A saved list view opens as the card view');
  const grid=root.querySelector('.weread-bookshelf-grid');
  check(grid.classList.contains('weread-bookshelf-card-mode')&&!grid.classList.contains('weread-bookshelf-shelf-mode')&&!root.classList.contains('weread-bookshelf-shelf-view'),'Card mode is applied without the shelf wall');
  const cardGrid=root.querySelector('.weread-bookshelf-card-grid');
  check(cardGrid&&getComputedStyle(cardGrid).display==='grid','Books and folders share one card grid');
  const list=detailCards();
  check(list.length>0,'Card view renders detail cards');
  check(list.every(card=>card.querySelector('.weread-bookshelf-card-cover-wrap')&&card.querySelector('.weread-bookshelf-card-title')&&card.querySelector('.weread-bookshelf-card-author')&&card.querySelector('.weread-bookshelf-badges')&&card.querySelectorAll('.weread-bookshelf-card-meta').length===2),'Every card shows a cover plus title, author, badges, note counts and last-read date');
  check(list.every(card=>{const cover=card.querySelector('.weread-bookshelf-card-cover-wrap').getBoundingClientRect(),details=card.querySelector('.weread-bookshelf-card-details').getBoundingClientRect();return cover.width>0&&details.width>0&&details.left>=cover.right-1&&Math.abs(cover.top-details.top)<40;}),'The cover sits to the left of the details at '+width);
  const local=detailCards().find(card=>cardId(card)==='local');
  check(local&&[...local.querySelectorAll('.weread-bookshelf-badge')].map(node=>node.textContent).join(',')==='仅本地,图书,在读','Badges name sync status, kind and reading state');
  check(local.querySelector('.weread-bookshelf-card-meta').textContent==='划线 4 · 想法 0'&&local.querySelectorAll('.weread-bookshelf-card-meta')[1].textContent==='最近阅读 2026-10-01','Note counts and the last-read date are shown');
  const folders=[...root.querySelectorAll('.weread-bookshelf-card-grid > .weread-bookshelf-folder-card')];
  check(folders.length===2&&folders.every(folder=>{const stack=folder.querySelector('.weread-bookshelf-folder-stack'),covers=[...folder.querySelectorAll('.weread-bookshelf-folder-stack-cover')];const name=folder.querySelector('.weread-bookshelf-folder-title'),count=folder.querySelector('.weread-bookshelf-folder-card-count'),preview=folder.querySelector('.weread-bookshelf-folder-preview');const boxes=covers.map(image=>image.getBoundingClientRect());return stack&&covers.length===3&&covers.map(image=>image.className.split(' ').pop()).join(',')==='is-back,is-mid,is-front'&&covers.every(image=>image.loading==='lazy'&&image.decoding==='async'&&image.getBoundingClientRect().width>0)&&boxes[0].left<boxes[1].left&&boxes[1].left<boxes[2].left&&stack.getBoundingClientRect().right<=name.getBoundingClientRect().left+1&&getComputedStyle(name).display!=='none'&&name.textContent===folder.getAttribute('title')&&folder.querySelector('.weread-bookshelf-folder-card-icon svg')&&count&&count.textContent.endsWith(' 本')&&preview&&preview.textContent.startsWith('《')&&!folder.querySelector('.weread-bookshelf-folder-covers')&&getComputedStyle(folder.querySelector('.weread-bookshelf-folder-face')).display==='none';}),'Folders show a fanned stack of three covers beside their name, count and title preview at '+width);
  check(folders.find(folder=>folder.getAttribute('title')==='周末阅读')?.querySelector('.weread-bookshelf-folder-preview').textContent==='《小说在读》《小说读完》《历史在读》','The preview line lists the folder books in order');
  check(root.scrollWidth<=root.clientWidth+1,'Card view has no horizontal overflow at '+width);
  const opened=[];plugin.app.workspace.getLeaf=()=>({openFile:async file=>{opened.push(file.path);}});plugin.app.workspace.revealLeaf=()=>{};
  selection=undefined;local.querySelector('.weread-bookshelf-card-title').click();await tick();
  check(opened.join(',')==='synthetic/local.md'&&!selection,'A local book title opens its note instead of the detail panel');
  const savedCovers=books.map(entry=>entry.cover);books.forEach(entry=>{entry.cover=undefined;});
  option('cover').click();option('card').click();
  check([...root.querySelectorAll('.weread-bookshelf-card-grid > .weread-bookshelf-folder-card')].every(folder=>folder.querySelector('.weread-bookshelf-folder-stack-fallback')&&folder.querySelectorAll('.weread-bookshelf-folder-stack-cover').length===0),'A folder without usable covers shows an outlined slot instead of a stack');
  books.forEach((entry,index)=>{entry.cover=savedCovers[index];});
  option('cover').click();check(current()==='cover'&&!grid.classList.contains('weread-bookshelf-card-mode')&&settingsStore.current().bookshelfViewMode==='cover'&&cards().length>0&&detailCards().length===0,'Switching to covers replaces the detail cards');
  option('card').click();check(current()==='card'&&settingsStore.current().bookshelfViewMode==='card'&&detailCards().length>0,'Switching back restores the card view and saves it');
 },
 prepareKeyboard(){select('genre','all');openFilters();const first=chipGroup('genre').children[0];first.focus();check(document.activeElement===first,'Category chip accepts keyboard focus');},
 verifyTab(){const active=document.activeElement;check(active.classList.contains('weread-bookshelf-filter-chip')&&active!==chipGroup('genre').children[0],'Tab advances to the next filter chip, skipping hidden selects');
  active.click();check(control('genre').value===active.dataset.value,'Clicking a chip drives the native select');
  const badge=root.querySelector('.weread-bookshelf-filter-badge');check(!badge.hidden&&badge.textContent==='1','Badge counts active filters');
  check(root.querySelector('.weread-bookshelf-summary').textContent.includes('筛选出'),'Meta line shows the matched count while filtering');
  const reset=root.querySelector('.weread-bookshelf-filter-reset');check(!reset.hidden,'Reset appears while filtering');reset.click();
  check(control('genre').value==='all'&&root.querySelector('.weread-bookshelf-filter-badge').hidden,'Reset clears every filter');
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));check(!root.querySelector('.weread-bookshelf-filter-panel').classList.contains('is-open'),'Escape closes the filter panel');
  const sort=root.querySelector('.weread-bookshelf-sort-button');sort.click();check(sort.textContent==='最近阅读'&&settingsStore.current().bookshelfSortMode==='recent','Sort button toggles and saves the order');},
 async close(){await panel.onClose();panel.unload();check(settingsStore.listenerCount()===0&&root.children.length===0,'Closing production panel unsubscribes and clears its DOM');},
 async filters(){
  same(folderNames(),['周末阅读','思考书单'],'Unfiltered shelf preserves original folder tiles');
  select('genre','category:小说');expectBooks(['novel-read','novel-done'],'Category reveals matching folder members directly');expectCount(2);
  check(folderNames().length===0,'Selected category avoids folder indirection');
  select('reading','finished');expectBooks(['novel-done'],'Category and reading intersect');expectCount(1);
  select('sync','synced');expectBooks([],'Category, reading and sync combine with AND');expectCount(0);
  check(emptyText().includes('没有找到匹配'),'Empty intersection explains no matches');
  select('reading','all');expectBooks(['novel-read'],'Reading ALL preserves category and sync');expectCount(1);
  select('genre','all');same(folderNames(),['周末阅读','思考书单'],'Category ALL restores original folder behavior while sync filter remains');check(control('sync').value==='synced','Clearing category preserves selected sync state');expectCount(2);
  select('sync','localOnly');expectBooks(['local'],'Original local-only status exposes loose local notes');
  select('genre','category:小说');expectBooks([],'Category and local-only can intersect to zero');
  select('genre','category:历史');expectBooks(['local'],'Changing category replaces its single selection');
  select('sync','all');expectBooks(['history-read','local','article'],'Sync ALL restores every matching history book');expectCount(3);
  select('kind','book');expectBooks(['history-read','local'],'Original book-type select intersects category');expectCount(2);
  select('kind','article');expectBooks(['article'],'Original article select replaces book selection');expectCount(1);
  select('kind','all');expectBooks(['history-read','local','article'],'Type ALL clears only its own dropdown');
  select('genre','category:哲学宗教');expectBooks(['philosophy-done'],'Canonical primary philosophy category is selectable');
  select('genre','unknown');expectBooks(['unknown'],'Unknown-category folder member remains directly accessible');expectCount(1);
  for(const [category,expected]of [['category:小说',['novel-read','novel-done']],['category:历史',['history-read','local','article']],['category:哲学宗教',['philosophy-done']],['unknown',['unknown']]]){select('genre',category);expectBooks(expected,'Repeated category filtering retains full collection: '+category);}
  select('genre','all');same(folderNames(),['周末阅读','思考书单'],'Returning to ALL restores original folder navigation');
  select('reading','finished');same(folderNames(),['周末阅读','思考书单'],'Standalone reading status preserves original folder presentation');expectCount(2);
  select('reading','all');select('kind','book');same(folderNames(),['周末阅读','思考书单'],'Standalone type select preserves original folder presentation');expectBooks(['local'],'Type filtering retains local loose book');
  select('kind','all');check(loadCalls===1,'Dropdowns retain full loaded data without remote reloads');check(syncCalls.length===0,'Filtering never implicitly synchronizes notes');
 },
 async folders(){
  setSearch('周末阅读');same(folderNames(),['周末阅读'],'Original search preserves folder-name matching');
  openFolder('周末阅读');expectBooks(['novel-read','novel-done','history-read'],'Folder-name search exposes all unique members inside');
  backFromFolder();setSearch('合成作者 history-read');same(folderNames(),['周末阅读'],'Metadata search preserves matching containing folder');
  openFolder('周末阅读');expectBooks(['history-read'],'Metadata search narrows members inside the folder');
  backFromFolder();setSearch('');select('genre','category:小说');
  const card=cards().find(node=>cardId(node)==='novel-read');const originalRoot=root,originalCard=card,originalFilter=control('genre');const beforeLoads=loadCalls;
  root.style.height='220px';root.scrollTop=80;const beforeScroll=root.scrollTop;check(beforeScroll>0,'Shelf is scrolled before opening detail');
  card.click();check(selection?.bookId==='novel-read'&&root.hidden,'Production card opens retained detail callback synchronously');
  detail.querySelector('button').click();
  check(!root.hidden&&root===originalRoot&&root.contains(originalCard),'Synchronous back retains existing bookshelf DOM');
  check(control('genre')===originalFilter&&originalFilter.value==='category:小说','Back retains exact native category select and value');
  expectBooks(['novel-read','novel-done'],'Back retains category-filtered results');
  check(root.scrollTop===beforeScroll&&loadCalls===beforeLoads,'Back preserves nonzero scroll without reloading');
  select('genre','all');openFolder('思考书单');expectBooks(['novel-read','philosophy-done','unknown'],'Original folder retains overlapping member and unknown category');
  backFromFolder();same(folderNames(),['周末阅读','思考书单'],'Folder back restores original tiles');
 }
};
`;

let bundled;
async function setup(t, width = 1100) {
	const browser = await browserHarness(t);
	await browser.viewport(width);
	bundled ??= bundle();
	await browser.evaluate(await bundled);
	await browser.evaluate('bookshelfSmoke.mount()');
	return browser;
}

async function finish(t, browser) {
	const result = await browser.evaluate(
		'({errors:bookshelfSmoke.errors,assertions:bookshelfSmoke.assertions})'
	);
	assert.deepEqual(result.errors, [], 'No browser errors or unhandled rejections');
	t.diagnostic(`${result.assertions.length} rendered production-panel assertions`);
}

async function key(browser, key, code, windowsVirtualKeyCode) {
	await browser.send('Input.dispatchKeyEvent', {
		type: 'keyDown',
		key,
		code,
		windowsVirtualKeyCode
	});
	await browser.send('Input.dispatchKeyEvent', {
		type: 'keyUp',
		key,
		code,
		windowsVirtualKeyCode
	});
}

test(
	'production bookshelf retains sync/history icons and category select with cancellation and Alt force',
	{ skip: !chromeAvailable, timeout: 30000 },
	async (t) => {
		const browser = await setup(t);
		await browser.evaluate(
			'bookshelfSmoke.header();bookshelfSmoke.startSync();bookshelfSmoke.cancelSync();bookshelfSmoke.finishSync()'
		);
		await browser.send('Input.dispatchKeyEvent', {
			type: 'keyDown',
			key: 'Alt',
			code: 'AltLeft',
			windowsVirtualKeyCode: 18,
			modifiers: 1
		});
		await browser.evaluate('bookshelfSmoke.forceSync()');
		await browser.send('Input.dispatchKeyEvent', {
			type: 'keyUp',
			key: 'Alt',
			code: 'AltLeft',
			windowsVirtualKeyCode: 18,
			modifiers: 0
		});
		await browser.evaluate('bookshelfSmoke.finishForce()');
		await browser.evaluate('bookshelfSmoke.close()');
		await finish(t, browser);
	}
);

for (const width of [1100, 390]) {
	test(
		`skeuomorphic shelf view: icon toggles cover/shelf and books stand on shelves at ${width}px`,
		{ skip: !chromeAvailable, timeout: 30000 },
		async (t) => {
			const browser = await setup(t, width);
			await browser.evaluate(`bookshelfSmoke.shelfView(${width})`);
			if (process.env.BOOKSHELF_FILTER_SCREENSHOTS) {
				await mkdir(process.env.BOOKSHELF_FILTER_SCREENSHOTS, { recursive: true });
				await browser.evaluate(`bookshelfSmoke.showView('shelf')`);
				await browser.evaluate('new Promise((r) => setTimeout(r, 150))');
				await browser.screenshot(path.join(process.env.BOOKSHELF_FILTER_SCREENSHOTS, `shelf-${width}.png`));
			}
			await browser.evaluate('bookshelfSmoke.close()');
			await finish(t, browser);
		}
	);
}

for (const width of [1100, 390]) {
	test(
		`card view: a saved list view opens detail cards with folders beside their collage at ${width}px`,
		{ skip: !chromeAvailable, timeout: 30000 },
		async (t) => {
			const browser = await setup(t, width);
			await browser.evaluate(`bookshelfSmoke.cardView(${width})`);
			if (process.env.BOOKSHELF_FILTER_SCREENSHOTS) {
				await mkdir(process.env.BOOKSHELF_FILTER_SCREENSHOTS, { recursive: true });
				await browser.evaluate(`bookshelfSmoke.showView('card')`);
				await browser.evaluate('new Promise((r) => setTimeout(r, 150))');
				await browser.screenshot(path.join(process.env.BOOKSHELF_FILTER_SCREENSHOTS, `card-${width}.png`));
			}
			await browser.evaluate('bookshelfSmoke.close()');
			await finish(t, browser);
		}
	);
}

test(
	'one-row toolbar: search icon expands, "/" opens it, Escape collapses it',
	{ skip: !chromeAvailable, timeout: 30000 },
	async (t) => {
		const browser = await setup(t);
		await browser.evaluate('bookshelfSmoke.searchIcon()');
		await browser.evaluate('bookshelfSmoke.close()');
		await finish(t, browser);
	}
);

test(
	'production bookshelf category dropdown intersects original filters and retains unique folder members',
	{ skip: !chromeAvailable, timeout: 30000 },
	async (t) => {
		const browser = await setup(t);
		await browser.evaluate('bookshelfSmoke.filters()');
		await browser.evaluate('bookshelfSmoke.close()');
		await finish(t, browser);
	}
);

test(
	'production bookshelf preserves folder and metadata search plus synchronous detail back selection',
	{ skip: !chromeAvailable, timeout: 30000 },
	async (t) => {
		const browser = await setup(t);
		await browser.evaluate('bookshelfSmoke.folders()');
		await browser.evaluate('bookshelfSmoke.close()');
		await finish(t, browser);
	}
);

test(
	'production bookshelf four dropdowns fit 320/390/1100 and preserve native keyboard focus',
	{ skip: !chromeAvailable, timeout: 30000 },
	async (t) => {
		const browser = await setup(t);
		for (const width of [320, 390, 1100]) {
			await browser.viewport(width);
			await browser.evaluate(
				'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'
			);
			await browser.evaluate('bookshelfSmoke.layout(' + width + ')');
			if (process.env.BOOKSHELF_FILTER_SCREENSHOTS) {
				const directory = path.resolve(process.env.BOOKSHELF_FILTER_SCREENSHOTS);
				await mkdir(directory, { recursive: true });
				await browser.evaluate('bookshelfSmoke.resetScroll()');
				const filename = path.join(directory, `bookshelf-${width}.png`);
				await browser.screenshot(filename);
				t.diagnostic(`Screenshot: ${filename}`);
			}
		}
		await browser.viewport(320);
		await browser.evaluate(
			'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'
		);
		await browser.evaluate('bookshelfSmoke.cycleView()');
		await browser.evaluate('bookshelfSmoke.prepareKeyboard()');
		await key(browser, 'Tab', 'Tab', 9);
		await browser.evaluate('bookshelfSmoke.verifyTab()');
		await browser.evaluate('bookshelfSmoke.close()');
		await finish(t, browser);
	}
);
