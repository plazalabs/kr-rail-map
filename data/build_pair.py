# 「그때 이 집」 카드와 단지 집값 자료 만들기 (v401): data/pair.json · data/apt-price.json
# 재료 = data/_walk/duet_1225p/ 의 20_그때_같은값_짝_2판.csv · 05_집값_단지와_크기별.csv (국토교통부 실거래가, 직거래가 들어 있고 취소된 거래는 빠짐) + data/walk-apts.json
# 단지는 구·동·이름·지은 해 네 가지로 맞춘다. 05 의 번호는 예전 번호라 185곳이 다르다 → 쓰지 않는다
# 우리 실거래 원자료는 2023년부터라 2016년 값은 다시 셀 수 없다 → 값은 재료 그대로
# 값의 뜻: pair.json 의 2016 = 2016년 한 해 평균. apt-price.json 의 old = 2006~2016년 평균. 한 그림에 섞지 말 것
# 쓰는 법: python -X utf8 data/build_pair.py
import csv, json, math, collections
SRC = 'data/_walk/duet_1225p/'
KEY = ('단지번호', '구', '동', '단지', '준공', '전용면적(㎡)', '2016년 평균(만원)', '지금 평균(만원) 2026-06~11', '지금 거래수')
PAIR = ('짝 단지번호', '짝 구', '짝 동', '짝 단지', '짝 준공', '짝 전용면적(㎡)', '짝 2016년 평균(만원)', '짝 지금 평균(만원)', '짝 지금 거래수')
FEW = 5
NEW = 2014   # 이 해부터 지은 단지는 옛날 값(2006~2016)이 몇 해뿐이라 「비슷했던 단지들」 견주기와 차례에서 뺀다 (12-25 점검: 새 단지일수록 덜 오른 것으로 기움). 예상 값은 재료의 것 그대로
def rows(f): return list(csv.DictReader(open(SRC + f, encoding='utf-8-sig')))
def save(p, d): open(p, 'w', encoding='utf-8', newline='\n').write(json.dumps(d, ensure_ascii=False, separators=(',', ':')) + '\n')
W = json.load(open('data/walk-apts.json', encoding='utf-8')); by = collections.defaultdict(list)
for a, y in zip(W['apts'], W['years']): by[(a[2], a[3], a[1].strip(), str(y))].append(a)
# 우리 목록에 같은 단지가 번호 두 개로 든 곳: 네 가지가 같고 200m 안이면 한 단지로 본다 (둘째 번호 → 첫 번호)
same = {}
for v in by.values():
    for a in v[1:]:
        if math.hypot(a[6] - v[0][6], a[7] - v[0][7]) <= 2: same[a[0]] = v[0][0]
def find(gu, dong, name, year):
    ids = {same.get(a[0], a[0]) for a in by.get((gu, dong, name.strip(), year), [])}
    return ids.pop() if len(ids) == 1 else None

# ---- 짝
groups, where = [], {}
def group(r, cols):
    no, gu, dong, name, year, area, old, now, n = (r[c] for c in cols)
    i = find(gu, dong, name, year); assert i is not None and same.get(int(no), int(no)) == i, (r['단지'], no, i)
    k = (i, int(area), int(old), int(now), int(n))
    if k not in where: where[k] = len(groups); groups.append(k)
    return where[k]
pairs = collections.defaultdict(lambda: ([], [])); R = rows('20_그때_같은값_짝_2판.csv'); drop = 0
for r in R:
    if r['두 집 다 앱 목록에 있음'] != '예': drop += 1; continue
    g, p = group(r, KEY), group(r, PAIR); few = int(r['짝 지금 거래수']) < FEW or int(r['지금 거래수']) < FEW; up = r['쪽'] == '더 오름'
    assert few == (r['지금 거래가 5건보다 적음'] == '예') and (groups[p][3] > groups[g][3]) == up, r
    pairs[g][0 if up else 1].append((int(r['짝 지금 거래수']) < FEW, int(r['차례']), p))
# 짝의 차례: 지금도 값이 비슷한 짝(10% 안)은 맨 뒤 → 거래가 넉넉한 짝 → 차이가 큰 짝
gap = lambda g, p: max(groups[g][3], groups[p][3]) / min(groups[g][3], groups[p][3])
own = {g: [[p for _, _, p in sorted(s, key=lambda t: (gap(g, t[2]) < 1.1, t[0], -gap(g, t[2]), t[1]))] for s in v] for g, v in pairs.items()}
order = sorted(own) + [i for i in range(len(groups)) if i not in own]; new = {o: i for i, o in enumerate(order)}
have = {groups[g][0] for g in own}
PAIRFILE = {'schema': 'mincut/pair/2', 'old': 2016, 'now': ['2026-06', '2026-11'], 'few': FEW, 'same': {str(k): v for k, v in same.items() if v in have}, 'groups': [list(groups[o]) for o in order], 'pairs': [[[new[p] for p in s] for s in own[o]] for o in sorted(own)]}
print('짝: 재료', len(R), '줄, 뺀 줄', drop, '/ 단지', len(have), '크기 묶음', len(own), '/ 번호 두 개인 단지', len(same))

# ---- 단지 집값: 단지마다 크기 줄 [묶음, 전용㎡, 2006~2016 평균, 그 거래 수, 요즘 평균, 그 거래 수, 예상 값, 차례(없으면 0), 마지막 달, 마지막 값, 마지막 전용㎡, 해마다 값 2006~2026] (값은 백만 원, 해마다 값은 천만 원, 없으면 0)
num = lambda s: float(s) if s.strip() else 0
kinds, A, rest, miss = {}, collections.defaultdict(list), [], set()
P05 = rows('05_집값_단지와_크기별.csv'); nos = collections.defaultdict(set)
for r in P05: nos[find(r['구'], r['동'], r['단지'], r['준공'])].add(r['단지번호'])
twice = {i for i, s in nos.items() if i is not None and len(s) > 1}   # 네 가지가 같은 단지가 재료에 둘이면 어느 쪽인지 몰라 안 싣는다
for r in P05:
    k = int(r['크기묶음번호']); kinds.setdefault(k, r['크기묶음']); rank = int(num(r['묶음 안 순위'])); i = find(r['구'], r['동'], r['단지'], r['준공'])
    v = [k, round(num(r['묶음 평균 전용면적(㎡)'])), round(num(r['옛날 평균(만원) 2006-01~2016-12']) / 100), int(num(r['옛날 거래수'])), round(num(r['요즘 평균(만원) 2026-06~11']) / 100), int(num(r['요즘 거래수'])), round(num(r['예상 값(만원)']) / 100) if rank else 0, rank]
    if int(r['준공']) >= NEW: v[6] = v[7] = rank = 0
    if i is None or i in twice:
        miss.add((r['구'], r['동'], r['단지'], r['준공']))
        if rank: rest.append([k, v[1], v[2], v[4], v[6], rank, r['단지'].strip() if r['단지'].strip().startswith(r['동']) else r['동'] + ' ' + r['단지'].strip()])
        continue
    y = [round(num(r['%d년 평균(만원)' % n]) / 1000) for n in range(2006, 2027)]
    A[i].append(v + [int(r['마지막 거래 월'][2:].replace('-', '')), round(num(r['마지막 거래(만원)']) / 100), num(r['마지막 거래 전용면적(㎡)']), y])
for k in kinds:   # 뺀 단지만큼 차례를 당긴다
    for n, x in enumerate(sorted([x for v in A.values() for x in v if x[0] == k and x[7]] + [x for x in rest if x[0] == k], key=lambda x: x[7] if len(x) > 7 else x[5]), 1): x[7 if len(x) > 7 else 5] = n
for v in A.values():
    assert len({x[0] for x in v}) == len(v), v; v.sort(key=lambda x: x[0])
save('data/apt-price.json', {'schema': 'mincut/apt-price/1', 'old': [2006, 2016], 'now': ['2026-06', '2026-11'], 'kinds': [kinds[k] for k in sorted(kinds)], 'same': {str(k): v for k, v in same.items() if v in A}, 'apts': {str(k): A[k] for k in sorted(A)}, 'rest': rest})
print('집값: 단지', len(A), '줄', sum(map(len, A.values())), '/ 우리 목록에 없거나 가를 수 없어 차례에만 넣은 단지', len(miss), '/ 가를 수 없는 번호', sorted(twice))
# 짝이 없는 단지의 지금 집값: 요즘 거래가 가장 많은 크기의 [전용㎡, 요즘 평균(만원), 거래 수]. 요즘 평균이 없으면 마지막 거래 [전용㎡, 값, 0, 달 YYMM]
solo = {}
for i, v in A.items():
    if i in have: continue
    b = max(v, key=lambda x: (x[4] > 0, x[5] if x[4] else x[8])); solo[str(i)] = [b[1], b[4] * 100, b[5]] if b[4] else [b[10], b[9] * 100, 0, b[8]]
save('data/pair.json', dict(PAIRFILE, solo=solo, same={str(k): v for k, v in same.items() if v in have or str(v) in solo}))
print('짝 없는 단지 가운데 집값 있음', len(solo))
