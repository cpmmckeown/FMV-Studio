// Smoke test for point-and-click scenes, the inventory and deferred choices. It expects a project shaped like
// the one it was written against (scene ids office/verdict/ending, hotspots Door/NoticeBoard/FileA/Ediphone). Run with:
//   npx electron scripts/smoke-hotspots.js <projectDir> <outDir>
const { app, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const [projectDir, outDir] = process.argv.slice(2).map(p => path.resolve(p));
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [outDir] });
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
    const v = document.querySelector('video.fmv-media');
    return { scene: player.current,
      video: v ? { src: decodeURI(v.src.split('/').pop()), t: +v.currentTime.toFixed(1), ended: v.ended } : null,
      hotspots: [...document.querySelectorAll('.fmv-hotspot')].map(b => b.getAttribute('aria-label')),
      bag: document.querySelector('.fmv-bag').className,
      items: player.items,
      inventory: [...document.querySelectorAll('.fmv-item')].map(b => b.textContent),
      say: document.querySelector('.fmv-say').textContent,
      choices: [...document.querySelectorAll('.fmv-choice')].map(b => b.textContent + (b.classList.contains('chosen') ? '*' : '')),
      locked: document.querySelector('.fmv-choices').classList.contains('locked'),
      pending: player.pendingTarget };
  })()`)));
  const hotspot = name => inFrame(`document.querySelector('.fmv-hotspot[aria-label="${name}"]').click()`);
  let held = false;   // real drags report the button as held on every move; the editor relies on that
  const mouse = (type, x, y) => {
    if (type === 'mouseDown') held = true;
    if (type === 'mouseUp') held = false;
    wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: held ? ['leftButtonDown'] : [] });
  };

  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(3500);
    await shot('1-map');
    await state('office at start:');

    // ── Runtime: hotspots + inventory ──
    await hotspot('FileA'); await wait(200);
    await state('clicked FileA (gives cylinder, FileA hides itself):');
    await hotspot('NoticeBoard'); await wait(200);
    await hotspot('NoticeBoard'); await wait(200);
    await state('clicked NoticeBoard twice (second time: already message):');
    await inFrame(`document.querySelector('.fmv-bag').click()`); await wait(400);
    await shot('2-inventory-open');
    await state('inventory open:');
    await inFrame(`document.querySelector('.fmv-item').click()`); await wait(200);
    await state('clicked first item (description):');
    await inFrame(`document.querySelector('.fmv-bag').click()`); await wait(200);
    await hotspot('Ediphone'); await wait(200);
    await state('Ediphone takes cylinder + sets flag:');
    await hotspot('Door'); await wait(1500);
    await state('Door -> video scene:');

    // ── Runtime: deferred choice ──
    await wait(1500);
    await inFrame(`document.querySelectorAll('.fmv-choice')[0].click()`); await wait(400);
    await state('clicked choice in wait-for-end mode (still same scene, locked):');
    await shot('3-choice-locked');
    await inFrame(`(() => { const v = document.querySelector('video.fmv-media'); v.currentTime = v.duration - 0.4; })()`);
    await wait(2000);
    await state('after the clip ended (should be in Ending):');

    // ── Editor: stage view ──
    await run(`Studio.store.setView('stage', 'office')`);
    await wait(1200);
    await shot('4-stage');
    const r = await run(`(() => { const e = document.querySelector('.hs[data-id="h_door"]').getBoundingClientRect(); return { x: e.left, y: e.top, w: e.width, h: e.height }; })()`);
    const before = await run(`JSON.stringify(Studio.store.scene('office').hotspots.find(h => h.id === 'h_door'))`);
    mouse('mouseMove', r.x + r.w / 2, r.y + r.h / 2); mouse('mouseDown', r.x + r.w / 2, r.y + r.h / 2); await wait(150);
    mouse('mouseMove', r.x + r.w / 2 - 60, r.y + r.h / 2 + 30); await wait(100);
    mouse('mouseMove', r.x + r.w / 2 - 120, r.y + r.h / 2 + 60); await wait(100);
    mouse('mouseUp', r.x + r.w / 2 - 120, r.y + r.h / 2 + 60); await wait(400);
    const pick = `(() => { const h = Studio.store.scene('office').hotspots.find(h => h.id === 'h_door'); return JSON.stringify([h.x, h.y, h.w, h.h]); })()`;
    log.push('door before: ' + JSON.stringify((({ x, y, w, h }) => [x, y, w, h])(JSON.parse(before))) + ' after drag: ' + await run(pick) + ' selected: ' + await run(`Studio.store.selectedHotspot`));
    // resize from the bottom-right corner
    const c = await run(`(() => { const e = document.querySelector('.hs-handle.se').getBoundingClientRect(); return { x: e.left + e.width / 2, y: e.top + e.height / 2 }; })()`);
    mouse('mouseMove', c.x, c.y); mouse('mouseDown', c.x, c.y); await wait(150);
    mouse('mouseMove', c.x + 40, c.y + 40); await wait(100);
    mouse('mouseUp', c.x + 40, c.y + 40); await wait(400);
    log.push('after corner resize (proportions kept): ' + await run(pick) + ' form boxes: ' + await run(`JSON.stringify([...document.querySelectorAll('.pos input')].map(i => i.value))`));
    await shot('5-hotspot-selected');
    await run(`Studio.store.undo(); Studio.store.undo()`); await wait(300);
    log.push('after 2 undos: ' + await run(pick));

    // add an area + a give action with a brand new item, through the real form
    await run(`document.getElementById('stageAddArea').click()`); await wait(300);
    await run(`(() => { const s = document.querySelector('#inspector select.add'); s.value = 'give'; s.dispatchEvent(new Event('change')); })()`); await wait(300);
    await run(`(() => { const s = [...document.querySelectorAll('#inspector select')].find(x => [...x.options].some(o => o.value === '__new' && o.textContent.includes('item'))); s.value = '__new'; s.dispatchEvent(new Event('change')); })()`); await wait(300);
    log.push('new area + give: ' + await run(`JSON.stringify([Studio.store.game.items.map(i => i.name), Studio.store.hotspot(Studio.store.selectedHotspot)])`));
    await shot('6-area-action');
    await run(`Studio.stage.onKey({ key: 'Delete' })`); await wait(200);
    log.push('hotspots after Delete key: ' + await run(`Studio.store.scene('office').hotspots.length`) + ', scenes: ' + await run(`Studio.store.game.scenes.length`));

    await run(`Studio.stage.onKey({ key: 'Escape' })`); await wait(300);
    log.push('view after Esc: ' + await run(`Studio.store.view`));
    await run(`Studio.store.select(null)`); await wait(300);
    await run(`document.getElementById('inspector').scrollTop = 330`); await wait(200);
    await shot('7-project-items');
    await run(`Studio.store.select('verdict')`); await wait(600);
    await shot('8-video-scene-form');

    await run(`document.getElementById('btnExport').click()`);
    await wait(3000);
    const exp = path.join(outDir, 'Slice Two (playable)');
    log.push('export media: ' + JSON.stringify(fs.readdirSync(path.join(exp, 'media'))));
  } catch (e) {
    log.push('FAILED: ' + (e.stack || e));
  }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
