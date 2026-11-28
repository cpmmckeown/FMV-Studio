// Smoke test for logic scenes, questions (deduction) scenes and "if… otherwise…" actions. It expects a project
// shaped like the one it was written against (office/thinking/verdict/good/wrongman/bad/loop1). Run with:
//   npx electron scripts/smoke-logic.js <projectDir> <outDir>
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
  const wc = BrowserWindow.getAllWindows()[0].webContents;
  wc.on('console-message', e => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  // Screenshots need the window to be on screen; if it isn't (locked or covered), carry on without them
  const shot = async name => {
    try { fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG()); }
    catch (e) { log.push(`(no screenshot ${name}: ${e.message})`); }
  };
  const state = async label => log.push(label + ' ' + JSON.stringify(await inFrame(`(() => ({
    scene: player.current, closeup: player.closeup,
    prompt: document.querySelector('.fmv-prompt.on') ? document.querySelector('.fmv-prompt').textContent : null,
    buttons: [...document.querySelectorAll('.fmv-choice')].map(b => b.textContent),
    items: player.items, vars: player.vars,
    say: document.querySelector('.fmv-say.on') ? document.querySelector('.fmv-say').textContent : null,
    note: document.querySelector('.fmv-note').textContent }))()`)));
  const press = label => inFrame(`[...document.querySelectorAll('.fmv-choice')].find(b => b.textContent.startsWith(${JSON.stringify(label)})).click()`);
  const answer = async (...labels) => { for (const l of labels) { await press(l); await wait(120); } };

  try {
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(3000);
    await shot('1-map');

    // ── If… otherwise… on a hotspot ──
    await inFrame(`document.querySelector('.fmv-hotspot[aria-label="FileA"]').click()`); await wait(300);
    await state('FileA first time (give + close-up opens + the list carries on):');
    await inFrame(`document.querySelector('.fmv-closeup-x').click()`); await wait(200);
    await inFrame(`document.querySelector('.fmv-hotspot[aria-label="FileA"]').click()`); await wait(300);
    await state('FileA second time (just "Empty"):');

    // ── Questions, with a retry, then the logic scene ──
    await inFrame(`document.querySelector('.fmv-hotspot[aria-label="Door"]').click()`); await wait(500);
    await state('Thinking, first question:');
    await answer('Ira', 'a ramshackle');
    await state('third question (conditional answer shows because the cylinder is carried):');
    await answer('12th');
    await state('summary:');
    await shot('2-summary');
    await press('Think again'); await wait(200);
    await state('after "Think again":');
    await answer('Ira', 'a ramshackle', '12th', 'Confront');
    await wait(500);
    await state('all right -> Verdict logic -> Good ending:');

    await inFrame(`player.start('thinking')`); await wait(500);
    await answer('Willy', 'a ramshackle', '12th', 'Confront'); await wait(500);
    await state('wrong accomplice -> "any" check -> Wrong man:');
    await inFrame(`player.start('thinking')`); await wait(500);
    await answer('Ira', 'a new movie', '9th', 'Confront'); await wait(500);
    await state('score 1 -> otherwise -> Bad ending:');

    await inFrame(`player.start('loop1')`); await wait(400);
    await state('logic scene that loops to itself:');

    // ── Editor ──
    await run(`Studio.graph.fit()`); await wait(300);
    await shot('3-map');
    await run(`Studio.store.select('thinking')`); await wait(800);
    await shot('4-questions-form');
    await run(`Studio.store.select('verdict')`); await wait(500);
    await shot('5-logic-form');
    await run(`Studio.store.setView('stage', 'office'); Studio.store.selectHotspot('h_filea')`); await wait(600);
    await run(`document.getElementById('inspector').scrollTop = 420`); await wait(200);
    await shot('6-if-action');
    await run(`Studio.store.setView('map')`); await wait(200);

    // add things through the real form
    await run(`Studio.store.select('verdict')`); await wait(300);
    await run(`[...document.querySelectorAll('#inspector button')].find(b => b.textContent === '+ Add a check').click()`); await wait(300);
    log.push('checks after "+ Add a check": ' + await run(`JSON.stringify(Studio.store.scene('verdict').branches.map(b => b.conditions.map(c => Studio.store.describe(c))))`));
    await run(`[...document.querySelectorAll('#inspector .card.check')].pop().querySelector('button.link').click()`); await wait(300);
    await run(`(() => { const x = [...document.querySelectorAll('#inspector .card.check')].pop().querySelectorAll('.cond')[1].querySelector('button.icon'); x.click(); })()`); await wait(300);
    log.push('after adding then removing a condition: ' + await run(`JSON.stringify(Studio.store.scene('verdict').branches.map(b => b.conditions.length))`));
    await run(`Studio.store.select('thinking')`); await wait(300);
    await run(`[...document.querySelectorAll('#inspector button')].find(b => b.textContent === '+ Add question').click()`); await wait(300);
    log.push('questions after "+ Add question": ' + await run(`JSON.stringify(Studio.store.scene('thinking').questions.map(q => q.answers.length))`) + ' problems: ' + await run(`JSON.stringify(Studio.store.problems(Studio.store.scene('thinking')))`));
    await run(`Studio.store.undo(); Studio.store.undo(); Studio.store.undo(); Studio.store.undo()`); await wait(300);

    // deleting things that logic depends on
    await run(`Studio.store.deleteVariable('v_score'); Studio.store.commit('structure')`); await wait(200);
    log.push('after deleting "score": ' + await run(`JSON.stringify([Studio.store.scene('verdict').branches.map(b => b.conditions.length), Studio.store.scene('thinking').end.scoreVar])`));
    await run(`Studio.store.undo()`); await wait(200);
    await run(`Studio.store.deleteItem('i_cyl'); Studio.store.commit('structure')`); await wait(200);
    log.push('after deleting the cylinder: ' + await run(`JSON.stringify([Studio.store.scene('office').hotspots[1].actions[0].test, Studio.store.scene('office').hotspots[1].actions[0].then.map(a => a.type), Studio.store.scene('thinking').questions[2].answers[2].condition])`));
    await run(`Studio.store.undo()`); await wait(200);
    await run(`Studio.store.deleteScene('good'); Studio.store.commit('structure')`); await wait(200);
    log.push('after deleting Good ending: ' + await run(`JSON.stringify([Studio.store.scene('verdict').branches[0].target, Studio.store.problems(Studio.store.scene('verdict'))])`));
    await run(`Studio.store.undo()`); await wait(200);

    await run(`document.getElementById('btnExport').click()`);
    await wait(3000);
    log.push('export media: ' + JSON.stringify(fs.readdirSync(path.join(outDir, 'Slice Four (playable)', 'media'))));
  } catch (e) {
    log.push('FAILED: ' + (e.stack || e));
  }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
