// 전체 e2e 결과(full-run.sh 의 폴더)를 원래 실패 목록(known-failures.json)과 판정 이름 단위로 대조한다.
//   node tests/e2e/compare-baseline.mjs <결과 폴더>                  → 대조 (새 실패 있으면 종료 코드 1)
//   node tests/e2e/compare-baseline.mjs <결과 폴더> --write-baseline  → 이 결과로 원래 실패 목록을 새로 씀(덮어쓰기 전 묻고 할 것)
// 판정 이름 = cdp 시험의 '[FAIL] 이름 — 메모' / '[미검증] 이름 — 메모' 에서 메모를 뺀 앞부분,
//            playwright 의 '1) [프로젝트] › 파일:줄 › 제목' 에서 '[프로젝트] 제목'.
// 실패한 cdp 항목을 한 번 더 돌린 .retry.log 가 있으면, 두 번 다 실패한 판정만 진짜 실패로 친다(나머지는 '흔들림').
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE_FILE = path.join(HERE, 'known-failures.json');
const QUAR_FILE = path.join(HERE, 'quarantine.json');
const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) { console.error('결과 폴더를 주세요: node tests/e2e/compare-baseline.mjs scratch/e2e-full/<시각>'); process.exit(2); }

function loadQuarantine() {
  if (!fs.existsSync(QUAR_FILE)) return { map: {}, total: 0 };
  const raw = JSON.parse(fs.readFileSync(QUAR_FILE, 'utf8'));
  const map = {};
  let total = 0;
  for (const [k, v] of Object.entries(raw || {})) {
    if (!Array.isArray(v)) continue;
    map[k] = v;
    total += v.length;
  }
  return { map, total };
}
function isQuarantined(failStr, entries) {
  if (!entries || !entries.length) return false;
  const bare = failStr.replace(/^[X?]\s+/, '');
  return entries.some(q => {
    const qn = typeof q === 'string' ? q : q && q.name;
    return qn === failStr || qn === bare;
  });
}

function cdpFails(text) {
  const out = new Set();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*\[(FAIL|미검증)\] (.*)$/);
    if (!m) continue;
    const name = m[2].split(' — ')[0].trim();
    out.add((m[1] === 'FAIL' ? 'X ' : '? ') + name);
  }
  // 판정 줄 없이 FAIL(요약 없음 = 중간에 멈춤)
  if (/^FAIL\s+\S+\s+[\d.]+s\s+-\s*$/m.test(text) && ![...out].some(s => s.startsWith('X '))) {
    const err = text.split(/\r?\n/).find(l => /Error|오류|timeout|시간 초과/i.test(l));
    out.add('X (중단: 요약 없음)' + (err ? ' ' + err.trim().slice(0, 120) : ''));
  }
  return out;
}
function pwFails(text) {
  const out = new Set();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s+\d+\) \[(.+?)\] › .+?:\d+:\d+ › (.+?)\s*─*\s*$/);
    if (m) out.add(`X [${m[1]}] ${m[2]}`);
  }
  if (!out.size && /\d+ failed/.test(text)) out.add('X (실패 수만 있음 — 로그 확인)');
  return out;
}

const items = {}; const flaky = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.log') && !f.endsWith('.retry.log') && f !== 'ALL.log')) {
  const name = f.replace(/\.log$/, '');
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  let fails = name.startsWith('reg-') ? pwFails(text) : cdpFails(text);
  const retry = path.join(dir, name + '.retry.log');
  if (fails.size && fs.existsSync(retry)) {
    const again = cdpFails(fs.readFileSync(retry, 'utf8'));
    const shaky = [...fails].filter(x => !again.has(x));
    if (shaky.length) flaky[name] = shaky;
    fails = new Set([...fails].filter(x => again.has(x)));
  }
  items[name] = [...fails].sort();
}

const quar = loadQuarantine();

if (process.argv.includes('--write-baseline')) {
  const keep = Object.fromEntries(
    Object.entries(items)
      .map(([k, v]) => [k, v.filter(x => !isQuarantined(x, quar.map[k]))])
      .filter(([, v]) => v.length)
  );
  fs.writeFileSync(BASE_FILE, JSON.stringify({ made: new Date().toISOString().slice(0, 10), from: path.basename(dir), items: keep, flaky: Object.keys(flaky) }, null, 1) + '\n');
  console.log('원래 실패 목록 씀:', BASE_FILE, Object.keys(keep).length + '개 항목');
  process.exit(0);
}

const base = JSON.parse(fs.readFileSync(BASE_FILE, 'utf8'));
const NEW = [], SAME = [], FIXED = [];
for (const [name, fails] of Object.entries(items)) {
  const known = new Set(base.items[name] || []);
  const qList = quar.map[name] || [];
  for (const x of fails) {
    if (known.has(x)) SAME.push(`${name}: ${x}`);
    else if (isQuarantined(x, qList)) SAME.push(`${name}: ${x} (quarantine)`);
    else NEW.push(`${name}: ${x}`);
  }
  for (const x of known) if (!fails.includes(x)) FIXED.push(`${name}: ${x}`);
}
for (const name of Object.keys(base.items)) if (!(name in items)) FIXED.push(`${name}: (이번에 안 돌림 — 판단 못 함)`);

const ran = Object.keys(items).length;
console.log(`──── 원래 실패 목록 대조 (${ran}개 항목 · 기준 ${base.made} ${base.from}) ────`);
console.log(`새 실패 ${NEW.length} · 원래 실패 그대로 ${SAME.length} · 원래 실패 중 이번엔 통과 ${FIXED.length} · 흔들림 ${Object.keys(flaky).length}개 항목`);
if (NEW.length) { console.log('\n■ 새 실패 (고칠 것)'); NEW.forEach(s => console.log('  ' + s)); }
if (FIXED.length) { console.log('\n■ 원래 실패였는데 이번엔 통과'); FIXED.forEach(s => console.log('  ' + s)); }
if (SAME.length) { console.log('\n■ 원래 실패 그대로'); SAME.forEach(s => console.log('  ' + s)); }
if (Object.keys(flaky).length) { console.log('\n■ 흔들림(첫 번 실패·다시 통과)'); for (const [n, v] of Object.entries(flaky)) v.forEach(x => console.log(`  ${n}: ${x}`)); }
console.log(`quarantine ${quar.total}개`);
process.exitCode = NEW.length ? 1 : 0;
