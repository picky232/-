'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const express = require('express');
const multer = require('multer');
const { defaultOutputDir, todayFolder, localAddresses } = require('./paths');
const { maskPhone, writeEvent } = require('./event-log');
const { startDashboard } = require('./dashboard');
const { openApp } = require('./open-app');

// 포트와 저장 경로는 환경변수로 덮어쓸 수 있다. 테스트가 실제 촬영 결과물을
// 건드리지 않고 별도 임시 폴더에서 돌기 위한 것으로, 평소에는 기본값을 쓴다.
const PORT = Number(process.env.PORT) || 3000;
const DASHBOARD_PORT = Number(process.env.DASHBOARD_PORT) || PORT + 1;
const ROOT_DIR = path.join(__dirname, '..');
const CLIENT_DIR = path.join(ROOT_DIR, 'client');
const OUTPUT_DIR = process.env.OUTPUT_DIR || defaultOutputDir();
const CERT_DIR = process.env.CERT_DIR || path.join(__dirname, 'certs');

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const app = express();

const logEvent = (level, message) => writeEvent(OUTPUT_DIR, level, message);

// 업로드를 메모리로 받은 뒤 직접 파일로 쓴다.
// 저장 파일명이 phone 필드에 의존하는데, multipart 필드 순서는 클라이언트가 보장하지 않으므로
// multer의 diskStorage filename 콜백 시점에 phone이 없을 수 있다.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

app.get('/', (req, res, next) => {
  logEvent('info', `부스 화면 접속: ${clientAddress(req.socket)}`);
  next();
});

app.use(express.static(CLIENT_DIR));

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/upload', upload.single('photo'), (req, res) => {
  const phone = normalizePhone(req.body.phone);

  if (!phone) {
    logEvent('warn', '업로드 거절: 전화번호가 없거나 형식이 다름');
    return res.status(400).json({ success: false, error: '전화번호가 없습니다.' });
  }
  if (!req.file) {
    logEvent('warn', `업로드 거절: 사진 파일 없음 (${maskPhone(phone)})`);
    return res.status(400).json({ success: false, error: '이미지 파일이 없습니다.' });
  }

  try {
    const dateFolder = todayFolder();
    const targetDir = path.join(OUTPUT_DIR, dateFolder);
    fs.mkdirSync(targetDir, { recursive: true });

    const fileName = writeUnique(targetDir, phone, req.file.buffer);

    const savedPath = `${dateFolder}/${fileName}`;
    console.log(`저장 완료: ${savedPath} (${req.file.buffer.length} bytes)`);
    logEvent('info', `사진 저장: ${maskPhone(phone)} (${(req.file.buffer.length / 1024 / 1024).toFixed(1)}MB)`);

    res.json({ success: true, filename: savedPath });
  } catch (err) {
    console.error('저장 실패:', err);
    logEvent('error', `사진 저장 실패: ${maskPhone(phone)} (${err.code || '원인은 서버 창 참고'})`);
    res.status(500).json({ success: false, error: '파일 저장에 실패했습니다.' });
  }
});

// 정적 파일에도 라우트에도 걸리지 않은 화면 요청은 클라이언트가 만들어 둔
// 404 페이지로 응답한다. 그냥 두면 Express 기본 영어 오류 페이지가 나가는데,
// 부스 화면에 그게 뜨면 곤란하다. 상태 코드는 404 그대로 둔다.
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }

  const notFoundPage = path.join(CLIENT_DIR, '404.html');

  if (!fs.existsSync(notFoundPage)) {
    return next();
  }

  res.status(404).sendFile(notFoundPage);
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? '이미지 용량이 너무 큽니다.'
        : '업로드 형식이 올바르지 않습니다.';
    logEvent('warn', `업로드 거절: ${message}`);
    return res.status(400).json({ success: false, error: message });
  }

  console.error('처리 중 오류:', err);
  logEvent('error', `서버 오류: ${err.code || err.message}`);
  res.status(500).json({ success: false, error: '서버 오류가 발생했습니다.' });
});

/**
 * 전화번호에서 숫자만 남기고 형식을 검사한다.
 * 이 값이 그대로 파일명이 되므로, 숫자 외 문자를 허용하면 상위 경로 이동 등
 * 의도하지 않은 위치에 파일이 쓰일 수 있다. 검사를 통과하지 못하면 null.
 */
function normalizePhone(raw) {
  if (typeof raw !== 'string') {
    return null;
  }

  const digits = raw.replace(/\D/g, '');
  return /^\d{9,11}$/.test(digits) ? digits : null;
}

/** 같은 번호로 몇 번까지 다시 찍는 것을 받아줄지 */
const MAX_NAME_TRIES = 1000;

/**
 * 같은 날 같은 번호로 다시 촬영한 경우 기존 파일을 덮어쓰지 않고
 * 01012345678_2.png 형태로 번호를 붙여 저장하고, 쓴 이름을 돌려준다.
 *
 * 이름을 먼저 고르고 나중에 쓰면 그 사이에 다른 쪽이 같은 이름을 채갈 수
 * 있다. 한 프로세스 안에서는 동기 호출이라 끼어들 틈이 없지만, 서버가 두 개
 * 떠서 같은 폴더를 쓰면 실제로 한쪽이 사라진다 — 20건을 동시에 넣어보니
 * 한 건이 덮어써졌고, 서버는 그 건에도 "저장 성공"이라고 답했다.
 *
 * 'wx' 는 파일이 이미 있으면 쓰지 않고 EEXIST 를 던진다. 이름을 고르는 일과
 * 쓰는 일이 한 동작이 되어, 진 쪽은 다음 번호로 다시 시도한다.
 */
function writeUnique(dir, phone, buffer) {
  for (let index = 1; index <= MAX_NAME_TRIES; index += 1) {
    const name = index === 1 ? `${phone}.png` : `${phone}_${index}.png`;
    try {
      fs.writeFileSync(path.join(dir, name), buffer, { flag: 'wx' });
      return name;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }

  throw new Error(`${phone} 로 쓸 이름을 못 찾았습니다 (${MAX_NAME_TRIES}번 시도)`);
}

/**
 * server/certs 폴더에서 mkcert가 만든 인증서 쌍을 찾는다.
 * mkcert는 <이름>.pem / <이름>-key.pem 형태로 파일을 만든다.
 */
function loadCredentials() {
  if (!fs.existsSync(CERT_DIR)) {
    return null;
  }

  const files = fs.readdirSync(CERT_DIR).filter((name) => name.endsWith('.pem'));
  const keyFile = files.find((name) => name.endsWith('-key.pem')) || files.find((name) => name === 'key.pem');
  const certFile = files.find((name) => name !== keyFile && !name.endsWith('-key.pem'));

  if (!keyFile || !certFile) {
    return null;
  }

  return {
    key: fs.readFileSync(path.join(CERT_DIR, keyFile)),
    cert: fs.readFileSync(path.join(CERT_DIR, certFile)),
  };
}

function clientAddress(socket) {
  return (socket.remoteAddress || '알 수 없음').replace(/^::ffff:/, '');
}

/**
 * 아이패드가 인증서를 신뢰하지 않으면 요청이 서버까지 오지 않아 화면만 봐서는
 * 원인을 알 수 없다. 기기가 보내는 거절 신호를 로그로 남긴다.
 * 한 기기가 여러 번 되풀이하므로 1분에 한 번만 적는다.
 */
const certWarnings = new Map();

function logCertificateRejection(err, socket) {
  if (!/UNKNOWN_CA|CERTIFICATE/.test(err.code || '')) return;

  const address = clientAddress(socket);
  if (Date.now() - (certWarnings.get(address) || 0) < 60 * 1000) return;

  certWarnings.set(address, Date.now());
  logEvent('warn', `인증서를 신뢰하지 않는 기기: ${address} — 기기에 CA 인증서를 설치하세요`);
}

function onStarted(protocol) {
  printStartup(protocol);
  logEvent('info', `부스 서버 시작 (${protocol.toUpperCase()}, 포트 ${PORT})`);
  if (protocol === 'http') {
    logEvent('warn', '인증서가 없어 HTTP 로 실행됨 — 아이패드 카메라가 열리지 않습니다');
  }

  startDashboard({
    port: DASHBOARD_PORT,
    boothPort: PORT,
    outputDir: OUTPUT_DIR,
    onReady: (url) => {
      console.log(`대시보드: ${url} (이 노트북에서만 열립니다)`);
      if (process.env.OPEN_DASHBOARD === '1') openApp(url);
    },
  });
}

function printStartup(protocol) {
  console.log('');
  console.log(`분경5컷 서버 실행 중 (${protocol.toUpperCase()}, 포트 ${PORT})`);
  console.log(`저장 위치: ${OUTPUT_DIR}`);
  console.log('아이패드 접속 주소 후보:');

  for (const address of localAddresses()) {
    console.log(`  ${protocol}://${address}:${PORT}`);
  }

  if (protocol === 'http') {
    console.log('');
    console.log('경고: 인증서가 없어 HTTP로 실행되었습니다.');
    console.log('      Safari의 카메라 기능(getUserMedia)은 HTTPS에서만 동작합니다.');
    console.log('      server/certs 폴더에 mkcert 인증서를 넣고 다시 실행하세요.');
  }

  console.log('');
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const credentials = loadCredentials();

if (credentials) {
  https
    .createServer(credentials, app)
    .on('tlsClientError', logCertificateRejection)
    .listen(PORT, () => onStarted('https'));
} else {
  http.createServer(app).listen(PORT, () => onStarted('http'));
}
