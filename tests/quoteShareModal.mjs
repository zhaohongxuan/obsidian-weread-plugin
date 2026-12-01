import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { browserHarness, bundleFixture, chromeAvailable } from './helpers/detailBrowserHarness.mjs';
import { bundleQuoteShareFixture } from './helpers/quoteShareFixture.mjs';
export { bundleQuoteShareFixture } from './helpers/quoteShareFixture.mjs';

// FontTools-generated fonts containing only a triangular A with a 250/1000 em advance.
// The OTF uses CFF outlines. The WOFF containers carry the same TrueType glyph.
const fontFiles = {
 ttf: 'AAEAAAAKAIAAAwAgT1MvMkE4QH8AAAEoAAAAYGNtYXAADACUAAABkAAAADRnbHlm0x7Z3wAAAcwAAAAYaGVhZC4/WUoAAACsAAAANmhoZWED6gBmAAAA5AAAACRobXR4APoAAAAAAYgAAAAGbG9jYQAMAAAAAAHEAAAABm1heHAABAAFAAABCAAAACBuYW1lVnWN4gAAAeQAAABgcG9zdAAoAAAAAAJEAAAAJgABAAAAAQAAaTCX0V8PPPUAAwPoAAAAAOcwitcAAAAA5zCK1wAAAAAAyAK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAD6AAAAMgDIAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAMAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwD6AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAAEEAQQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAA+gAAAAAAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAQf//AAAAQf///8AAAQAAAAAAAAAAAAwAAAABAAAAAADIArwAAgAAMRMTZGQCvP1EAAAAAAQANgABAAAAAAABAAcAAAABAAAAAAACAAcABwADAAEECQABAA4ADgADAAEECQACAA4AHEZpeHR1cmVSZWd1bGFyAEYAaQB4AHQAdQByAGUAUgBlAGcAdQBsAGEAcgACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAkAAA=',
 otf: 'T1RUTwAJAIAAAwAQQ0ZGIH+ZgpsAAAIUAAAAP09TLzJBOEB/AAABAAAAAGBjbWFwAAwAlAAAAcAAAAA0aGVhZC4/WUoAAACcAAAANmhoZWED6gBmAAAA1AAAACRobXR4APoAAAAAAlQAAAAGbWF4cAACUAAAAAD4AAAABm5hbWVWdY3iAAABYAAAAGBwb3N0AAMAAAAAAfQAAAAgAAEAAAABAABR4+p2Xw889QADA+gAAAAA5zCK1wAAAADnMIrXAAAAAADIArwAAAADAAIAAAAAAAAAAQAAAyD/OAAAAPoAAAAyAMgAAQAAAAAAAAAAAAAAAAAAAAEAAFAAAAIAAAADAPoBkAAFAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAA/Pz8/AAAAQQBBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAQANgABAAAAAAABAAcAAAABAAAAAAACAAcABwADAAEECQABAA4ADgADAAEECQACAA4AHEZpeHR1cmVSZWd1bGFyAEYAaQB4AHQAdQByAGUAUgBlAGcAdQBsAGEAcgAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAQf//AAAAQf///8AAAQAAAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEABAEAAQEBCEZpeHR1cmUAAQEBD4uL91z5UAWyD4vKErURAAAAAAAAIgACAQEEEPeODveOixbv+VDv/VAFDgAA+gAAAAAAAA==',
 woff: 'd09GRgABAAAAAAI8AAoAAAAAAmwAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAABPUy8yAAABZAAAACMAAABgQThAf2NtYXAAAAGQAAAAKQAAADQADACUZ2x5ZgAAAcQAAAAYAAAAGNMe2d9oZWFkAAAA9AAAADYAAAA2Lj9ZSmhoZWEAAAEsAAAAHgAAACQD6gBmaG10eAAAAYgAAAAGAAAABgD6AABsb2NhAAABvAAAAAYAAAAGAAwAAG1heHAAAAFMAAAAFgAAACAABAAFbmFtZQAAAdwAAABQAAAAYFZ1jeJwb3N0AAACLAAAAA8AAAAmACgAAAABAAAAAQAAaTCX0V8PPPUAAwPoAAAAAOcwitcAAAAA5zCK1wAAAAAAyAK8AAAAAwACAAAAAAAAeJxjYGRgYFb4b8HAwPALiI0YTjAARVAAIwBULwNSAAB4nGNgZGBgYGJgZgDRIBYaAAAA+QAKAAB4nGNgZvjFOIGBlYGFgTBgRObYAwGQcgRCXECBgQEAxrEDNwAA+gAAAAAAAHicY2BgYGJgYGAGYhEgyQimWRgUgDQLEIL4jv//Q8j/B8B8BgBSlwadAAAAAAAAAAAMAAAAAQAAAAAAyAK8AAIAADETE2RkArz9RAB4nCWIwQnAIBAERyNIPqkgdaQEC7ADHyKCr8MDy8+ZzLLLsEDgwbFxxG833jxy4MJpz2X53Zvdqa+pUnNtOoqQ6CwmilDJ1mY+KMgLS6cMMnicY2BiwA9A8ioAAJ4AKQA=',
 woff2: 'd09GMgABAAAAAAEcAAoAAAAAAmwAAADWAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAANAoYNgE2AiQDBgsGAAQgBWAHJhvPAQCuDngz1iMFe4KEwjCkLs9a38Tz/x3mffNnS6XFkno8XUsDDy1qzAOyZAlw182JuVmkG5qccQ5Pw4H9wJPGK//rgRunS/FSlVy7wXFEAUhA4eiD2TDJAsNgODgO38iI6LibqHzlzUAnBrhV4V6oOwQNhZUSrHSH6Lrg/h9dEgANdASFIaADUtlp5917QBBez7bDx1Wf8HFWHrBvozQQ6hD4woW9AADiCwRNCWgAAOhuBMQIAc3ISEmfiKVlR0vrl3ZEXEZdYelZQwgKXPI1cuFNnAI='
};

test('share modal loads local font files without storage, handles failure and releases fonts on close', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);
 await browser.evaluate(`Object.defineProperty(window,'indexedDB',{get(){throw new DOMException('Storage disabled','SecurityError')}});void 0`);
 await browser.evaluate(await bundleQuoteShareFixture());
 await browser.evaluate('shareFixtureReady');
 await browser.evaluate('shareSmoke.fontFiles('+JSON.stringify(fontFiles)+')');
});

test('share modal lists system fonts on request and previews the selected face', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);
 await browser.evaluate(await bundleQuoteShareFixture());
 await browser.evaluate('shareFixtureReady');
 await browser.evaluate('shareSmoke.systemFonts()');
});

test('recent system and uploaded fonts render and export after a document reload', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);
 const fixture=await bundleQuoteShareFixture();
 async function openDocument(){
  await browser.openStorageDocument();
  assert.equal(await browser.evaluate('typeof window.shareSmoke'),'undefined','navigation creates a fresh document');
  await browser.evaluate(fixture);
  await browser.evaluate('shareFixtureReady');
 }
 await openDocument();
 const systemWidth=await browser.evaluate('shareSmoke.systemFonts()');
 await browser.evaluate('shareSmoke.selectRecentFile('+JSON.stringify(fontFiles.ttf)+')');
 await openDocument();
 const initialSelections=await browser.evaluate('shareSmoke.recallFonts('+JSON.stringify(systemWidth)+')');
 t.diagnostic('Initial font after reopening each modal: '+initialSelections.join(', '));
});

test('recent font history promotes duplicates and evicts the oldest of eight entries', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);
 await browser.openStorageDocument();
 await browser.evaluate(await bundleFixture(`
  import {listRecentFonts,saveRecentFont,loadRecentFontFile} from './src/components/quoteShareFontHistory';
  window.historyCheck=async()=>{
   const font=i=>({id:'file:'+i,name:i+'.ttf'});
   for(let i=0;i<8;i++) await saveRecentFont(font(i),new File([String(i)],font(i).name));
   await saveRecentFont(font(0));
   await saveRecentFont(font(8),new File(['8'],'8.ttf'));
   let evicted;
   try {evicted=await loadRecentFontFile('file:1')} catch {}
   return {ids:(await listRecentFonts()).map(font=>font.id),retained:await (await loadRecentFontFile('file:0')).text(),evicted:!!evicted};
  };
 `));
 assert.deepEqual(await browser.evaluate('historyCheck()'),{
  ids:[8,0,7,6,5,4,3,2].map(i=>'file:'+i),retained:'0',evicted:false
 });
});

test('plain paper previews selected fonts and optional content in the exported PNG', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);
 await browser.evaluate(await bundleQuoteShareFixture());
 await browser.evaluate('shareFixtureReady');
 const url=await browser.evaluate('shareSmoke.paperCustomization()');
 const directory='cr_result/share-card-prototype';
 await mkdir(directory,{recursive:true});
 await writeFile(directory+'/linen.png',Buffer.from(url.split(',')[1],'base64'));
});

test('share modal labels download and copy icons and omits the vault export button', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);
 await browser.evaluate(await bundleQuoteShareFixture());
 await browser.evaluate('shareFixtureReady');
 await browser.evaluate('shareSmoke.exportControls()');
});

test('share modal retains font scale across templates and exports the scaled preview', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);
 await browser.evaluate(await bundleQuoteShareFixture());
 await browser.evaluate('shareFixtureReady');
 await browser.evaluate('shareSmoke.fontScale()');
});

test('production share modal waits for a slow native PNG encoder', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);await browser.viewport(1180);await browser.evaluate(await bundleQuoteShareFixture());await browser.evaluate('shareFixtureReady');
 await browser.evaluate('shareSmoke.slowEncoding()');
});

test('production share signature persists input-only edits on close and debounce', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);await browser.viewport(1180);await browser.evaluate(await bundleQuoteShareFixture());await browser.evaluate('shareFixtureReady');
 await browser.evaluate('shareSmoke.signaturePersistence()');
});

test('production share modal previews and exports PNGs while preserving defaults and lifecycle', {skip:!chromeAvailable}, async t=>{
 const browser=await browserHarness(t);await browser.viewport(1180);await browser.evaluate(await bundleQuoteShareFixture());await browser.evaluate('shareFixtureReady');
 const previews=await browser.evaluate('shareSmoke.basics()');
 for(const preview of previews){assert.equal(preview.width,1080);assert(preview.height>=1440);assert.equal(preview.mime,'image/png');assert(preview.size>1000);assert.deepEqual(preview.pixel,[163,46,114,255]);}
 await browser.evaluate('shareSmoke.exports()');
 const nativeTarget=await browser.evaluate('shareSmoke.nativeTarget()');
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',...nativeTarget,button:'left',clickCount:1});
 await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',...nativeTarget,button:'left',clickCount:1});
 assert.equal(await browser.evaluate('shareFixture.shares.length'),2);
 assert.equal(await browser.evaluate('shareFixture.shares.at(-1).active'),true,'native share uses the original trusted click user activation');
 const copies=await browser.evaluate('shareSmoke.copy()');
 assert.deepEqual(copies.map(copy=>copy.id),['paper','cover','night']);
 for(const copy of copies){assert.equal(copy.width,1080);assert(copy.height>=1440);assert(copy.size>1000);}
 const copyTarget=await browser.evaluate('shareSmoke.prepareTrustedCopy()');
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',...copyTarget,button:'left',clickCount:1});
 await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',...copyTarget,button:'left',clickCount:1});
 const trustedCopy=await browser.evaluate('shareSmoke.finishTrustedCopy()');
 assert.equal(trustedCopy.active,true,'PNG clipboard.write uses the original trusted click user activation');
 for(const width of [390,768]){await browser.viewport(width,1000);await browser.evaluate('shareSmoke.geometry()');}
 await browser.evaluate('shareSmoke.closePending()');
 const minimal=await browser.evaluate('shareSmoke.minimal()');
 for(const snapshot of minimal.snapshots){
  assert.equal(snapshot.body,minimal.content.replaceAll('\n',''));
  assert.match(snapshot.filename,/^分享此刻-社区书评-\d+-(paper|cover|night)\.png$/);
 }
 await browser.viewport(1180);await browser.evaluate('shareSmoke.capture()');
 const directory='cr_result/share-card-prototype';await mkdir(directory,{recursive:true});
 await writeFile(directory+'/production-modal-card.png',Buffer.from(await browser.evaluate('shareSmoke.png()')));
 await browser.screenshot(directory+'/production-modal.png');
 t.diagnostic((await browser.evaluate('shareFixture.assertions'))+' production modal assertions passed');
 await browser.evaluate('shareSmoke.closePending()');
});
