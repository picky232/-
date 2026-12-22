'use strict';

/** 부스 서버와 대시보드가 함께 쓰는 위치·날짜 계산 */

const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * 촬영 결과물을 저장할 기본 위치를 정한다.
 *
 * 바탕화면에 둔다 — 행사 중에 운영자가 사진을 찾아 인쇄해야 하는데,
 * 프로젝트 폴더 안쪽까지 들어가는 것보다 바탕화면이 빠르다.
 *
 * 경로를 박아두지 않는 이유는 이 저장소를 다른 사람도 그대로 쓰기 때문이다.
 * OneDrive 백업이 켜져 있으면 바탕화면이 그쪽으로 옮겨가므로 함께 살펴본다.
 */
function defaultOutputDir() {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Desktop'),
    path.join(home, 'OneDrive', 'Desktop'),
    path.join(home, 'OneDrive', '바탕 화면'),
  ];

  const desktop = candidates.find((dir) => fs.existsSync(dir)) || home;

  return path.join(desktop, 'output');
}

function todayFolder(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function localAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((info) => info && info.family === 'IPv4' && !info.internal)
    .map((info) => info.address);
}

module.exports = { defaultOutputDir, todayFolder, localAddresses };
