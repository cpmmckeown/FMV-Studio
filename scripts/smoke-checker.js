// Smoke test for the project check. Expects a project with deliberate problems (see the expectations logged
// below): a hotspot with a missing picture, a scene whose only choice is conditional on a variable that never
// changes, an unreachable scene sharing a name, a logic scene that loops to itself, an item that's never given,
// and an unused variable. Run with:
//   npx electron scripts/smoke-checker.js <projectDir> <outDir>
const path = require('path');
const fs = require('fs');
const [projectDir, outDir] = process.argv.slice(2).map(p => path.resolve(p));
const { app, BrowserWindow } = require('electron');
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
  const panel = () => run(`JSON.stringify([...document.querySelectorAll('#checkList > *')].map(e =>
    e.tagName === 'H4' ? '## ' + e.textContent : e.tagName === 'P' ? e.textContent : '  ' + e.querySelector('strong').textContent + ': ' + e.querySelector('span').textContent), null, 1)`);
  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(1500);
    log.push('badge: ' + await run(`JSON.stringify([document.getElementById('checkCount').textContent, document.getElementById('checkCount').className])`));
    await run(`document.getElementById('btnCheck').click()`); await wait(800);
    log.push('panel:\n' + await panel());
    try { fs.writeFileSync(path.join(outDir, 'panel.png'), (await wc.capturePage()).toPNG()); } catch (e) { log.push('(no screenshot)'); }

    // clicking a finding takes you to the scene
    await run(`[...document.querySelectorAll('.check-item')].find(b => b.textContent.includes('never get to')).click()`); await wait(300);
    log.push('clicked "never get to": selected ' + await run(`Studio.store.selected`));

    // fixing things updates the list as you go
    await run(`(() => { const s = Studio.store.scene('lonely'); s.name = 'Epilogue'; Studio.store.scene('end').choices.push({ id: 'c9', label: 'Epilogue', target: 'lonely', condition: null });
      Studio.store.scene('clip').choices[0].condition = null; Studio.store.commit('structure'); })()`);
    await wait(900);
    log.push('after linking the lonely scene, renaming it and freeing the choice:\n' + await panel());

    // the export dialog mentions remaining errors
    await run(`document.getElementById('btnExport').click()`); await wait(900);
    log.push('export dialog: ' + await run(`document.getElementById('exportWarning').hidden ? '(no warning)' : document.getElementById('exportWarningText').textContent`));
  } catch (e) { log.push('FAILED: ' + (e.stack || e)); }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
