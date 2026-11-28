/**
 * Smoke test: boots the real app against a project folder, clicks through it
 * and saves screenshots. Run with:
 *   npx electron scripts/smoke.js <projectDir> <outputDir>
 */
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
  wc.on('console-message', (e) => log.push(`[console:${e.level}] ${e.message}`));
  const run = code => wc.executeJavaScript(code);
  const inFrame = code => wc.mainFrame.frames[0].executeJavaScript(code);
  // Screenshots need the window to be on screen; if it isn't (locked or covered), carry on without them
  const shot = async name => {
    try { fs.writeFileSync(path.join(outDir, name + '.png'), (await wc.capturePage()).toPNG()); }
    catch (e) { log.push(`(no screenshot ${name}: ${e.message})`); }
  };
  const state = async label => log.push(label + ' ' + JSON.stringify(await inFrame(`(() => {
    const v = document.querySelector('video.fmv-media');
    return { video: v ? { src: decodeURI(v.src.split('/').pop()), t: +v.currentTime.toFixed(2), paused: v.paused, err: !!v.error } : null,
      img: !!document.querySelector('img.fmv-media.on'),
      choices: [...document.querySelectorAll('.fmv-choice')].map(b => b.textContent),
      timer: document.querySelector('.fmv-timer').classList.contains('on'),
      note: document.querySelector('.fmv-note').textContent };
  })()`)));

  try {
    await shot('1-welcome');
    await run(`studio.openProject(${JSON.stringify(projectDir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
    await wait(4000);
    await shot('2-project');
    await state('start scene:');

    await inFrame(`document.querySelectorAll('.fmv-choice')[0].click()`);
    await wait(2500);
    await state('after choice 1 (video, score += 10):');

    await run(`Studio.store.select('s3')`);
    await wait(2500);
    await shot('3-scene-selected');
    await state('selected s3 (choices after 1s):');

    await run(`(() => { const s = Studio.store.scene('s3'); s.choices[0].label = 'Edited label'; Studio.store.commit('edit'); })()`);
    await wait(600);
    await state('after live label edit (video must not restart):');

    await run(`Studio.store.undo()`);
    await wait(400);
    log.push('after undo label: ' + await run(`Studio.store.scene('s3').choices[0].label`));

    await run(`Studio.graph.newSceneInView()`);
    await wait(500);
    await shot('4-new-scene');
    await run(`Studio.store.undo()`);

    await run(`Studio.store.select(null)`);
    await wait(300);
    await shot('5-project-settings');

    await run(`document.getElementById('btnPlay').click()`);
    await wait(1500);
    await shot('6-play-full');
    await state('play full:');
    await run(`Studio.preview.exitFull()`);

    await run(`document.getElementById('btnExport').click()`);
    await wait(3000);
    await shot('7-exported');
    const exp = path.join(outDir, 'Smoke Test (playable)');
    log.push('export: ' + JSON.stringify(fs.readdirSync(exp)) + ' media: ' + JSON.stringify(fs.readdirSync(path.join(exp, 'media'))));
    log.push('saved game.json scenes: ' + JSON.parse(fs.readFileSync(path.join(projectDir, 'game.json'), 'utf8')).scenes.length);

    // The exported game, standalone
    const game = new BrowserWindow({ width: 1280, height: 720, show: true });
    game.webContents.on('console-message', (e) => log.push(`[export console:${e.level}] ${e.message}`));
    await game.loadFile(path.join(exp, 'index.html'));
    await wait(2000);
    log.push('exported game shows: ' + await game.webContents.executeJavaScript(`JSON.stringify([...document.querySelectorAll('.fmv-media')].map(m => m.tagName + ' opacity ' + getComputedStyle(m).opacity))`));
    try { fs.writeFileSync(path.join(outDir, '8-exported-game.png'), (await game.webContents.capturePage()).toPNG()); }
    catch (e) { log.push(`(no screenshot of the exported game: ${e.message})`); }
  } catch (e) {
    log.push('FAILED: ' + (e.stack || e));
  }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
