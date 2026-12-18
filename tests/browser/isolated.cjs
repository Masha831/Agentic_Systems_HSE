// Optional Chrome smoke test. Only synthetic records on a private loopback server.
const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {once} = require('node:events');

async function start(server) {
  let output = '';
  for await (const part of server.stderr.iterator({destroyOnReturn:false})) {
    output += part;
    const root = output.match(/Uvicorn running on (http:\/\/127\.0\.0\.1:\d+)/);
    if (root) return root[1];
  }
  throw Error(output || 'Local test server failed to start');
}

module.exports = async function isolated(check) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pomnu-check-'));
  const rootDir = path.resolve(__dirname, '../..');
  const server = spawn(process.env.PYTHON || '.venv/bin/python', ['-c', `
import wave, sys, uvicorn
with wave.open(sys.argv[1], "wb") as f:
    f.setparams((1, 2, 8000, 0, "NONE", ""))
    f.writeframes(bytes(16000 * 12))
uvicorn.run("backend.app.main:app", host="127.0.0.1", port=0, access_log=False)
`, path.join(tmp, 'silent.wav')], {
    cwd: rootDir,
    env: {...process.env, MOCK:'1', DB_PATH:path.join(tmp,'test.db'), MEDIA_DIR:path.join(tmp,'media')}
  });
  const closed = once(server, 'close');
  let browser;
  try {
    const root = await Promise.race([start(server), closed.then(()=>{throw Error('Server stopped');})]);
    browser = await chromium.launch({channel:'chrome', headless:true, args:['--disable-background-networking','--mute-audio']});
    for (const width of [320,390,1280]) await check(browser,root,tmp,width);
  } finally {
    server.kill();
    await browser?.close();
    await closed;
    fs.rmSync(tmp,{recursive:true,force:true});
  }
};
