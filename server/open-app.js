'use strict';

/**
 * 대시보드를 주소창·탭이 없는 앱 창으로 띄운다.
 *
 * 윈도우에 기본으로 들어 있는 Edge 의 앱 모드를 쓴다. Electron 을 쓰면 노트북마다
 * 100MB 넘게 받아야 하는데, 이 방식은 추가로 받을 것이 없다.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

function findBrowser() {
  if (process.env.DASHBOARD_BROWSER) return process.env.DASHBOARD_BROWSER;

  const roots = [
    process.env['ProgramFiles(x86)'],
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA,
  ].filter(Boolean);
  const apps = [
    ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
    ['Google', 'Chrome', 'Application', 'chrome.exe'],
  ];

  return apps
    .flatMap((app) => roots.map((root) => path.join(root, ...app)))
    .find((file) => fs.existsSync(file));
}

function launch(command, args) {
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', (err) => console.error('대시보드 창을 열지 못했습니다:', err.message));
  child.unref();
}

function openApp(url) {
  const browser = findBrowser();

  if (browser) {
    // 평소 쓰는 브라우저와 섞이지 않게 프로필을 따로 둔다
    const profile = path.join(
      process.env.LOCALAPPDATA || os.tmpdir(),
      'LifeFivePhoto',
      'dashboard-window'
    );
    launch(browser, [
      `--app=${url}`,
      `--user-data-dir=${profile}`,
      '--window-size=1280,860',
      '--no-first-run',
      '--no-default-browser-check',
    ]);
  } else if (process.platform === 'win32') {
    console.log('Edge 와 Chrome 을 찾지 못해 기본 브라우저로 엽니다.');
    launch('explorer.exe', [url]);
  } else {
    console.log(`대시보드 주소: ${url}`);
  }
}

module.exports = { openApp };
