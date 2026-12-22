'use strict';

const REFRESH_MS = 3000;
const LEVELS = { info: '정상', warn: '주의', error: '오류' };
const WEEKDAYS = '일월화수목금토';
const TOKENS = ['학교', '연도', '월', '일', '요일'];
const PRESETS = [
  '{학교} {월}월 {일}일 ({요일})',
  '{월}월 {일}일 {학교}',
  '{연도}.{월}.{일} {학교}',
  '{학교} {연도}년 {월}월 {일}일',
];

const $ = (id) => document.getElementById(id);

const state = {
  status: null,
  days: [],
  day: null, // { date, photos, events }
  selected: null, // 보고 있는 날짜. null 이면 오늘을 따라간다
  tab: 'photos',
};

/** 화면에 이미 그려진 내용. 바뀐 것이 없으면 다시 그리지 않아 스크롤과 사진이 깜빡이지 않는다 */
const drawn = new Map();

async function api(path, method = 'GET', data) {
  const headers = { 'X-Dashboard': '1' };
  if (data) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: data && JSON.stringify(data) });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || '처리하지 못했습니다.');
  return body;
}

/** 화면에 넣는 글은 모두 textContent 로 들어간다 */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function draw(target, data, build) {
  const key = JSON.stringify(data);
  if (drawn.get(target) === key) return;
  drawn.set(target, key);
  target.replaceChildren(...build());
}

const currentDate = () => state.selected || state.status.today;

function dateParts(date) {
  const [year, month, day] = date.split('-').map(Number);
  return { 연도: year, 월: month, 일: day, 요일: WEEKDAYS[new Date(year, month - 1, day).getDay()] };
}

function dateLabel(date) {
  const { 연도, 월, 일, 요일 } = dateParts(date);
  return `${연도}년 ${월}월 ${일}일 (${요일})`;
}

function formatName(format, date, school) {
  const parts = { ...dateParts(date), 학교: school.trim() };
  const name = format.replace(/\{(.+?)\}/g, (token, key) => (key in parts ? parts[key] : token));
  return name.replace(/\s+/g, ' ').trim() || dateLabel(date);
}

/** 날짜에 따로 정한 학교가 있으면 그것을, 없으면 기본 학교를 쓴다 */
function schoolOf(date) {
  const { school, days } = state.status.settings;
  return days[date]?.school ?? school;
}

function nameOf(date) {
  const { format, days } = state.status.settings;
  return days[date]?.name || formatName(format, date, schoolOf(date));
}

const phoneLabel = (phone) =>
  phone.length < 10 ? phone : `${phone.slice(0, 3)}-${phone.slice(3, -4)}-${phone.slice(-4)}`;
const timeLabel = (iso) => new Date(iso).toLocaleTimeString('en-GB');
const sizeLabel = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)}MB`;
const photoUrl = (date, name) => `/photos/${date}/${name}`;

/* ── 그리기 ─────────────────────────────────────────────── */

function renderStatus() {
  const { booth, secure, address } = state.status;
  const node = $('booth');
  node.className = `booth ${booth ? (secure ? 'on' : 'bad') : ''}`;
  if (!booth) node.textContent = '부스가 꺼져 있습니다';
  else if (!secure) node.textContent = '인증서가 없어 카메라가 열리지 않습니다';
  else node.textContent = address ? `부스가 켜져 있어요. 아이패드에서 ${address} 로 접속하세요` : '부스는 켜져 있지만 핫스팟이 꺼져 있습니다';
}

function renderDays() {
  const selected = currentDate();
  const { settings, today } = state.status;

  draw($('days'), [state.days, selected, settings, today], () =>
    state.days.map((day) => {
      const [, month, date] = day.date.split('-').map(Number);
      const meta = el('span', { className: 'meta' },
        el('span', { textContent: day.date === today ? '오늘' : `${month}/${date}` }),
        el('span', { textContent: `사진 ${day.photos}장` }));
      if (day.problems) meta.append(el('span', { className: 'flag', textContent: `문제 ${day.problems}건` }));
      if (day.expired) meta.append(el('span', { className: 'flag', textContent: '삭제 필요' }));

      const button = el('button', { type: 'button' }, el('strong', { textContent: nameOf(day.date) }), meta);
      if (day.date === selected) button.setAttribute('aria-current', 'date');
      button.addEventListener('click', () => selectDay(day.date));
      return el('li', {}, button);
    })
  );
}

function renderHead() {
  const { date } = state.day;
  const day = state.days.find((item) => item.date === date);
  $('title').textContent = nameOf(date);
  $('date').textContent = dateLabel(date);
  const counts = day && day.photos
    ? [`사진 ${day.photos}장`, `번호 ${day.people}개`, sizeLabel(day.bytes)]
    : ['저장된 사진 없음'];
  draw($('summary'), counts, () => counts.map((text) => el('span', { textContent: text })));
  $('delete-day').disabled = !day || (!day.photos && !state.day.events.length);
  $('expired').hidden = !day || !day.expired;
  $('expired').textContent =
    `촬영한 지 ${state.status.keepDays}일이 지났습니다. 이용자에게 안내한 기간이 지났으니 사진을 삭제하세요.`;
}

function emptyMessage(image, text) {
  return [el('p', { className: 'empty' }, el('img', { src: `/brand/${image}.png`, alt: '' }), text)];
}

function renderPhotos() {
  const query = $('search').value.replace(/\D/g, '');
  const { date, photos } = state.day;
  const shown = photos.filter((photo) => photo.phone.includes(query));

  draw($('photos'), [date, shown, photos.length], () => {
    if (!shown.length) {
      const text = photos.length ? '이 번호로 저장된 사진이 없습니다.' : '이 날짜에 저장된 사진이 없습니다.';
      return emptyMessage(photos.length ? 'dept-smart' : 'dept-hotel', text);
    }
    return [el('div', { className: 'grid' }, ...shown.map((photo) => {
      const info = el('small', {}, el('span', { textContent: timeLabel(photo.savedAt) }));
      if (photo.take > 1) info.append(el('span', { textContent: `${photo.take}번째 촬영` }));
      const button = el('button', { type: 'button', className: 'photo' },
        el('img', { loading: 'lazy', alt: '', src: photoUrl(date, photo.name) }),
        el('strong', { textContent: phoneLabel(photo.phone) }),
        info);
      button.addEventListener('click', () => openViewer(date, photo));
      return button;
    }))];
  });
}

function renderLogs() {
  const onlyProblems = $('problems').checked;
  const { date, events } = state.day;
  const shown = events.filter((event) => !onlyProblems || event.level !== 'info');

  draw($('logs'), [date, shown], () => {
    if (!shown.length) {
      const text = onlyProblems ? '문제가 기록되지 않았습니다.' : '이 날짜에 남은 로그가 없습니다.';
      return emptyMessage('dept-it', text);
    }
    return [el('div', { className: 'log' }, el('table', {}, el('tbody', {}, ...shown.map((event) =>
      el('tr', { className: event.level },
        el('td', { className: 'time', textContent: timeLabel(event.time) }),
        el('td', { className: 'level', textContent: LEVELS[event.level] || event.level }),
        el('td', { textContent: event.message }))))))];
  });
}

function render() {
  const photosTab = state.tab === 'photos';
  $('tab-photos').setAttribute('aria-selected', photosTab);
  $('tab-logs').setAttribute('aria-selected', !photosTab);
  $('photos').hidden = $('search').hidden = !photosTab;
  $('logs').hidden = $('problems-label').hidden = photosTab;

  renderStatus();
  renderDays();
  renderHead();
  renderPhotos();
  renderLogs();
}

/* ── 불러오기 ───────────────────────────────────────────── */

/** 날짜를 바꾸는 사이 늦게 도착한 옛 응답이 새 화면을 덮지 않게 한다 */
let loadId = 0;

async function load() {
  const id = (loadId += 1);
  try {
    const status = await api('/api/status');
    const date = state.selected || status.today;
    const [days, day] = await Promise.all([api('/api/days'), api(`/api/days/${date}`)]);
    if (id !== loadId) return;
    Object.assign(state, { status, days, day });
    render();
  } catch (err) {
    if (id !== loadId) return;
    $('booth').className = 'booth bad';
    $('booth').textContent = err instanceof TypeError
      ? '서버가 꺼졌습니다. 부스-시작.bat 이나 대시보드-열기.bat 을 실행하세요'
      : err.message;
  }
}

async function refreshForever() {
  await load();
  setTimeout(refreshForever, REFRESH_MS);
}

function selectDay(date) {
  state.selected = date === state.status.today ? null : date;
  load();
}

/* ── 조작 ───────────────────────────────────────────────── */

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  // 열려 있는 창보다 위에 뜨도록 껐다 켠다
  $('toast').hidePopover();
  $('toast').showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidePopover(); }, 5000);
}

async function run(action) {
  try {
    await action();
  } catch (err) {
    toast(err instanceof TypeError ? '서버에 연결할 수 없습니다.' : err.message);
  }
}

function confirmDelete(title, text) {
  const dialog = $('confirm');
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'yes'), { once: true });
  });
}

let viewing = null;
function openViewer(date, photo) {
  viewing = { date, photo };
  $('viewer-image').src = photoUrl(date, photo.name);
  $('viewer-image').alt = `${phoneLabel(photo.phone)} 사진`;
  $('viewer-phone').textContent = phoneLabel(photo.phone);
  $('viewer-info').textContent = `${timeLabel(photo.savedAt)}\n${sizeLabel(photo.bytes)}\n${photo.name}`;
  $('viewer').showModal();
}

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
$('confirm-yes').addEventListener('click', () => $('confirm').close('yes'));

$('viewer-delete').addEventListener('click', () => run(async () => {
  const { date, photo } = viewing;
  if (!(await confirmDelete('사진을 삭제할까요?', `${phoneLabel(photo.phone)} 사진이 노트북에서 지워집니다. 되돌릴 수 없습니다.`))) return;
  await api(`/api/days/${date}/photos/${photo.name}`, 'DELETE');
  $('viewer').close();
  toast('사진을 삭제했습니다.');
  await load();
}));

$('delete-day').addEventListener('click', () => run(async () => {
  const { date, photos } = state.day;
  if (!(await confirmDelete(`${nameOf(date)} 기록을 삭제할까요?`, `${dateLabel(date)}에 저장한 사진 ${photos.length}장과 이 날짜의 로그가 노트북에서 지워집니다. 되돌릴 수 없습니다.`))) return;
  const result = await api(`/api/days/${date}`, 'DELETE');
  toast(result.leftover
    ? `사진 ${result.deleted}장을 삭제했습니다. 직접 넣은 파일 ${result.leftover}개는 폴더에 남아 있습니다.`
    : `사진 ${result.deleted}장을 삭제했습니다.`);
  await load();
}));

$('open-folder').addEventListener('click', () => run(() => api(`/api/days/${state.day.date}/open`, 'POST')));

/* ── 이름 정하기 ────────────────────────────────────────── */

let renaming = null;

function previewDayName() {
  $('day-preview').textContent = $('day-name').value.trim()
    || formatName(state.status.settings.format, renaming, $('day-school').value);
}

$('rename').addEventListener('click', () => {
  if (!state.day) return;
  renaming = state.day.date;
  $('rename-date').textContent = dateLabel(renaming);
  $('day-school').value = schoolOf(renaming);
  $('day-name').value = state.status.settings.days[renaming]?.name || '';
  previewDayName();
  $('rename-dialog').showModal();
});

$('rename-form').addEventListener('input', previewDayName);
$('rename-form').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    await api(`/api/days/${renaming}/name`, 'PUT', { school: $('day-school').value, name: $('day-name').value });
    $('rename-dialog').close();
    toast('이름을 저장했습니다.');
    await load();
  });
});

function previewFormat() {
  const { today } = state.status;
  const school = $('school').value;
  $('format-preview').textContent = formatName($('format').value, today, school);
  for (const input of document.querySelectorAll('.preset input')) {
    input.checked = input.value === $('format').value;
    input.nextElementSibling.textContent = formatName(input.value, today, school.trim() || '학교 이름');
  }
}

$('presets').append(...PRESETS.map((format) => {
  const input = el('input', { type: 'radio', name: 'preset', value: format });
  input.addEventListener('change', () => { $('format').value = format; });
  return el('label', { className: 'preset' }, input, el('span'));
}));

$('tokens').append(...TOKENS.map((token) => {
  const button = el('button', { type: 'button', textContent: `${token} 넣기` });
  button.addEventListener('click', () => {
    const field = $('format');
    field.setRangeText(`{${token}}`, field.selectionStart, field.selectionEnd, 'end');
    field.focus();
    previewFormat();
  });
  return button;
}));

$('open-settings').addEventListener('click', () => {
  if (!state.status) return;
  $('school').value = state.status.settings.school;
  $('format').value = state.status.settings.format;
  $('apply-past').checked = false;
  previewFormat();
  $('settings-dialog').showModal();
});

$('settings-form').addEventListener('input', previewFormat);
$('settings-form').addEventListener('change', previewFormat);
$('settings-form').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    await api('/api/settings', 'PUT', {
      school: $('school').value,
      format: $('format').value,
      applyToPast: $('apply-past').checked,
    });
    $('settings-dialog').close();
    toast('이름 형태를 저장했습니다.');
    await load();
  });
});

for (const tab of ['photos', 'logs']) {
  $(`tab-${tab}`).addEventListener('click', () => {
    state.tab = tab;
    if (state.day) render();
  });
}
$('search').addEventListener('input', () => state.day && renderPhotos());
$('problems').addEventListener('change', () => state.day && renderLogs());

refreshForever();
