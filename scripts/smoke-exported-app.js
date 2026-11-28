// Smoke test for a game exported as a desktop app: launches it twice through Chrome's debugging
// port and checks it plays, uses its bundled font, saves progress, and offers Continue the second
// time. Expects a game whose start scene has a "Door" hotspot leading to a scene with a "Back" choice.
// Run with plain Node (not Electron):
//   node scripts/smoke-exported-app.js "<path to the exported Game.exe>"
const { spawn } = require('child_process');

const exe = process.argv[2];
const wait = ms => new Promise(r => setTimeout(r, ms));

async function launch() {
  const proc = spawn(exe, ['--remote-debugging-port=9334'], { stdio: 'ignore' });
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    await wait(500);
    try { page = (await (await fetch('http://127.0.0.1:9334/json')).json()).find(t => t.type === 'page'); } catch (e) { /* starting */ }
  }
  if (!page) throw new Error('the game never opened a window');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0;
  const pending = {};
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (pending[m.id]) { pending[m.id](m); delete pending[m.id]; } });
  const evaluate = expression => new Promise(r => {
    const n = ++id;
    pending[n] = m => r(m.result && m.result.result ? m.result.result.value : 'ERROR ' + JSON.stringify(m.error || m.result.exceptionDetails));
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  const close = async () => { ws.close(); proc.kill(); await wait(1500); };
  return { page, evaluate, close };
}

const look = `JSON.stringify({
  title: document.title, scene: player.current, vars: player.vars,
  menu: document.querySelector('.fmv-menu.on') ? [...document.querySelectorAll('.fmv-menu .fmv-choice')].map(b => b.textContent) : null,
  hotspots: document.querySelectorAll('.fmv-hotspot').length, choices: [...document.querySelectorAll('.fmv-choices .fmv-choice')].map(b => b.textContent),
  font: getComputedStyle(document.querySelector('.fmv-stage')).getPropertyValue('--fmv-font'),
  fontLoaded: document.fonts.check('32px Cinzel'),
  desktop: typeof window.fmvDesktop,
  save: localStorage.length ? Object.keys(localStorage).filter(k => k.startsWith('fmv-save')).map(k => JSON.parse(localStorage[k]).scene) : [] })`;

(async () => {
  try {
    // First run: no save yet, so straight into the game
    let g = await launch();
    console.log('page:', g.page.url.split('/resources/')[1]);
    await wait(2500);
    await g.evaluate(`document.fonts.ready`);
    console.log('first run:', await g.evaluate(look));
    await g.evaluate(`document.querySelector('.fmv-hotspot[aria-label="Door"]').click()`);
    await wait(2500);
    console.log('after the door:', await g.evaluate(look));
    await g.evaluate(`player.togglePause()`); await wait(300);
    console.log('Esc (pause menu):', await g.evaluate(`JSON.stringify([...document.querySelectorAll('.fmv-menu .fmv-choice')].map(b => b.textContent))`));
    await g.close();

    // Second run: offered Continue, which puts the player back in that scene with the same variables
    g = await launch();
    await wait(2500);
    console.log('second run:', await g.evaluate(look));
    await g.evaluate(`[...document.querySelectorAll('.fmv-menu .fmv-choice')].find(b => b.textContent === 'Continue').click()`);
    await wait(2500);
    console.log('after Continue:', await g.evaluate(look));
    await g.evaluate(`[...document.querySelectorAll('.fmv-menu .fmv-choice')].length`);
    await g.evaluate(`player.togglePause()`); await wait(200);
    await g.evaluate(`[...document.querySelectorAll('.fmv-menu .fmv-choice')].find(b => b.textContent === 'Quit').click()`);
    await wait(1500);
    let stillUp = true;
    try { await fetch('http://127.0.0.1:9334/json'); } catch (e) { stillUp = false; }
    console.log('Quit from the pause menu closed the game:', !stillUp);
    if (stillUp) await g.close();
  } catch (e) {
    console.log('FAILED:', e.message);
  }
  process.exit(0);
})();
