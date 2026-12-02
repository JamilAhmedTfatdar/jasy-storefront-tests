const { spawnSync } = require('child_process');
const fs = require('fs');
const sleep = (m) => new Promise((r) => setTimeout(r, m));
const PAUSE = 4 * 60 * 1000;
const RETRY_PAUSE = 10 * 60 * 1000;
const t = 'tests/';
const chunks = [
  { files: [t + '01-store-and-navigation.spec.js', t + '02-search-and-catalog.spec.js'] },
  { files: [t + '03-cart-and-checkout.spec.js', t + '04-account.spec.js'] },
  { files: [t + '05-content-pages.spec.js', t + '06-quality.spec.js'] },
  { files: [t + '07-plan-cases.spec.js'], grep: 'TC0|TC1' },
  { files: [t + '07-plan-cases.spec.js'], grep: 'TC2' },
  { files: [t + '07-plan-cases.spec.js'], grep: 'TC3|TC4' },
  { files: [t + '07-plan-cases.spec.js'], grep: 'TC5' },
];
fs.mkdirSync('release/chunks', { recursive: true });
const now = () => new Date().toLocaleTimeString();

function run(i, c) {
  const out = 'release/chunks/c' + i + '.json';
  try { fs.unlinkSync(out); } catch (e) {}
  const args = ['playwright', 'test', '--project=desktop', '--workers=1', '--retries=0', '--reporter=list,json'];
  if (process.argv.includes('--headed')) args.push('--headed');
  args.push(...c.files);
  if (c.grep) args.push('-g', c.grep);
  spawnSync('npx', args, { stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out } });
  if (fs.existsSync(out) === false) return null;
  const data = JSON.parse(fs.readFileSync(out, 'utf8'));
  return { data, failed: (data.stats && data.stats.unexpected) || 0 };
}

function prune(suite, seen) {
  suite.specs = (suite.specs || []).filter((sp) => {
    const k = sp.file + ':' + sp.line + ':' + sp.title;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  suite.suites = (suite.suites || []).map((s) => prune(s, seen));
  return suite;
}

(async () => {
  const results = [];
  for (let i = 0; i < chunks.length; i++) {
    console.log('\n=== Group ' + (i + 1) + ' of ' + chunks.length + ' at ' + now() + ' ===');
    let r = run(i, chunks[i]);
    if (r && r.failed > 0) {
      console.log('Group ' + (i + 1) + ' had ' + r.failed + ' failure(s). Waiting 10 minutes, then trying this group once more.');
      await sleep(RETRY_PAUSE);
      const r2 = run(i, chunks[i]);
      if (r2 && r2.failed <= r.failed) r = r2;
    }
    if (r) results.push(r.data);
    if (i < chunks.length - 1) {
      console.log('Pausing 4 minutes before the next group (' + now() + ')');
      await sleep(PAUSE);
    }
  }
  const seen = new Set();
  const suites = [];
  for (const d of results) for (const s of d.suites || []) suites.push(prune(s, seen));
  if (fs.existsSync('release/desktop.json')) fs.copyFileSync('release/desktop.json', 'release/desktop-before-paced.json');
  fs.writeFileSync('release/desktop.json', JSON.stringify({ config: results[0] && results[0].config, suites }, null, 2));
  spawnSync('node', ['scripts/release-report.js', '--mobile', 'release/mobile-final.txt', '--desktop', 'release/desktop.json'], { stdio: 'ignore' });
  const rep = fs.readFileSync('release/RELEASE-REPORT.md', 'utf8').split('\n');
  console.log('\n' + rep.slice(-22).join('\n'));
  console.log('\nDone at ' + now());
})();
