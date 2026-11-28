/**
 * Downloads the fonts the choice buttons can use into runtime/fonts/, so games don't need
 * the internet to show them. Only needs running again if the font list changes:
 *   node scripts/fetch-fonts.js
 *
 * For each font this writes <key>.css (the @font-face rules, pointing at local files),
 * the .woff2 files (Latin and Latin Extended only, which covers English and most European
 * languages), and its licence (all are under the SIL Open Font License, which allows this).
 */
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'runtime', 'fonts');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

// key → [Google Fonts family query, folder in github.com/google/fonts/tree/main/ofl]
const FONTS = {
  cinzel:        ['Cinzel:wght@500;700', 'cinzel'],
  playfair:      ['Playfair+Display', 'playfairdisplay'],
  inter:         ['Inter:wght@400;600', 'inter'],
  limelight:     ['Limelight', 'limelight'],
  notable:       ['Notable', 'notable'],
  vt323:         ['VT323', 'vt323'],
  'press-start': ['Press+Start+2P', 'pressstart2p'],
};

async function get(url, binary) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return binary ? Buffer.from(await res.arrayBuffer()) : res.text();
}

(async () => {
  fs.mkdirSync(path.join(OUT, 'licenses'), { recursive: true });
  for (const [key, [query, ofl]] of Object.entries(FONTS)) {
    const css = await get(`https://fonts.googleapis.com/css2?family=${query}&display=swap`);
    const blocks = [...css.matchAll(/\/\* ([\w-]+) \*\/\s*(@font-face \{[^}]+\})/g)]
      .filter(([, subset]) => subset === 'latin' || subset === 'latin-ext');
    let local = '';
    for (const [, subset, block] of blocks) {
      const weight = (/font-weight: (\d+)/.exec(block) || [])[1] || '400';
      const url = /url\((https:[^)]+)\)/.exec(block)[1];
      const file = `${key}-${weight}-${subset}.woff2`;
      fs.writeFileSync(path.join(OUT, file), await get(url, true));
      local += `/* ${subset} */\n` + block.replace(url, file) + '\n';
    }
    fs.writeFileSync(path.join(OUT, `${key}.css`), local);
    const licence = await get(`https://raw.githubusercontent.com/google/fonts/main/ofl/${ofl}/OFL.txt`);
    fs.writeFileSync(path.join(OUT, 'licenses', `${key}.txt`), licence);
    console.log(key, blocks.length, 'files');
  }
})().catch(e => { console.error(e); process.exit(1); });
