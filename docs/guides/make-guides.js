'use strict';

/**
 * 행사장에 붙이거나 들고 다닐 A4 안내문을 뽑는다.
 *
 * 내용은 README 의 절차를 그대로 옮긴 것이다. 문서를 고치면 여기도 같이 고쳐야
 * 한다 — 종이는 한번 뽑으면 저절로 안 바뀌므로 날짜를 찍어 어느 판인지 남긴다.
 *
 *   node docs/guides/make-guides.js [내보낼 폴더] [찍을 날짜 YYYY-MM-DD]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CHROME_DIRS = [
  process.env.PROGRAMFILES,
  process.env['PROGRAMFILES(X86)'],
  process.env.LOCALAPPDATA,
].filter(Boolean);

const FONT = fs.readFileSync(
  path.join(ROOT, 'server', 'dashboard', 'fonts', 'PretendardVariable.woff2'),
).toString('base64');

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const found = CHROME_DIRS.map((d) =>
    path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ).find((p) => fs.existsSync(p));
  if (!found) throw new Error('크롬을 못 찾았습니다. CHROME_PATH 로 알려주세요.');
  return found;
}

const OUT_DIR = process.argv[2] || path.join(ROOT, '4_설명서');
/** 종이에 찍을 날짜. 넘기지 않으면 오늘로 한다 */
const STAMP = process.argv[3] || new Date().toISOString().slice(0, 10);

/* ── 종이 꾸밈 ───────────────────────────────────────────── */

const CSS = `
  @font-face {
    font-family: Pretendard; font-weight: 45 920;
    src: url(data:font/woff2;base64,${FONT}) format("woff2");
  }
  @page { size: A4; margin: 13mm 13mm 10mm; }

  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: Pretendard, "Malgun Gothic", sans-serif;
    color: #16181a;
    font-size: 11.5pt;
    line-height: 1.45;
    word-break: keep-all;
    overflow-wrap: break-word;
  }

  header { border-bottom: 3px solid #16181a; padding-bottom: 3.5mm; margin-bottom: 5mm; }
  .kicker { font-size: 10pt; letter-spacing: .16em; color: #6c6a66; }
  h1 { margin: 1.5mm 0 0; font-size: 26pt; letter-spacing: -.01em; }

  h2.next { break-before: page; margin-top: 0; }
  h2 {
    break-after: avoid;
    margin: 5.5mm 0 2.5mm;
    font-size: 11.5pt;
    padding-left: 2.5mm;
    border-left: 4px solid #81d8d0;
    color: #4a4844;
  }

  ol.steps { margin: 0; padding: 0; list-style: none; counter-reset: s; }
  ol.steps > li {
    counter-increment: s;
    position: relative;
    min-height: 13mm;
    padding: 0 0 4.5mm 13mm;
    break-inside: avoid;
  }
  ol.steps > li::before {
    content: counter(s);
    position: absolute; left: 0; top: 0;
    width: 9.5mm; height: 9.5mm;
    background: #16181a; color: #fff;
    font-weight: 700; font-size: 13pt;
    display: flex; align-items: center; justify-content: center;
  }
  ol.steps > li.warn::before { background: #c0392b; }
  .st { font-weight: 700; font-size: 13.5pt; line-height: 1.3; }
  .st.red { color: #c0392b; }

  .path {
    display: inline-block;
    margin-top: 2mm;
    padding: 1.6mm 3mm;
    background: #f2f0eb;
    border: 1px solid #ddd9d0;
    font-size: 11.5pt;
    font-weight: 700;
  }
  /* 한글 글꼴은 역슬래시를 원화 기호로 그린다. 경로가 잘못 읽히므로
     코드 조각만 영문 고정폭 글꼴을 먼저 쓰게 한다. */
  /* 경로의 역슬래시는 &#92; 로 적는다. 템플릿 문자열 안에서 \r 같은 것이
     제어문자로 먹혀 글자가 통째로 사라진 적이 있다. */
  code {
    background: #f2f0eb; padding: .4mm 1.6mm; font-size: 11pt;
    font-family: Consolas, Pretendard, monospace; font-weight: 700;
  }
  .big { font-size: 13pt; }
  .sub { margin-top: 1mm; color: #4a4844; }

  table { width: 100%; border-collapse: collapse; font-size: 11pt; margin-top: 1mm; }
  th, td { border: 1px solid #ddd9d0; padding: 2.2mm 3mm; text-align: left; vertical-align: middle; }
  th { background: #f2f0eb; font-weight: 700; white-space: nowrap; width: 32%; }

  footer {
    position: fixed; bottom: 0; left: 0; right: 0;
    padding-top: 2.5mm; border-top: 1px solid #ddd9d0;
    font-size: 9pt; color: #8a8781;
    display: flex; justify-content: space-between;
  }
`;

function page(title, kicker, lede, body) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<title>${title}</title><style>${CSS}</style></head><body>
<header>
  <div class="kicker">${kicker}</div>
  <h1>${title}</h1>
  ${lede ? `<p class="lede">${lede}</p>` : ''}
</header>
${body}
<footer><span>분당경영고등학교 · 분경5컷</span><span>${STAMP} 판</span></footer>
</body></html>`;
}

/* ── 1. 노트북 세팅 ──────────────────────────────────────── */

const SETUP = page(
  '노트북 세팅',
  '분경5컷 · 노트북마다 처음 한 번만',
  '',
  `
<h2>필요한 것</h2>
<table>
  <tr><th>노트북</th><td>윈도우 10 또는 11, Wi-Fi 가 되는 것</td></tr>
  <tr><th>인터넷</th><td>세팅할 때와 핫스팟을 켤 때 연결되어 있어야 한다</td></tr>
  <tr><th>핫스팟</th><td>노트북이 직접 켠다. 아이패드는 이 Wi-Fi 에 붙는다</td></tr>
  <tr><th>인증서</th><td><b>꼭 있어야 한다.</b> 없으면 아이패드 카메라가 안 열린다. 세팅 파일이 만들어 준다</td></tr>
  <tr><th>아이패드</th><td>인증서 파일을 한 번 설치한다 (2번 설명서)</td></tr>
</table>

<h2>순서</h2>
<ol class="steps">
  <li>
    <div class="st">받은 ZIP 을 <b>압축 풀기</b> 한다</div>
    <div class="sub">옮기지 않을 자리에 푼다. 예: 내 문서</div>
  </li>
  <li>
    <div class="st"><code>1_서버-세팅</code> 폴더의 <code>서버-세팅.bat</code> 을 두 번 누른다</div>
    <div class="sub">"Windows의 PC 보호" 창이 뜨면 <b>추가 정보 › 실행</b></div>
  </li>
  <li>
    <div class="st">"변경하도록 허용하시겠어요?" 창에서 <b>예</b> 를 누른다</div>
    <div class="sub">아이패드가 들어올 수 있게 방화벽을 여는 것이다</div>
  </li>
  <li>
    <div class="st">"노트북 세팅이 끝났습니다" 가 나올 때까지 기다린다</div>
    <div class="sub">처음에는 몇 분 걸린다. 끝나면 옮길 파일이 든 폴더가 열린다</div>
  </li>
  <li>
    <div class="st">열린 폴더의 <code>rootCA.pem</code> 을 아이패드에 설치한다</div>
    <span class="path">2번 설명서 「아이패드 인증서 설치」</span>
  </li>
  <li class="warn">
    <div class="st red">행사 전에 촬영부터 저장까지 한 번 해본다</div>
  </li>
</ol>

<h2 class="next">노트북을 바꿀 때</h2>
<table>
  <tr><th>기본</th><td>새 노트북에서 1번부터 하고, 아이패드에 새 <code>rootCA.pem</code> 을 설치한다</td></tr>
  <tr><th>아이패드가 여러 대라 번거로우면</th><td>세팅 전에 쓰던 노트북의 <code>server&#92;certs</code> 폴더를 새 노트북의 같은 자리에 복사한다. 비밀 키가 들어 있으니 USB 로 옮기고, 옮긴 뒤 USB 에서 지운다</td></tr>
  <tr><th>새 버전 ZIP 을 받았을 때</th><td>위와 같이 <code>server&#92;certs</code> 를 새 폴더로 복사하면 아이패드는 그대로 쓴다</td></tr>
</table>

<h2>안 되면</h2>
<table>
  <tr><th>extract the whole ZIP 이라고 나옴</th><td>압축을 풀지 않고 실행했다. 1번부터 다시</td></tr>
  <tr><th>받지 못함 · 설치하지 못함</th><td>인터넷을 확인하고 <code>서버-세팅.bat</code> 을 다시 실행. 여러 번 해도 된다</td></tr>
  <tr><th>핫스팟을 켤 수 없음</th><td>인터넷에 먼저 연결한다. 설정 › 네트워크 및 인터넷 › 모바일 핫스팟 에서 직접 켜도 된다</td></tr>
</table>
`,
);

/* ── 2. 인증서 설치 ──────────────────────────────────────── */

const CERT = page(
  '아이패드 인증서 설치',
  '분경5컷 · 아이패드마다 처음 한 번만',
  '',
  `
<h2>준비</h2>
<table>
  <tr><th>옮길 파일</th><td><code>3_아이패드로-옮길-파일</code> 폴더의 <code>rootCA.pem</code></td></tr>
  <tr><th>옮기는 법</th><td>메일 첨부 · 구글 드라이브나 아이클라우드 · USB 메모리 중 하나</td></tr>
</table>

<h2>설치</h2>
<ol class="steps">
  <li>
    <div class="st">아이패드에서 그 파일을 연다</div>
    <div class="sub">"프로파일이 다운로드됨" 이 뜬다</div>
  </li>
  <li>
    <div class="st">프로파일을 설치한다</div>
    <span class="path">설정 › 일반 › VPN 및 기기 관리 › LifeFivePhoto Local CA › 설치</span>
  </li>
  <li class="warn">
    <div class="st red">인증서 신뢰를 켠다. 빠뜨리면 카메라가 안 열린다</div>
    <span class="path">설정 › 일반 › 정보 › 인증서 신뢰 설정 › LifeFivePhoto Local CA 켜기</span>
  </li>
  <li>
    <div class="st">노트북에서 서버를 켜고, 아이패드를 노트북 핫스팟 Wi-Fi 에 연결한다</div>
  </li>
  <li>
    <div class="st">사파리에서 주소를 연다</div>
    <span class="path">https://192.168.137.1:3000</span>
  </li>
</ol>

<h2>됐는지 확인</h2>
<p class="big">경고 없이 화면이 열리고 <b>카메라 허용</b>을 물으면 끝.</p>

<h2>안 되면</h2>
<table>
  <tr><th>연결이 비공개가 아님</th><td>3번이 꺼져 있다. 노트북을 바꿨다면 새 파일로 다시 설치한다</td></tr>
  <tr><th>카메라가 안 열림</th><td>3번이 꺼져 있다. 주소가 https 인지도 본다</td></tr>
  <tr><th>페이지가 안 열림</th><td>Wi-Fi 가 노트북 핫스팟인지, 서버가 켜져 있는지 본다</td></tr>
  <tr><th>프로파일이 안 보임</th><td>파일을 다시 보내고 1번부터</td></tr>
</table>
`,
);

/* ── 3. 서버 켜기 ────────────────────────────────────────── */

const SERVER = page(
  '서버 켜고 끄기',
  '분경5컷 · 행사 당일',
  '',
  `
<h2>순서</h2>
<ol class="steps">
  <li>
    <div class="st">노트북을 인터넷에 연결하고 전원을 꽂는다</div>
    <div class="sub">노트북이 절전으로 넘어가면 부스도 멈춘다. 화면 덮개를 닫지 않는다</div>
  </li>
  <li>
    <div class="st"><code>2_서버-시작</code> 폴더의 <code>서버-시작.bat</code> 을 두 번 누른다</div>
    <div class="sub">바탕화면의 "분경5컷 서버 시작" 도 같다. 핫스팟, 서버, 대시보드가 함께 켜진다</div>
  </li>
  <li>
    <div class="st">까만 창에 뜬 Wi-Fi 이름과 비밀번호로 아이패드를 연결한다</div>
  </li>
  <li>
    <div class="st">사파리에서 주소를 연다</div>
    <span class="path">https://192.168.137.1:3000</span>
  </li>
  <li class="warn">
    <div class="st red">까만 창을 닫지 않는다. 그 창이 서버다</div>
  </li>
  <li>
    <div class="st">끝나면 같은 폴더의 <code>서버-종료.bat</code> 을 두 번 누른다</div>
  </li>
</ol>

<h2>사진과 기록</h2>
<table>
  <tr><th>사진 저장 위치</th><td>바탕화면 <code>output&#92;날짜&#92;전화번호.png</code></td></tr>
  <tr><th>대시보드 창을 닫았을 때</th><td><code>대시보드-열기.bat</code>. 행사 뒤에 사진을 지울 때도 쓴다</td></tr>
</table>

<h2>안 되면</h2>
<table>
  <tr><th>3000번을 이미 쓴다</th><td><code>서버-종료.bat</code> 실행 후 다시 시작</td></tr>
  <tr><th>방화벽 창이 뜸</th><td><b>개인 네트워크</b> 체크하고 허용</td></tr>
  <tr><th>아이패드가 Wi-Fi 에 못 붙음</th><td>설정 › 네트워크 및 인터넷 › 모바일 핫스팟 껐다 켜기</td></tr>
  <tr><th>페이지는 열리나 카메라가 안 열림</th><td>2번 설명서 「아이패드 인증서 설치」 3번</td></tr>
  <tr><th>까만 창을 잃어버림</th><td><code>서버-종료.bat</code> 이 알아서 멈춘다</td></tr>
</table>
`,
);

/* ── 뽑기 ────────────────────────────────────────────────── */

async function main() {
  const puppeteer = require(path.join(ROOT, 'server', 'node_modules', 'puppeteer-core'));
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guides-'));
  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: 'new',
    userDataDir: profileDir,
    args: ['--no-sandbox'],
  });

  const docs = [
    { name: '1_노트북-세팅', html: SETUP },
    { name: '2_아이패드-인증서-설치', html: CERT },
    { name: '3_서버-켜고-끄기', html: SERVER },
  ];

  try {
    for (const d of docs) {
      const page = await browser.newPage();
      await page.setContent(d.html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      // 화면용 색이 아니라 종이에 그대로 나오게 한다
      await page.emulateMediaType('print');

      // 첫 장(절차)이 한 장에 들어가는지 잰다. 문제 해결은 일부러 다음 장으로 넘긴다.
      const mm = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.cssText = 'height:100mm;position:absolute;visibility:hidden';
        document.body.appendChild(probe);
        const pxPerMm = probe.getBoundingClientRect().height / 100;
        probe.remove();

        const next = document.querySelector('h2.next');
        const end = next ? next.getBoundingClientRect().top : document.body.getBoundingClientRect().bottom;
        return Math.round((end - document.body.getBoundingClientRect().top) / pxPerMm);
      });
      const room = 297 - 14 - 12;
      const fit = mm <= room ? `1쪽 절차 ${mm}/${room}mm` : `1쪽이 ${mm - room}mm 넘침`;

      const pdf = path.join(OUT_DIR, d.name + '.pdf');
      await page.pdf({ path: pdf, format: 'A4', printBackground: true, preferCSSPageSize: true });

      await page.close();
      const kb = (f) => Math.round(fs.statSync(f).size / 1024) + 'KB';
      const pages = (fs.readFileSync(pdf).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      console.log(`  ${d.name}`);
      console.log(`    ${pages}쪽 · pdf ${kb(pdf)}   ${fit}`);
    }
  } finally {
    await browser.close().catch(() => {});
    try {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {
      /* 임시 폴더 */
    }
  }
}

main().catch((e) => {
  console.error('실패:', e.message);
  process.exit(1);
});
