// Smoke test for music ducking and hover/click sounds. Needs two projects: one with looping music on an image
// scene "s1" and a talking video scene "s2" (the smoke.js project), and one with a point-and-click scene "office"
// that has Door and FileA hotspots and a project hover sound (the smoke-hotspots.js project). Run with:
//   npx electron scripts/smoke-audio.js <musicProjectDir> <hotspotProjectDir> <outDir>
const { app, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const [musicDir, hotspotDir, outDir] = process.argv.slice(2).map(p => path.resolve(p));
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
  const open = dir => run(`studio.openProject(${JSON.stringify(dir)}).then(p => { Studio.store.load(p); document.getElementById('welcome').hidden = true; })`);
  const music = () => inFrame(`(() => ({
    scene: player.current, playing: !!player.music && !player.music.paused,
    viaWebAudio: !!player.musicGain, context: player.ctx ? player.ctx.state : String(player.ctx),
    listening: !!(player.video && player.video.fmvAnalyser), ticking: !!player.duckTimer,
    duck: +player.duck.toFixed(2),
    level: +(player.musicGain ? player.musicGain.gain.value : player.music ? player.music.volume : 0).toFixed(3) }))()`);
  // Watch the duck value for a while and report how low it went and where it ended
  const watch = async ms => {
    let low = 1, last = 1;
    for (let t = 0; t < ms; t += 100) { await wait(100); last = (await music()).duck; low = Math.min(low, last); }
    return { lowest: low, last };
  };

  try {
    // ── Ducking ──
    await open(musicDir);
    await wait(3000);
    log.push('music over a still picture: ' + JSON.stringify(await music()));
    await inFrame(`document.querySelectorAll('.fmv-choice')[0].click()`);
    const during = await watch(4000);
    log.push('while the clip plays: ' + JSON.stringify(during) + ' ' + JSON.stringify(await music()));
    await inFrame(`player.goTo('s1')`);
    const after = await watch(3500);
    log.push('back on the still picture: ' + JSON.stringify(after) + ' ' + JSON.stringify(await music()));

    await run(`Studio.store.game.audio.duck = false; Studio.store.commit('structure')`); await wait(600);
    log.push('ducking switched off in the editor: ' + JSON.stringify(await music()));
    await run(`Studio.store.undo()`); await wait(600);
    await inFrame(`player.goTo('s2')`); await wait(2500);
    await inFrame(`player.setMuted(true)`); await wait(1500);
    log.push('clip muted (nothing to duck for): ' + JSON.stringify(await music()));

    // ── Hover and click sounds ──
    await open(hotspotDir);
    await wait(3000);
    const sfx = () => inFrame(`JSON.stringify({ hovering: player.hovering ? decodeURIComponent(player.hovering.src.split('/').pop()) : null,
      playing: Object.keys(player.sfx).filter(f => !player.sfx[f].paused), loaded: Object.keys(player.sfx) })`);
    const over = (name, type) => inFrame(`document.querySelector('.fmv-hotspot[aria-label="${name}"]').dispatchEvent(new MouseEvent('${type}'))`);
    await over('Door', 'mouseenter'); await wait(60);
    log.push('mouse onto Door (project hover sound): ' + await sfx());
    await over('Door', 'mouseleave'); await wait(60);
    log.push('mouse off Door: ' + await sfx());

    await run(`(() => { const hs = Studio.store.scene('office').hotspots; hs[0].hoverMode = 'none';
      Object.assign(hs[2], { clickMode: 'own', clickSound: 'media/click.wav' }); Studio.store.commit('structure'); })()`);
    await wait(600);
    await over('Door', 'mouseenter'); await wait(60);
    log.push('Door set to "no sound", mouse onto it: ' + await sfx());
    await inFrame(`document.querySelector('.fmv-hotspot[aria-label="FileA"]').click()`); await wait(60);
    log.push('FileA given its own click sound, clicked: ' + await sfx());

    await run(`Studio.store.setView('stage', 'office'); Studio.store.selectHotspot(Studio.store.scene('office').hotspots[2].id)`); await wait(500);
    log.push('hotspot form has a Sounds section: ' + await run(`[...document.querySelectorAll('#inspector h3')].map(h => h.textContent).join(' | ')`));
    await run(`Studio.store.setView('map'); Studio.store.select(null)`); await wait(400);
    log.push('project form sections: ' + await run(`[...document.querySelectorAll('#inspector h3')].map(h => h.textContent).join(' | ')`));
    try { fs.writeFileSync(path.join(outDir, 'project-settings.png'), (await wc.capturePage()).toPNG()); } catch (e) { log.push('(no screenshot: ' + e.message + ')'); }
  } catch (e) {
    log.push('FAILED: ' + (e.stack || e));
  }
  fs.writeFileSync(path.join(outDir, 'log.txt'), log.join('\n'));
  app.exit(0);
});
