'use strict';

const REFRESH_MS = 3000;
const LEVELS = { info: '정상', warn: '주의', error: '오류' };
const WEEKDAYS = '일월화수목금토';
/** 관리자는 기호를 볼 일이 없다. 화면에는 늘 완성된 이름으로 보여준다 */
const FORMATS = [
  '{학교} {월}월 {일}일 ({요일})',
  '{월}월 {일}일 {학교}',
  '{학교} {연도}년 {월}월 {일}일',
  '{연도}.{월}.{일} {학교}',
  '{학교}',
];

const $ = (id) => document.getElementById(id);

const state = {
  status: null,
  days: [],
  day: null, // { date, photos, events }
  selected: null, // 보고 있는 날짜. null 이면 오늘을 따라간다
  month: null, // 달력에 펼친 달 '2026-08'. null 이면 보고 있는 날짜의 달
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
  // 다시 그리면 키보드 위치를 잃으므로 같은 단추로 돌려놓는다
  const focused = target.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  target.replaceChildren(...build());
  if (focused) target.querySelector(`[data-key="${focused}"]`)?.focus();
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

/** 날짜에 정한 이름이 있으면 그것을, 없으면 앞으로 쓰기로 한 것을 쓴다 */
function namingOf(date) {
  const { school, format, days } = state.status.settings;
  return { school, format, name: '', ...days[date] };
}

function nameOf(date) {
  const { school, format, name } = namingOf(date);
  return name || formatName(format, date, school);
}

const phoneLabel = (phone) =>
  phone.length < 10 ? phone : `${phone.slice(0, 3)}-${phone.slice(3, -4)}-${phone.slice(-4)}`;
const timeLabel = (iso) => new Date(iso).toLocaleTimeString('en-GB');
const sizeLabel = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)}MB`;
const photoUrl = (date, name) => `/photos/${date}/${name}`;

/* ── 그리기 ─────────────────────────────────────────────── */

function renderStatus() {
  const { booth, secure, address } = state.status;
  let kind = 'on';
  let text = '부스가 켜져 있어요. 아이패드 주소는';
  if (!booth) [kind, text] = ['off', '부스가 꺼져 있어요. 사진은 그대로 볼 수 있습니다.'];
  else if (!secure) [kind, text] = ['bad', '인증서가 없어 아이패드 카메라가 열리지 않아요.'];
  else if (!address) [kind, text] = ['bad', '핫스팟이 꺼져 있어요. 켜야 아이패드가 접속합니다.'];
  showBooth(kind, text, kind === 'on' ? address : '');
}

function showBooth(kind, text, address = '') {
  $('booth').className = `booth ${kind}`;
  // 주소는 옮겨 적어야 하므로 중간에 줄이 바뀌지 않게 따로 둔다
  draw($('booth-text'), [text, address], () => (address ? [text, el('strong', { textContent: address })] : [text]));
}

/** 기록이 있는 달만 오간다. 행사가 없는 달을 하나씩 넘길 필요가 없다 */
function renderCalendar() {
  const { today } = state.status;
  const selected = currentDate();
  const month = state.month || selected.slice(0, 7);
  const months = [...new Set([...state.days.map((day) => day.date), selected].map((date) => date.slice(0, 7)))].sort();
  const position = months.indexOf(month);
  const [year, number] = month.split('-').map(Number);

  $('month').textContent = `${year}년 ${number}월`;
  for (const [id, target] of [['prev-month', months[position - 1]], ['next-month', months[position + 1]]]) {
    $(id).disabled = !target;
    $(id).onclick = () => { state.month = target; renderCalendar(); };
  }

  const inMonth = state.days.filter((day) => day.date.startsWith(month));
  const label = (day) => `${dateLabel(day.date)}, 사진 ${day.photos}장`;

  draw($('calendar'), [month, inMonth, selected, today], () => {
    const blanks = new Date(year, number - 1, 1).getDay();
    const count = new Date(year, number, 0).getDate();
    const cells = Array.from({ length: count }, (_, index) => {
      const date = `${month}-${String(index + 1).padStart(2, '0')}`;
      const day = inMonth.find((item) => item.date === date);
      if (!day) return el('span', { textContent: index + 1 });
      const button = el('button', { type: 'button', textContent: index + 1, title: label(day) });
      button.dataset.key = date;
      button.setAttribute('aria-label', label(day));
      button.classList.toggle('has-photos', day.photos > 0);
      button.classList.toggle('today', date === today);
      if (date === selected) button.setAttribute('aria-current', 'date');
      button.addEventListener('click', () => selectDay(date));
      return button;
    });
    if (blanks) cells[0].style.gridColumnStart = blanks + 1;
    return [...[...WEEKDAYS].map((name) => el('b', { textContent: name })), ...cells];
  });

  draw($('days'), [inMonth, selected, state.status.settings, today], () =>
    inMonth.map((day) => {
      const meta = el('span', { className: 'meta' }, el('span', { textContent: `사진 ${day.photos}장` }));
      if (day.date === today) meta.prepend(el('span', { textContent: '오늘' }));
      if (day.problems) meta.append(el('span', { className: 'flag', textContent: `문제 ${day.problems}건` }));
      if (day.expired) meta.append(el('span', { className: 'flag', textContent: '삭제 필요' }));

      const button = el('button', { type: 'button' }, el('strong', { textContent: nameOf(day.date) }), meta);
      button.dataset.key = day.date;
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
  const counts = day && day.photos
    ? [dateLabel(date), `사진 ${day.photos}장`, `번호 ${day.people}개`, sizeLabel(day.bytes)]
    : [dateLabel(date), '저장된 사진 없음'];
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
  $('photos').hidden = $('search-box').hidden = !photosTab;
  $('logs').hidden = $('problems-label').hidden = photosTab;

  renderStatus();
  renderCalendar();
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
    showBooth('bad', err instanceof TypeError
      ? '서버가 꺼졌어요. 부스-시작.bat 이나 대시보드-열기.bat 을 실행하세요.'
      : err.message);
  }
}

async function refreshForever() {
  await load();
  setTimeout(refreshForever, REFRESH_MS);
}

function selectDay(date) {
  state.selected = date === state.status.today ? null : date;
  state.month = null;
  renderCalendar(); // 고른 날짜를 바로 표시하고, 사진은 불러온 뒤 바꾼다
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

let naming = null; // 이름을 정하는 중인 날짜

$('formats').append(...[...FORMATS, 'custom'].map((format) =>
  el('label', { className: 'format' }, el('input', { type: 'radio', name: 'format', value: format }), el('span'))));
const formatInputs = [...document.querySelectorAll('[name="format"]')];
const chosenFormat = () => formatInputs.find((input) => input.checked).value;

function renderNaming() {
  const school = $('school').value.trim();
  for (const input of formatInputs) {
    input.nextElementSibling.textContent =
      input.value === 'custom' ? '직접 쓰기' : formatName(input.value, naming, school || '학교 이름');
  }
  for (const button of $('schools').children) {
    button.setAttribute('aria-pressed', button.textContent === school);
  }
  const custom = chosenFormat() === 'custom';
  $('custom').hidden = !custom;
  $('custom').required = custom;
  $('future-label').hidden = custom; // 직접 쓴 이름은 그 날짜에만 맞는다
}

$('rename').addEventListener('click', () => {
  if (!state.day) return;
  naming = state.day.date;
  const { school, format, name } = namingOf(naming);
  const { settings } = state.status;

  // 한 번 쓴 학교는 다시 적지 않고 눌러서 고른다
  const schools = [...new Set([settings.school, ...Object.values(settings.days).map((day) => day.school)])].filter(Boolean);
  $('schools').hidden = !schools.length;
  $('schools').replaceChildren(...schools.map((text) => {
    const button = el('button', { type: 'button', textContent: text });
    button.addEventListener('click', () => { $('school').value = text; renderNaming(); });
    return button;
  }));

  $('naming-date').textContent = dateLabel(naming);
  $('school').value = school;
  $('custom').value = name;
  $('future').checked = false;
  const current = name ? 'custom' : format;
  (formatInputs.find((input) => input.value === current) || formatInputs[0]).checked = true;
  renderNaming();
  $('naming').showModal();
});

$('naming-form').addEventListener('input', () => {
  renderNaming();
  if (document.activeElement.value === 'custom') $('custom').focus();
});
$('naming-form').addEventListener('submit', (event) => {
  event.preventDefault();
  run(async () => {
    const custom = chosenFormat() === 'custom';
    await api(`/api/days/${naming}/name`, 'PUT', {
      school: $('school').value,
      format: custom ? namingOf(naming).format : chosenFormat(),
      name: custom ? $('custom').value : '',
      future: !custom && $('future').checked,
    });
    $('naming').close();
    toast('이름을 저장했습니다.');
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
