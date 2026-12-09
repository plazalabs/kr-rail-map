/* 몇분컷 지도 대표 링크 미리보기 그림 — image/og.png (1200×630, PNG)
 *
 * 실행: node data/build_og_main.js   (헤드리스 크롬 캔버스로 그려 PNG 저장 — build_og_gtx.js 와 같은 방식)
 * 바탕: data/og-main-base.png 의 지도 부분 위에, 아래쪽 옛 글자 자리(y 약 400 이하)를
 * 어두운 띠(#0f172a 계열, 위로 갈수록 투명)로 덮어 옛 글자가 전혀 보이지 않게 한 뒤 새 글자를 올린다.
 * 노선·역 수는 index.html 의 meta description 에서 읽어 온다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const { launch } = require(path.join(ROOT, 'tests/e2e/lib/cdp'));

function readCounts() {
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const descM = /<meta\s+name="description"\s+content="([^"]*)"/.exec(idx);
  const desc = descM ? descM[1] : '';
  const m = /([\d,]+)개\s*노선[,\s]+([\d,]+)개\s*역/.exec(desc);
  return {
    lines: m ? m[1] : '104',
    stations: m ? m[2] : '1,279',
  };
}

function pageHtml(d) {
  return `<!doctype html><meta charset="utf-8"><body style="margin:0"><canvas id="c" width="1200" height="630"></canvas><script>
const D = ${JSON.stringify(d)};
window.READY = new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => {
    const c = document.getElementById('c');
    const g = c.getContext('2d'), F = '"Malgun Gothic","Apple SD Gothic Neo",sans-serif';
    g.drawImage(img, 0, 0, 1200, 630);

    // 아래쪽 옛 글자 자리(y 약 400 이하)를 어두운 띠(#0f172a, 위로 갈수록 투명)로 덮어 옛 글자가 보이지 않게
    const grad = g.createLinearGradient(0, 290, 0, 630);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0)');
    grad.addColorStop(0.28, 'rgba(15, 23, 42, 0.78)');
    grad.addColorStop(0.37, 'rgba(15, 23, 42, 1)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 1)');
    g.fillStyle = grad;
    g.fillRect(0, 290, 1200, 340);

    // 작은 줄: 3색 세로 막대 + KOREA RAIL MAP (원본 위치·색 막대 그대로)
    const bx = 48, by = 430, bw = 5, bh = 21;
    g.save();
    g.beginPath();
    if (g.roundRect) g.roundRect(bx, by, bw, bh, 2.5); else g.rect(bx, by, bw, bh);
    g.clip();
    g.fillStyle = '#0052a4'; g.fillRect(bx, by, bw, 7);
    g.fillStyle = '#00a84d'; g.fillRect(bx, by + 7, bw, 7);
    g.fillStyle = '#ef7c1c'; g.fillRect(bx, by + 14, bw, 7);
    g.restore();

    g.fillStyle = '#93c5fd';
    g.font = '700 18px ' + F;
    if ('letterSpacing' in g) g.letterSpacing = '2.4px';
    g.fillText('KOREA RAIL MAP', 63, 447);
    if ('letterSpacing' in g) g.letterSpacing = '0px';

    // 큰 줄: 몇분컷
    g.fillStyle = '#ffffff';
    g.font = '800 58px ' + F;
    g.fillText('몇분컷', 48, 515);

    // 중간 줄: 전국 철도 노선도 · 104개 노선 · 1,279개 역
    g.fillStyle = '#e2e8f0';
    g.font = '600 24px ' + F;
    g.fillText(D.mid, 48, 557);

    // 작은 줄: 역 검색 · 최단 경로·환승·요금 계산 · 우리 역 몇분
    g.fillStyle = '#94a3b8';
    g.font = '500 19px ' + F;
    g.fillText(D.small, 48, 591);

    resolve(c.toDataURL('image/png'));
  };
  img.onerror = () => reject(new Error('og-main-base.png load fail'));
  img.src = '/base.png';
});
</script>`;
}

function build() {
  const basePath = path.join(ROOT, 'data/og-main-base.png');
  const basePng = fs.readFileSync(basePath);
  const cnt = readCounts();
  const data = {
    mid: '전국 철도 노선도 · ' + cnt.lines + '개 노선 · ' + cnt.stations + '개 역',
    small: '역 검색 · 최단 경로·환승·요금 계산 · 우리 역 몇분',
  };
  const html = pageHtml(data);
  const srv = http.createServer((q, s) => {
    if (q.url === '/base.png') {
      s.writeHead(200, { 'content-type': 'image/png' });
      s.end(basePng);
      return;
    }
    s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    s.end(html);
  }).listen(0, '127.0.0.1', async () => {
    const port = srv.address().port;
    const b = await launch({ port: 9843, w: 1200, h: 630 });
    try {
      await b.goto('http://127.0.0.1:' + port + '/', 1200);
      const url = await b.evaluate('window.READY');
      const out = path.join(ROOT, 'image/og.png');
      const buf = Buffer.from(url.split(',')[1], 'base64');
      fs.writeFileSync(out, buf);
      console.log('image/og.png', (buf.length / 1024).toFixed(0) + 'KB', data.mid);
    } finally { await b.close(); srv.close(); }
  });
}

module.exports = { readCounts, pageHtml };
if (require.main === module) build();
