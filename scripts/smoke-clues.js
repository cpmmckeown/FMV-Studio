// Smoke test for close-up clue spots and "after a while", set up through the editor's forms and then played.
// Expects a project with a close-up "c_cab" that has one picture (e.g. the smoke-pickup.js project). Run with:
//   npx electron scripts/smoke-clues.js <projectDir> <outDir>
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const [projectDir, outDir] = process.argv.slice(2).map(p => path.resolve(p));
app.disableHardwareAcceleration();
app.setPath('userData', path.join(outDir, 'userdata'));
require('../main.js');
const wait = ms => new Promise(r => setTimeout(r, ms));
const log = [];

app.whenReady().then(async () => {
  await wait(1500);
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  const typeInto = (selector, text) => run(`(() => { const i = document.querySelector('#inspector ${selector}'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
  let held = false;
  const mouse = (type, x, y) => {
    if (type === 'mouseDown') held = true;
    if (type === 'mouseUp') held = false;
    wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, modifiers: held ? ['leftButtonDown'] : [] });
  };
  const rect = sel => run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  // Move the mouse over the close-up picture at a point given as % of the picture
  const hover = (px, py) => inFrame(`(() => { const p = document.querySelector('.fmv-closeup-pic'); const r = p.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('mousemove', { clientX: r.left + r.width * ${px / 100}, clientY: r.top + r.height * ${py / 100}, bubbles: true })); })()`);
  const look = () => inFrame(`JSON.stringify({ closeup: player.closeup,
    lit: [...document.querySelectorAll('.fmv-marks .fmv-mark.lit')].length, litInLens: [...document.querySelectorAll('.fmv-lens-marks .fmv-mark.lit')].length,
    say: document.querySelector('.fmv-say.on') ? document.querySelector('.fmv-say').textContent : null, noticed: [...player.noticed] })`);
  const clearSay = () => inFrame(`document.querySelector('.fmv-say').classList.remove('on')`);

  try {
    log.push('version shown: ' + await run(`document.getElementById('appVersion').textContent`));
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1200);
    await run(`Studio.store.select('c_cab')`); await wait(400);

    // A clue spot, through the form
    await run(`document.querySelector('#inspector .clue-toggle').click()`); await wait(300);
    await run(`[...document.querySelectorAll('#inspector button')].find(b => b.textContent === '+ Add a clue spot').click()`); await wait(300);
    await typeInto('.card.clue input[type=text]', 'Scratches');
    await typeInto('.card.clue .card.action input[type=text]', 'Someone has scratched initials into the wax: E.S.');
    // drag the spot to the top-left corner of the picture, then make it bigger from its corner
    const board = await rect('.clue-board');
    const spot = await rect('.clue-spot');
    mouse('mouseMove', spot.x + spot.w / 2, spot.y + spot.h / 2); mouse('mouseDown', spot.x + spot.w / 2, spot.y + spot.h / 2); await wait(100);
    mouse('mouseMove', spot.x + spot.w / 2 - board.w * 0.3, spot.y + spot.h / 2 - board.h * 0.3); await wait(100);
    mouse('mouseUp', spot.x + spot.w / 2 - board.w * 0.3, spot.y + spot.h / 2 - board.h * 0.3); await wait(300);
    const handle = await rect('.clue-handle');
    mouse('mouseMove', handle.x + 6, handle.y + 6); mouse('mouseDown', handle.x + 6, handle.y + 6); await wait(100);
    mouse('mouseMove', handle.x + 6 + board.w * 0.1, handle.y + 6 + board.h * 0.1); await wait(100);
    mouse('mouseUp', handle.x + 6 + board.w * 0.1, handle.y + 6 + board.h * 0.1); await wait(300);
    const clue = JSON.parse(await run(`JSON.stringify(Studio.store.scene('c_cab').pages[0].clues[0])`));
    log.push('clue after dragging and resizing: ' + JSON.stringify({ name: clue.name, x: clue.x, y: clue.y, w: clue.w, h: clue.h, actions: clue.actions.map(a => a.type + ':' + a.text) }));

    // "After a while", through the form
    await run(`[...document.querySelectorAll('#inspector .check')].find(l => l.textContent.startsWith('After a while')).querySelector('input').click()`); await wait(300);
    await run(`(() => { const r = [...document.querySelectorAll('#inspector .row')].find(r => r.textContent.startsWith('After (seconds)')); const i = r.querySelector('input'); i.value = '1'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
    const lingerBox = `[...document.querySelectorAll('#inspector section')].find(s => s.querySelector('h3').textContent === 'While they look')`;
    await run(`(() => { const i = ${lingerBox}.querySelector('.card.action input[type=text]'); i.value = 'The longer you look, the less this adds up.'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
    await wait(300);
    log.push('linger: ' + await run(`JSON.stringify(Studio.store.scene('c_cab').linger)`) + ' problems: ' + await run(`JSON.stringify(Studio.store.problems(Studio.store.scene('c_cab')))`));
    try { fs.writeFileSync(path.join(outDir, 'clue-form.png'), (await wc.capturePage()).toPNG()); } catch (e) { log.push('(no screenshot: ' + e.message + ')'); }

    // Play, with the magnifying glass on so the lens marks can be checked too
    await run(`Studio.store.scene('c_cab').magnifier.enabled = true; Studio.store.commit('structure')`); await wait(300);
    await inFrame(`player.start('office')`); await wait(500);
    await inFrame(`player.goTo('c_cab')`); await wait(300);
    const mid = c => [c.x + c.w / 2, c.y + c.h / 2];
    const c2 = JSON.parse(await run(`JSON.stringify(Studio.store.scene('c_cab').pages[0].clues[0])`));
    await hover(90, 90); await wait(100);
    log.push('mouse away from the clue: ' + await look());
    await hover(...mid(c2)); await wait(150);
    log.push('mouse over the clue: ' + await look());
    await clearSay(); await hover(90, 90); await wait(100); await hover(...mid(c2)); await wait(150);
    log.push('off and back on (says nothing the second time): ' + await look());
    await clearSay(); await wait(1200);
    log.push('after a second of looking: ' + await look());
    await inFrame(`document.querySelector('.fmv-closeup-x').click()`); await wait(200);
    await clearSay(); await inFrame(`player.goTo('c_cab')`); await wait(1500);
    log.push('reopened, waited again (both only the first time): ' + await look());
    log.push('lens marks follow the zoom: ' + await inFrame(`JSON.stringify([document.querySelector('.fmv-lens-marks').style.width, document.querySelector('.fmv-lens-marks').style.transform])`));
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
