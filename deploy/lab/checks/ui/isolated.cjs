// Run the upstream browser cases against a disposable candidate, never a real profile.
const {chromium} = require('playwright-core');
const root = 'http://127.0.0.1:18442';

module.exports = async check => {
  const health = await (await fetch(root+'/api/health', {redirect: 'error'})).json();
  if (health.ok !== true || health.mock !== true || health.stt_mock !== true ||
      health.version !== process.env.EXPECTED_VERSION) throw Error('Wrong candidate or non-MOCK');
  const browser = await chromium.launch({
    headless: true, chromiumSandbox: true, args: ['--disable-background-networking','--mute-audio']
  });
  try {
    for (const width of [320, 390, 1280]) {
      await check(browser, root, __dirname, width);
      console.log('PASS width='+width);
    }
  } finally {
    await browser.close();
  }
};
