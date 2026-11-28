// Smoke test for close-ups, the magnifier, item rules and scene transitions. It expects a project shaped like
// the one it was written against (scenes office/verdict and close-ups c_evidence/c_ediphone/c_screenplay). Run with:
//   npx electron scripts/smoke-closeups.js <projectDir> <outDir> <a picture file to add>
const { app, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const [projectDir, outDir, extraPicture] = process.argv.slice(2).map(p => path.resolve(p));
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
let nextPick = [outDir];
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: nextPick });
require('../main.js');

const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

app.whenReady().then(async () => {
  await wait(1500);
  const win = BrowserWindow.getAllWindows()[0];
  const wc = win.webContents;
  wc.on('console-message', e => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  // Screenshots need the window to be on screen; if it isn't (locked or covered), carry on without them
  const shot = async name => {
    try { fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG()); }
    catch (e) { log.push(`(no screenshot ${name}: ${e.message})`); }
  };
  const state = async label => log.push(label + ' ' + JSON.stringify(await inFrame(`(() => {
    const pic = document.querySelector('.fmv-closeup-pic');
    const media = document.querySelector('.fmv-media.on');
    return { scene: player.current, closeup: player.closeup,
      pic: player.closeup ? decodeURIComponent((pic.getAttribute('src') || '').split('/').pop()) : null,
      media: media ? decodeURIComponent(media.src.split('/').pop()) : null,
      layers: document.querySelectorAll('.fmv-media').length,
      hotspots: document.querySelectorAll('.fmv-hotspot').length,
      bag: document.querySelector('.fmv-bag').classList.contains('on'),
      items: player.items, vars: player.vars,
      choices: document.querySelectorAll('.fmv-choice').length,
      say: document.querySelector('.fmv-say').textContent };
  })()`)));
  const hotspot = name => inFrame(`document.querySelector('.fmv-hotspot[aria-label="${name}"]').click()`);
  const clickPic = () => inFrame(`document.querySelector('.fmv-closeup-pic').click()`);
  const closeX = () => inFrame(`document.querySelector('.fmv-closeup-x').click()`);
  const useItem = async name => {
    await inFrame(`document.querySelector('.fmv-bag').click()`); await wait(250);
    await inFrame(`[...document.querySelectorAll('.fmv-item')].find(b => b.textContent === ${JSON.stringify(name)}).click()`); await wait(300);
  };

  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(3500);
    await shot('1-map');
    await state('office:');

    // ── Close-up with a magnifier ──
    await hotspot('NoticeBoard'); await wait(500);
    await state('NoticeBoard -> Evidence close-up (office still underneath):');
    log.push('lens: ' + JSON.stringify(await inFrame(`(() => {
      const pic = document.querySelector('.fmv-closeup-pic'); const r = pic.getBoundingClientRect();
      pic.dispatchEvent(new MouseEvent('mousemove', { clientX: r.left + r.width * 0.25, clientY: r.top + r.height * 0.5, bubbles: true }));
      const lens = document.querySelector('.fmv-lens'); const s = lens.style;
      return { on: lens.classList.contains('on'), picSize: [pic.offsetWidth, pic.offsetHeight], size: s.width, bgSize: s.backgroundSize, bgPos: s.backgroundPosition, left: s.left, top: s.top };
    })()`)));
    await wait(300);
    await shot('2-closeup-magnifier');
    await clickPic(); await wait(400);
    await state('clicked the only picture (closes, back in office):');

    // ── Using an item on a close-up ──
    await hotspot('FileA'); await wait(200);
    await hotspot('Ediphone'); await wait(400);
    await clickPic(); await wait(200);
    await state('Ediphone close-up, clicked picture (does nothing):');
    await useItem('Wax cylinder');
    await state('used Wax cylinder here (taken, flag set, next picture):');
    await shot('3-ediphone-loaded');
    await closeX(); await wait(300);
    await hotspot('Ediphone'); await wait(400);
    await state('closed and reopened Ediphone (still loaded):');
    await closeX(); await wait(300);

    // ── Item with its own close-up, opened from the inventory ──
    await useItem('Evidence');
    await state('clicked Evidence in the inventory (opens its close-up):');
    await closeX(); await wait(300);

    // ── Several pictures, then "when closed, go to" with a cut ──
    await hotspot('FileD'); await wait(400);
    await clickPic(); await wait(200);
    await state('Screenplay, clicked once (second picture):');
    await clickPic(); await wait(200); await clickPic(); await wait(150);
    await state('clicked through the last picture, 150ms later (cut to Verdict):');
    await wait(1200);
    await state('...and settled:');

    // ── Fade through black: nothing of the new scene shows until its picture arrives ──
    await inFrame(`document.querySelector('.fmv-choice').click()`); await wait(120);
    await state('120ms into the fade back to the office (no hotspots yet):');
    await wait(1500);
    await state('after the fade:');

    // ── Editor ──
    await run(`Studio.store.select('c_ediphone')`); await wait(700);
    await shot('4-closeup-form');
    nextPick = [extraPicture];
    await run(`[...document.querySelectorAll('#inspector button')].find(b => b.textContent === '+ Add picture…').click()`); await wait(700);
    log.push('pages after adding one through the form: ' + await run(`JSON.stringify(Studio.store.scene('c_ediphone').pages.map(p => p.image))`));
    await run(`Studio.store.undo()`); await wait(300);
    await run(`document.getElementById('inspector').scrollTop = 600`); await wait(200);
    await shot('5-closeup-form-rules');

    // an item's "opens a new close-up" shortcut
    await run(`Studio.store.select(null)`); await wait(300);
    await run(`(() => { const s = [...document.querySelectorAll('#inspector .card.item select')][0]; s.value = '__new'; s.dispatchEvent(new Event('change')); })()`); await wait(400);
    log.push('new close-up from an item: ' + await run(`JSON.stringify((() => { const s = Studio.store.scene(Studio.store.game.items[0].closeup); return [s.name, s.type, s.pages.map(p => p.image)]; })())`));
    await run(`Studio.graph.fit()`); await wait(500);
    await run(`document.getElementById('inspector').scrollTop = 99999`); await wait(200);
    await shot('6-map-and-project');
    await run(`Studio.store.undo()`); await wait(300);

    // deleting a close-up clears what pointed at it
    await run(`Studio.store.deleteScene('c_evidence'); Studio.store.commit('structure')`); await wait(300);
    log.push('after deleting Evidence close-up: ' + await run(`JSON.stringify([Studio.store.game.items[1].closeup, Studio.store.scene('office').hotspots[1].actions.map(a => a.type + ':' + a.target)])`));
    await run(`Studio.store.undo()`); await wait(300);

    nextPick = [outDir];
    await run(`document.getElementById('btnExport').click()`);
    await wait(3000);
    log.push('export media: ' + JSON.stringify(fs.readdirSync(path.join(outDir, 'Slice Three (playable)', 'media'))));
  } catch (e) {
    log.push('FAILED: ' + (e.stack || e));
  }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
