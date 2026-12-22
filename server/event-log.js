'use strict';

/**
 * 날짜별 운영 로그. output/_logs/2026-08-22.jsonl 에 한 줄에 한 건씩 쌓는다.
 *
 * 전화번호는 가운데를 가려서 적는다. 사진을 지웠는데 로그에 번호가 남으면
 * "번호와 사진을 모두 삭제한다"는 동의 문구를 어기게 되기 때문이다.
 */

const fs = require('fs');
const path = require('path');
const { todayFolder } = require('./paths');

const LOG_FOLDER = '_logs';

function logPath(outputDir, date) {
  return path.join(outputDir, LOG_FOLDER, `${date}.jsonl`);
}

function maskPhone(phone) {
  return `${phone.slice(0, 3)}-****-${phone.slice(-4)}`;
}

/**
 * @param {'info'|'warn'|'error'} level
 * 로그를 못 써도 던지지 않는다. 로그 때문에 손님 사진 저장이 실패하면 안 된다.
 */
function writeEvent(outputDir, level, message) {
  try {
    const now = new Date();
    const file = logPath(outputDir, todayFolder(now));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify({ time: now.toISOString(), level, message })}\n`);
  } catch (err) {
    console.error('로그 기록 실패:', err.message);
  }
}

async function readEvents(outputDir, date) {
  let text;
  try {
    text = await fs.promises.readFile(logPath(outputDir, date), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }

  return text.split('\n').flatMap((line) => {
    if (!line) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      return []; // 전원이 꺼지며 반쯤 써진 줄은 건너뛴다
    }
  });
}

module.exports = { LOG_FOLDER, logPath, maskPhone, writeEvent, readEvents };
