'use strict';

/**
 * 관리자가 대시보드에서 정한 이름. output/_logs/settings.json 에 둔다.
 *
 * 화면에 보이는 이름만 바꾼다. 사진 폴더는 계속 날짜(2026-08-22)로 저장하므로
 * 이름을 어떻게 바꿔도 사진을 잃어버리지 않는다.
 *
 * {
 *   school: '분당경영고',                    기본 학교
 *   format: '{학교} {월}월 {일}일 ({요일})',  이름 형태
 *   days: { '2026-08-22': { school, name } } 날짜마다 따로 정한 것. name 이 있으면 형태 대신 쓴다
 * }
 */

const fs = require('fs');
const path = require('path');
const { LOG_FOLDER } = require('./event-log');

const DEFAULT_FORMAT = '{학교} {월}월 {일}일 ({요일})';
const MAX_LENGTH = 60;

const settingsPath = (outputDir) => path.join(outputDir, LOG_FOLDER, 'settings.json');

function readSettings(outputDir) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(settingsPath(outputDir), 'utf8')) || {};
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('이름 설정을 읽지 못해 기본값을 씁니다:', err.message);
  }
  return { school: saved.school || '', format: saved.format || DEFAULT_FORMAT, days: saved.days || {} };
}

/** 쓰다가 전원이 꺼져도 설정이 깨지지 않게 옆에 다 쓴 뒤 바꿔치기한다 */
function saveSettings(outputDir, settings) {
  const file = settingsPath(outputDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** 쓸 수 있는 글이면 다듬어 돌려주고, 아니면 null */
function cleanText(value) {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length <= MAX_LENGTH ? text : null;
}

module.exports = { readSettings, saveSettings, cleanText, MAX_LENGTH };
