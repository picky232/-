'use strict';

/**
 * 대시보드 테스트. 부스 서버를 별도 포트와 임시 폴더로 띄워 확인하므로
 * 운영 중인 서버와 실제 사진은 건드리지 않는다.
 *
 * 실행: npm test
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { todayFolder, localAddresses } = require('./paths');
const { KEEP_DAYS } = require('./dashboard');

const PORT = 3446;
const DASHBOARD_PORT = 3447;
const BASE = `http://127.0.0.1:${DASHBOARD_PORT}`;
const PHONE = '01012345678';
const OLD_DATE = '2020-01-02';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lifefivephoto-dashboard-'));
const outputDir = path.join(root, 'output');
let server;

function dashboard(urlPath, { method = 'GET', headers = { 'X-Dashboard': '1' }, host = '127.0.0.1', json } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port: DASHBOARD_PORT, path: urlPath, method, headers: json ? { ...headers, 'Content-Type': 'application/json' } : headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString();
        const isJson = /json/.test(res.headers['content-type'] || '');
        resolve({ status: res.statusCode, headers: res.headers, body: isJson ? JSON.parse(body) : body });
      });
    });
    req.on('error', reject);
    req.end(json && JSON.stringify(json));
  });
}

function upload(phone) {
  const form = new FormData();
  form.append('photo', new Blob(['png'], { type: 'image/png' }), 'photo.png');
  form.append('phone', phone);
  return fetch(`http://127.0.0.1:${PORT}/upload`, { method: 'POST', body: form });
}

function putPhoto(date, name) {
  fs.mkdirSync(path.join(outputDir, date), { recursive: true });
  fs.writeFileSync(path.join(outputDir, date, name), 'png');
}

const names = async () => (await dashboard('/api/status')).body.settings;
const rename = (date, json) => dashboard(`/api/days/${date}/name`, { method: 'PUT', json });

test.before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: {
      ...process.env,
      PORT: String(PORT),
      DASHBOARD_PORT: String(DASHBOARD_PORT),
      OUTPUT_DIR: outputDir,
      CERT_DIR: path.join(root, 'no-certs'), // HTTP 로 띄운다
      OPEN_DASHBOARD: '',
    },
    stdio: 'ignore',
  });

  for (let i = 0; i < 50; i += 1) {
    try {
      await dashboard('/api/status');
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error('대시보드가 시작되지 않았습니다.');
});

test.after(() => {
  server.kill();
  fs.rmSync(root, { recursive: true, force: true });
});

test('부스가 켜진 것과 저장 위치를 알려준다', async () => {
  const { body } = await dashboard('/api/status');
  assert.equal(body.booth, true);
  assert.equal(body.secure, false);
  assert.equal(body.outputDir, outputDir);
});

test('업로드하면 오늘 날짜에 사진과 로그가 나타난다', async () => {
  assert.equal((await upload(PHONE)).status, 200);
  assert.equal((await upload(PHONE)).status, 200);
  assert.equal((await upload('123')).status, 400);

  const today = todayFolder();
  const { body: days } = await dashboard('/api/days');
  const summary = days.find((day) => day.date === today);
  assert.equal(summary.photos, 2);
  assert.equal(summary.people, 1);
  assert.equal(summary.expired, false);

  const { body } = await dashboard(`/api/days/${today}`);
  assert.deepEqual(body.photos.map((photo) => photo.take).sort(), [1, 2]);
  assert.ok(body.events.some((event) => event.level === 'info' && event.message.startsWith('사진 저장')));
  assert.ok(body.events.some((event) => event.level === 'warn' && event.message.startsWith('업로드 거절')));
  assert.equal((await dashboard(`/photos/${today}/${PHONE}.png`)).status, 200);
});

test('로그 파일에 전화번호가 그대로 남지 않는다', () => {
  const log = fs.readFileSync(path.join(outputDir, '_logs', `${todayFolder()}.jsonl`), 'utf8');
  assert.ok(log.includes('010-****-5678'));
  assert.ok(!log.includes(PHONE));
});

test('안내한 보관 기간이 지난 날짜를 표시한다', async () => {
  const daysAgo = (count) => {
    const now = new Date();
    return todayFolder(new Date(now.getFullYear(), now.getMonth(), now.getDate() - count));
  };
  putPhoto(daysAgo(KEEP_DAYS), `${PHONE}.png`);
  putPhoto(daysAgo(KEEP_DAYS + 1), `${PHONE}.png`);

  const { body: days } = await dashboard('/api/days');
  const expired = (date) => days.find((day) => day.date === date).expired;
  assert.equal(expired(daysAgo(KEEP_DAYS)), false);
  assert.equal(expired(daysAgo(KEEP_DAYS + 1)), true);
});

test('사진 한 장만 지운다', async () => {
  const today = todayFolder();
  assert.equal((await dashboard(`/api/days/${today}/photos/${PHONE}_2.png`, { method: 'DELETE' })).status, 200);
  assert.deepEqual(fs.readdirSync(path.join(outputDir, today)), [`${PHONE}.png`]);
});

test('날짜 삭제는 부스 사진만 지우고 다른 파일과 다른 날짜는 남긴다', async () => {
  putPhoto(OLD_DATE, `${PHONE}.png`);
  putPhoto(OLD_DATE, '메모.txt');

  const first = await dashboard(`/api/days/${OLD_DATE}`, { method: 'DELETE' });
  assert.deepEqual(first.body, { success: true, deleted: 1, leftover: 1 });
  assert.deepEqual(fs.readdirSync(path.join(outputDir, OLD_DATE)), ['메모.txt']);
  assert.ok(fs.existsSync(path.join(outputDir, todayFolder(), `${PHONE}.png`)));
});

test('이 날짜만 바꾸면 다른 날짜는 그대로다', async () => {
  putPhoto(OLD_DATE, `${PHONE}.png`);
  const day = { school: '다중', format: '{월}/{일} {학교}', name: '다중 축제' };
  const before = await names();
  assert.equal((await rename(OLD_DATE, { ...day, school: ' 다중 ' })).status, 200);
  assert.deepEqual(await names(), { ...before, days: { ...before.days, [OLD_DATE]: day } });
  assert.ok(fs.existsSync(path.join(outputDir, OLD_DATE, `${PHONE}.png`)));
});

test('앞으로 쓸 이름을 바꿔도 지난 날짜의 이름은 그대로다', async () => {
  const past = '2020-03-04';
  putPhoto(past, `${PHONE}.png`);
  const before = await names();

  await rename(todayFolder(), { school: '나고', format: '{학교} {월}/{일}', name: '', future: true });
  const after = await names();
  assert.equal(after.school, '나고');
  assert.equal(after.format, '{학교} {월}/{일}');
  assert.deepEqual(after.days[past], { school: before.school, format: before.format, name: '' });
  assert.deepEqual(after.days[OLD_DATE], before.days[OLD_DATE]);
});

test('너무 길거나 빈 이름 모양은 거절한다', async () => {
  assert.equal((await rename(OLD_DATE, { school: '가', format: ' ', name: '' })).status, 400);
  assert.equal((await rename(OLD_DATE, { school: '가'.repeat(61), format: '{학교}', name: '' })).status, 400);
});

test('날짜를 지우면 정해 둔 이름도 지워진다', async () => {
  await dashboard(`/api/days/${OLD_DATE}`, { method: 'DELETE' });
  assert.equal((await names()).days[OLD_DATE], undefined);
});

test('폴더 밖을 가리키는 요청은 거절한다', async () => {
  const secret = path.join(root, 'secret.png');
  fs.writeFileSync(secret, 'secret');

  for (const [urlPath, method] of [
    ['/api/days/..', 'DELETE'],
    ['/api/days/%2e%2e%2f', 'DELETE'],
    [`/api/days/${OLD_DATE}/photos/..%2F..%2Fsecret.png`, 'DELETE'],
    [`/photos/${OLD_DATE}/..%2F..%2Fsecret.png`, 'GET'],
  ]) {
    const { status } = await dashboard(urlPath, { method });
    assert.ok(status === 400 || status === 404, `${method} ${urlPath} → ${status}`);
  }
  assert.ok(fs.existsSync(secret));
});

test('다른 웹사이트를 거친 접근은 막는다', async () => {
  const today = todayFolder();
  assert.equal((await dashboard('/api/days', { headers: { Host: 'evil.example' } })).status, 403);
  assert.equal((await dashboard(`/api/days/${today}`, { method: 'DELETE', headers: {} })).status, 403);
  assert.ok(fs.existsSync(path.join(outputDir, today, `${PHONE}.png`)));
});

test('핫스팟 쪽 주소로는 대시보드에 접속할 수 없다', async (t) => {
  const [address] = localAddresses();
  if (!address) return t.skip('네트워크 주소가 없음');
  await assert.rejects(dashboard('/api/days', { host: address }), { code: 'ECONNREFUSED' });
  // 부스 포트로도 대시보드 내용이 나오면 안 된다
  const res = await fetch(`http://127.0.0.1:${PORT}/api/days`);
  assert.equal(res.status, 404);
});
