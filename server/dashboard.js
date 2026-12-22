'use strict';

/**
 * 운영자용 대시보드. 날짜별 사진과 로그를 보고 지운다.
 *
 * 부스 서버(3000번)와 포트를 나눈 이유는 손님 전화번호와 얼굴이 그대로 보이기
 * 때문이다. 127.0.0.1 에만 열어서 핫스팟에 붙은 기기에서는 접속할 수 없다.
 *
 * 부스 서버가 함께 띄우지만, 행사 뒤에 사진만 정리할 때는 혼자서도 뜬다:
 *   node dashboard.js
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const express = require('express');
const { spawn } = require('child_process');
const { defaultOutputDir, todayFolder, localAddresses } = require('./paths');
const { LOG_FOLDER, logPath, maskPhone, readEvents, writeEvent } = require('./event-log');
const { readSettings, saveSettings, cleanText, MAX_LENGTH } = require('./settings');
const { openApp } = require('./open-app');

const HOST = '127.0.0.1';
const PAGE_DIR = path.join(__dirname, 'dashboard');
const BRAND_DIR = path.join(__dirname, '..', 'client', 'brand');

/** 동의 문구(client-src/src/lib/privacy.ts 의 PHOTO_KEEP_DAYS)와 같아야 한다 */
const KEEP_DAYS = 7;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PHOTO_PATTERN = /^(\d{9,11})(?:_(\d+))?\.png$/;

const RETRY_MS = 5000;

function isExpired(date) {
  const [year, month, day] = date.split('-').map(Number);
  return todayFolder(new Date(year, month - 1, day + KEEP_DAYS)) < todayFolder();
}

async function listNames(dir) {
  try {
    return await fs.promises.readdir(dir);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return [];
    throw err;
  }
}

async function listPhotos(outputDir, date) {
  const dir = path.join(outputDir, date);
  const names = (await listNames(dir)).filter((name) => PHOTO_PATTERN.test(name));

  const photos = await Promise.all(
    names.map(async (name) => {
      const [, phone, take] = name.match(PHOTO_PATTERN);
      try {
        const stat = await fs.promises.stat(path.join(dir, name));
        return { name, phone, take: Number(take || 1), bytes: stat.size, savedAt: stat.mtime.toISOString() };
      } catch (err) {
        if (err.code === 'ENOENT') return null; // 목록을 읽는 사이 지워졌다
        throw err;
      }
    })
  );

  return photos.filter(Boolean).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

async function listDays(outputDir) {
  const folders = await listNames(outputDir);
  const logs = (await listNames(path.join(outputDir, LOG_FOLDER)))
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => name.slice(0, -'.jsonl'.length));
  const dates = [...new Set([...folders, ...logs, todayFolder()])]
    .filter((name) => DATE_PATTERN.test(name))
    .sort()
    .reverse();

  return Promise.all(
    dates.map(async (date) => {
      const [photos, events] = await Promise.all([
        listPhotos(outputDir, date),
        readEvents(outputDir, date),
      ]);
      return {
        date,
        photos: photos.length,
        people: new Set(photos.map((photo) => photo.phone)).size,
        bytes: photos.reduce((sum, photo) => sum + photo.bytes, 0),
        problems: events.filter((event) => event.level !== 'info').length,
        expired: photos.length > 0 && isExpired(date),
      };
    })
  );
}

/** 부스 서버가 떠 있는지 물어보고, 떠 있으면 https/http 중 무엇인지 돌려준다 */
async function probeBooth(port) {
  const ask = (client, protocol) =>
    new Promise((resolve) => {
      const req = client.get(
        // 자기 노트북 안에서 살아 있는지만 보므로 인증서는 검사하지 않는다
        { host: HOST, port, path: '/health', timeout: 1500, rejectUnauthorized: false, agent: false },
        (res) => {
          res.resume();
          resolve(res.statusCode === 200 ? protocol : null);
        }
      );
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(null));
    });

  return (await ask(https, 'https')) || ask(http, 'http');
}

function createApp({ port, outputDir, boothPort }) {
  const app = express();
  app.disable('x-powered-by');

  // 다른 웹사이트가 이 노트북의 브라우저를 거쳐 사진을 읽거나 지우지 못하게 한다.
  // 주소 이름을 속이는 접근은 Host 로, 남의 페이지가 보내는 요청은 전용 헤더로 거른다.
  const hosts = new Set([`${HOST}:${port}`, `localhost:${port}`]);
  app.use((req, res, next) => {
    if (!hosts.has(req.headers.host)) {
      return res.status(403).json({ error: '허용되지 않은 접근입니다.' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-dashboard'] !== '1') {
      return res.status(403).json({ error: '허용되지 않은 접근입니다.' });
    }
    res.set({
      'Cache-Control': 'no-store', // 지운 사진이 브라우저 캐시에 남지 않게
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    next();
  });

  app.param('date', (req, res, next, date) =>
    DATE_PATTERN.test(date) ? next() : res.status(400).json({ error: '날짜 형식이 올바르지 않습니다.' })
  );
  app.param('name', (req, res, next, name) =>
    PHOTO_PATTERN.test(name) ? next() : res.status(400).json({ error: '파일 이름이 올바르지 않습니다.' })
  );

  app.use(express.static(PAGE_DIR, { cacheControl: false }));
  app.use('/brand', express.static(BRAND_DIR, { cacheControl: false }));
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/status', async (req, res) => {
    const protocol = await probeBooth(boothPort);
    const hotspot = localAddresses().find((ip) => /^192\.168\.13[78]\./.test(ip));
    res.json({
      app: 'lifefivephoto-dashboard',
      booth: Boolean(protocol),
      secure: protocol === 'https',
      address: protocol && hotspot ? `${protocol}://${hotspot}:${boothPort}` : null,
      outputDir,
      today: todayFolder(),
      keepDays: KEEP_DAYS,
      settings: readSettings(outputDir),
    });
  });

  app.get('/api/days', async (req, res) => res.json(await listDays(outputDir)));

  app.get('/api/days/:date', async (req, res) => {
    const { date } = req.params;
    const [photos, events] = await Promise.all([
      listPhotos(outputDir, date),
      readEvents(outputDir, date),
    ]);
    res.json({ date, photos, events: events.reverse() });
  });

  const tooLong = { error: `이름은 ${MAX_LENGTH}자까지 쓸 수 있습니다.` };

  // 학교를 바꿔도 지난 행사 이름까지 바뀌면 안 된다. 원할 때만 함께 바꾼다.
  app.put('/api/settings', async (req, res) => {
    const { school: rawSchool, format: rawFormat, applyToPast } = req.body || {};
    const school = cleanText(rawSchool);
    const format = cleanText(rawFormat);
    if (school === null || format === null) return res.status(400).json(tooLong);
    if (!format) return res.status(400).json({ error: '이름 형태를 입력하세요.' });

    const pastDates = (await listDays(outputDir))
      .map((day) => day.date)
      .filter((date) => date < todayFolder());
    const settings = readSettings(outputDir);

    for (const date of pastDates) {
      const day = settings.days[date] || {};
      if (applyToPast === true) settings.days[date] = { ...day, school };
      else if (day.school === undefined) settings.days[date] = { ...day, school: settings.school };
    }

    saveSettings(outputDir, { ...settings, school, format });
    res.json({ success: true });
  });

  app.put('/api/days/:date/name', (req, res) => {
    const school = cleanText(req.body?.school);
    const name = cleanText(req.body?.name);
    if (school === null || name === null) return res.status(400).json(tooLong);

    const settings = readSettings(outputDir);
    settings.days[req.params.date] = { school, name };
    saveSettings(outputDir, settings);
    res.json({ success: true });
  });

  app.get('/photos/:date/:name', (req, res, next) => {
    res.sendFile(req.params.name, { root: path.join(outputDir, req.params.date), cacheControl: false }, (err) => {
      if (!err || res.headersSent) return;
      if (err.statusCode === 404) res.status(404).end();
      else next(err);
    });
  });

  app.delete('/api/days/:date/photos/:name', async (req, res) => {
    const { date, name } = req.params;
    await fs.promises.rm(path.join(outputDir, date, name), { force: true });
    writeEvent(outputDir, 'info', `사진 삭제: ${date} ${maskPhone(name.match(PHOTO_PATTERN)[1])}`);
    res.json({ success: true });
  });

  // 부스가 저장한 사진과 로그만 지운다. 운영자가 직접 넣어둔 파일은 남기고 알려준다.
  app.delete('/api/days/:date', async (req, res) => {
    const { date } = req.params;
    const dir = path.join(outputDir, date);
    const photos = await listPhotos(outputDir, date);

    for (const photo of photos) {
      await fs.promises.rm(path.join(dir, photo.name), { force: true });
    }
    await fs.promises.rm(logPath(outputDir, date), { force: true });

    const leftover = (await listNames(dir)).length;
    if (leftover === 0) {
      await fs.promises.rmdir(dir).catch(() => {}); // 탐색기가 열고 있으면 빈 폴더만 남는다
    }

    if (date !== todayFolder()) {
      const settings = readSettings(outputDir);
      if (settings.days[date]) {
        delete settings.days[date];
        saveSettings(outputDir, settings);
      }
    }

    writeEvent(outputDir, 'info', `날짜 전체 삭제: ${date} (사진 ${photos.length}장)`);
    res.json({ success: true, deleted: photos.length, leftover });
  });

  app.post('/api/days/:date/open', (req, res) => {
    const dir = path.join(outputDir, req.params.date);
    const target = fs.existsSync(dir) ? dir : outputDir;
    const command = process.platform === 'win32' ? 'explorer.exe' : 'xdg-open';
    const child = spawn(command, [target], { detached: true, stdio: 'ignore' });
    child.on('error', () => res.status(500).json({ error: '폴더를 열지 못했습니다.' }));
    child.on('spawn', () => {
      child.unref();
      res.json({ success: true });
    });
  });

  app.use((req, res) => res.status(404).json({ error: '없는 주소입니다.' }));

  app.use((err, req, res, next) => {
    if (err.status === 400 || err.status === 413) {
      return res.status(err.status).json({ error: '요청 형식이 올바르지 않습니다.' });
    }
    console.error('대시보드 오류:', err);
    if (res.headersSent) return next(err);
    // 윈도우에서 사진 뷰어나 인쇄 창이 파일을 쥐고 있으면 지워지지 않는다
    const locked = err.code === 'EBUSY' || err.code === 'EPERM';
    res.status(500).json({
      error: locked
        ? '다른 프로그램이 사진을 열고 있습니다. 닫고 다시 시도하세요.'
        : '처리 중 오류가 났습니다.',
    });
  });

  return app;
}

/**
 * 대시보드가 실패해도 부스는 계속 돌아야 하므로 여기서는 던지지 않는다.
 * 대시보드만 따로 켜 둔 상태에서 부스를 시작하면 포트가 겹치는데, 그쪽이 같은
 * 폴더를 보여주고 있으므로 그대로 두고, 닫히면 이어받는다.
 */
function startDashboard({ port, outputDir, boothPort, onReady = () => {} }) {
  const app = createApp({ port, outputDir, boothPort });
  const server = http.createServer(app);
  let announced = false;

  const announce = () => {
    if (announced) return;
    announced = true;
    onReady(`http://${HOST}:${port}/`);
  };

  server.on('listening', announce);
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      announce();
      setTimeout(() => server.listen(port, HOST), RETRY_MS).unref();
    } else {
      console.error('대시보드를 열지 못했습니다:', err.message);
    }
  });
  server.listen(port, HOST);

  return server;
}

/** 창을 닫으면 요청이 끊긴다. 숨겨진 채로 계속 남지 않게 스스로 끝낸다. */
const IDLE_EXIT_MS = 5 * 60 * 1000;

if (require.main === module) {
  const boothPort = Number(process.env.PORT) || 3000;
  const port = Number(process.env.DASHBOARD_PORT) || boothPort + 1;
  const server = startDashboard({
    port,
    boothPort,
    outputDir: process.env.OUTPUT_DIR || defaultOutputDir(),
    onReady: openApp,
  });

  let lastRequest = Date.now();
  server.on('request', () => {
    lastRequest = Date.now();
  });
  setInterval(() => {
    if (Date.now() - lastRequest > IDLE_EXIT_MS) process.exit(0);
  }, 30 * 1000);
}

module.exports = { startDashboard, KEEP_DAYS };
