// Smoke test for picking an item up from a close-up, built through the editor's own forms:
// a hotspot that opens the close-up only while the item is still there (otherwise says "Empty"),
// and a close-up whose picture gives the item and closes when clicked. Expects a project with a
// point-and-click scene "office" holding one hotspot (no actions), a close-up "c_cab", and one item. Run with:
//   npx electron scripts/smoke-pickup.js <projectDir> <outDir>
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
  // Pick an option in the Nth <select> matching a CSS selector inside the inspector, like a person would
  const choose = (selector, value, n = 0) => run(`(() => { const s = [...document.querySelectorAll('#inspector ${selector}')][${n}]; s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change')); })()`);
  const state = async label => log.push(label + ' ' + await inFrame(`JSON.stringify({ scene: player.current, closeup: player.closeup, items: player.items,
    say: document.querySelector('.fmv-say.on') ? document.querySelector('.fmv-say').textContent : null })`));
  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1200);

    // Hotspot: If (Wax cylinder has not been picked up yet) → go to the close-up, otherwise → say "Empty"
    await run(`Studio.store.setView('stage', 'office'); Studio.store.selectHotspot('h_cab')`); await wait(300);
    log.push('hotspot action choices: ' + await run(`JSON.stringify([...document.querySelector('#inspector select.add').options].map(o => o.textContent))`));
    await choose('select.add', 'if'); await wait(200);
    await choose('.card.action .cond select', 'notfound', 1); await wait(200);          // the "is being carried" box → "has not been picked up yet"
    await choose('.branch select.add', 'goto', 0); await wait(200);                    // Then: go to a scene
    await choose('.branch .card.action .row select', 'c_cab', 0); await wait(200);     // …the close-up
    await choose('.branch select.add', 'message', 1); await wait(200);                 // Otherwise: show a message
    await run(`(() => { const i = [...document.querySelectorAll('#inspector .branch')][1].querySelector('input[type=text]'); i.value = 'Empty'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); })()`);
    await wait(200);
    log.push('hotspot actions: ' + await run(`JSON.stringify(Studio.store.hotspot('h_cab').actions.map(a => ({ type: a.type, test: a.test, then: a.then.map(x => x.type + ':' + (x.target || '')), else: a.else.map(x => x.type + ':' + (x.text || '')) })))`));

    // Close-up: clicking the picture gives the item, then closes
    await run(`Studio.store.setView('map'); Studio.store.select('c_cab')`); await wait(300);
    await choose('.row select', 'actions', 0); await wait(200);
    log.push('close-up hint: ' + await run(`[...document.querySelectorAll('#inspector .branch .hint')].map(h => h.textContent).join()`));
    await choose('.branch select.add', 'give'); await wait(200);
    await choose('.branch .card.action .row select', 'i_cyl'); await wait(200);
    await choose('.branch select.add', 'close'); await wait(200);
    log.push('close-up click actions: ' + await run(`JSON.stringify(Studio.store.scene('c_cab').clickActions.map(a => a.type + ':' + (a.item || '')))`) +
      ' problems: ' + await run(`JSON.stringify(Studio.store.problems(Studio.store.scene('c_cab')))`));
    await run(`Studio.store.select(null)`); await wait(200);

    // Play it
    await inFrame(`player.start('office')`); await wait(800);
    await inFrame(`document.querySelector('.fmv-hotspot').click()`); await wait(400);
    await state('first click on the cabinet:');
    await inFrame(`document.querySelector('.fmv-closeup-pic').click()`); await wait(400);
    await state('clicked the cylinder in the close-up:');
    await inFrame(`document.querySelector('.fmv-hotspot').click()`); await wait(400);
    await state('cabinet again:');
    await inFrame(`document.querySelector('.fmv-hotspot').click()`); await wait(400);
    await state('and again:');
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
