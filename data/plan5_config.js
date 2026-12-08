/* 제5차 국가철도망 구축계획(2026~2035)(안) — 수도권 사업 원본 설정
 *
 * 1차 근거: 2026-12-04 공청회 한국교통연구원 발표 화면 (철도경제신문 idxno=18411)
 *           scratch/plan5/research_plan5.md 「★ 클로드 원문 대조」 + 공청회 발표 사진 3장 대조
 *           (hearing_18411_3445.jpg · hearing_18411_3555.jpg · hearing_18411_363.jpg)
 * 범위: 수도권(서울·경기·인천)만. 지방 사업은 제외(동탄~청주공항은 수도권 구간 포함 이월 사업).
 *
 * kind: '신규' | '이월' | '추가 검토' (5차 안에서의 지위만 — 개량은 upgrade: true + note 로 표기)
 * geom 형식:
 *   (가) { line: '<lines.geojson id>' }                                          — 앱 기존 선 그대로
 *   (나) { line: '<lines.geojson id>', from: '역', to: '역', fromId?, toId? }   — 기존 선 구간 자르기(개량)
 *   (다) { sketch: [ {station:'역', id?} | {place:'...', lonlat:[lon,lat], src:'URL'} ] } — 개략선
 *   (라) null                                                                    — 구간 미확인(unmapped 목록)
 *
 * 빌드: node data/build_plan5.js → data/plan5.geojson
 */
'use strict';

const SRC_HEARING = 'https://www.redaily.co.kr/news/articleView.html?idxno=18411';

const PLAN5_ITEMS = [
  /* ==================== 수도권 신규 (18건, 기존 선 개량 4건 포함) ==================== */
  {
    id: 'p5-gtx-d',
    name: 'GTX-D',
    kind: '신규',
    span: '인천공항·김포(장기) ~ 하남 교산·팔당 / 원주',
    geom: { line: 'gtx-d' },
    src: SRC_HEARING,
    src2: '',
    note: '앱 기존 GTX-D 구상 선형 그대로 표시(원주 종점 포함)',
  },
  {
    id: 'p5-gtx-e',
    name: 'GTX-E',
    kind: '신규',
    span: '인천공항 ~ 대장 ~ 연신내·광운대 ~ 남양주 덕소',
    geom: { line: 'gtx-e' },
    src: SRC_HEARING,
    src2: '',
    note: '앱 기존 GTX-E 구상 선형 그대로 표시',
  },
  {
    id: 'p5-gtx-f',
    name: 'GTX-F',
    kind: '신규',
    span: '수도권 순환 (교산·왕숙·의정부·대곡·김포공항·부천·수원)',
    geom: { line: 'gtx-f' },
    src: SRC_HEARING,
    src2: '',
    note: '앱 기존 GTX-F 구상 선형 그대로 표시',
  },
  {
    id: 'p5-line6-namyangju',
    name: '6호선 남양주 연장',
    kind: '신규',
    span: '신내 ~ 구리 ~ 남양주',
    geom: {
      sketch: [
        { station: '신내' },
        { station: '구리' },
        { place: '남양주시청', lonlat: [127.2142, 37.6367], src: 'https://ko.wikipedia.org/wiki/%EB%82%A8%EC%96%91%EC%A3%BC%EC%8B%9C%EC%B2%AD' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '끝점 = 남양주시청(정확한 역 위치 미정)',
  },
  {
    id: 'p5-line2-gimpo',
    name: '2호선 신정지선 김포 연장',
    kind: '신규',
    span: '까치산 ~ 김포 (신월사거리 경유)',
    geom: {
      sketch: [
        { station: '까치산' },
        { place: '신월사거리', lonlat: [126.82915, 37.5359], src: 'https://www.openstreetmap.org/#map=16/37.53590/126.82915' },
        { place: '김포시청', lonlat: [126.7156, 37.6152], src: 'https://ko.wikipedia.org/wiki/%EA%B9%80%ED%8F%AC%EC%8B%9C%EC%B2%AD' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '끝점 = 김포시청(정확한 역 위치 미정)',
  },
  {
    id: 'p5-wirye-sinsa-hanam',
    name: '위례신사선 하남 연장',
    kind: '신규',
    span: '위례중앙 ~ 하남 감일',
    geom: {
      sketch: [
        { station: '위례중앙광장' },
        { place: '하남 감일동', lonlat: [127.1442, 37.5117], src: 'https://ko.wikipedia.org/wiki/%EA%B0%90%EC%9D%BC%EB%8F%99' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '끝점 = 하남 감일동 중심(정확한 역 위치 미정)',
  },
  {
    id: 'p5-gyeonggi-south-metro',
    name: '경기남부광역철도',
    kind: '신규',
    span: '잠실종합운동장 ~ 판교 ~ 수지 ~ 광교 ~ 화성 봉담',
    geom: {
      sketch: [
        { station: '종합운동장', id: 'st-6033315007' },
        { station: '판교', id: 'st-5927786493' },
        { station: '수지구청' },
        { station: '광교' },
        { place: '화성 봉담읍', lonlat: [126.9493, 37.2204], src: 'https://ko.wikipedia.org/wiki/%EB%B4%89%EB%8B%B4%EC%9D%8D' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '끝점 = 봉담읍행정복지센터 부근(정확한 역 위치 미정)',
  },
  {
    id: 'p5-wirye-gwacheon-uiwang',
    name: '위례과천선 의왕 연장',
    kind: '신규',
    span: '정부과천청사 ~ 의왕',
    geom: {
      sketch: [
        { station: '정부과천청사' },
        { station: '의왕' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시·종점 기준 개략선(중간 경유지·정확한 역 위치 미정)',
  },
  {
    id: 'p5-line8-uijeongbu',
    name: '8호선 의정부 연장',
    kind: '신규',
    span: '별내 ~ 청학리 ~ 의정부',
    geom: {
      sketch: [
        { station: '별내' },
        { station: '별내별가람' },
        { place: '남양주 청학리', lonlat: [127.118, 37.7], src: 'https://www.openstreetmap.org/#map=14/37.7000/127.1180' },
        { station: '의정부' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '청학리 경유 의정부 방면 개략선(정확한 역 위치 미정)',
  },
  {
    id: 'p5-goyang-eunpyeong-ilsan',
    name: '고양은평선 일산 연장',
    kind: '신규',
    span: '고양시청 ~ 일산동구 식사동',
    geom: {
      sketch: [
        { place: '고양시청', lonlat: [126.832, 37.6584], src: 'https://ko.wikipedia.org/wiki/%EA%B3%A0%EC%96%91%EC%8B%9C%EC%B2%AD' },
        { place: '일산동구 식사동', lonlat: [126.8137, 37.6745], src: 'https://ko.wikipedia.org/wiki/%EC%8B%9D%EC%82%AC%EB%8F%99' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '고양시청·식사동 중심 기준(정확한 역 위치 미정)',
  },
  {
    id: 'p5-gwangmyeong-siheung',
    name: '광명시흥선',
    kind: '신규',
    span: '광명·시흥 3기 신도시 광역 연계',
    geom: null,
    reason: '공청회 발표 자료에 세부 시·종점 미기재(광명·시흥 3기 신도시 광역 연계)',
    src: SRC_HEARING,
    src2: '',
    note: '',
  },
  {
    id: 'p5-incheon-ktx-airport',
    name: '인천발 KTX 인천공항 연장',
    kind: '신규',
    span: '송도 ~ 인천국제공항 (제2공항철도)',
    geom: {
      sketch: [
        { station: '송도' },
        { station: '인천공항1터미널' },
        { station: '인천공항2터미널' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '기존 인천발 KTX(송도~어천)의 인천공항 연장 구간 개략선',
  },
  {
    id: 'p5-suseo-pyeongtaek-2track',
    name: '수서~평택 2복선화',
    kind: '신규',
    upgrade: true,
    span: '수서 ~ 평택 (수서고속선)',
    geom: { line: 'srt-suseo-pyeongtaek', from: '수서', to: '평택지제' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(2복선화) · 공청회 표기 수서~평택, 앱 수서고속선 끝점 = 평택지제 기준',
  },
  {
    id: 'p5-uiwang-cheonan-3track',
    name: '의왕~천안 3복선화',
    kind: '신규',
    upgrade: true,
    span: '의왕 ~ 천안 (경부일반선)',
    geom: { line: 'gyeongbu-line', from: '의왕', to: '천안' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(3복선화)',
  },
  {
    id: 'p5-samdong-bubal-2track',
    name: '삼동~부발 2복선화',
    kind: '신규',
    upgrade: true,
    span: '삼동 ~ 부발 (경강선)',
    geom: { line: 'seoul-metropolitan-subway-gyeonggang-line', from: '삼동', to: '부발' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(2복선화)',
  },
  {
    id: 'p5-gyeongwon-yeoncheon-baekmagoji',
    name: '경원선 연천~백마고지 전철화',
    kind: '신규',
    upgrade: true,
    span: '연천 ~ 백마고지 (경원선)',
    geom: { line: 'gyeongwon-line', from: '연천', to: '백마고지' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(전철화)',
  },
  {
    id: 'p5-poseung-seohae-link',
    name: '포승평택선~서해선 연결선',
    kind: '신규',
    span: '포승평택선 ~ 서해선 직결',
    geom: null,
    reason: '연결선 세부 분기·접속 지점 미확인(안중 일대 서해선 연계)',
    src: SRC_HEARING,
    src2: '',
    note: '',
  },
  {
    id: 'p5-gyeongbu-poseung-link',
    name: '경부선~포승평택선 연결선',
    kind: '신규',
    span: '경부선 ~ 포승평택선 직결',
    geom: null,
    reason: '연결선 세부 분기·접속 지점 미확인(평택 일대 경부선 연계)',
    src: SRC_HEARING,
    src2: '',
    note: '',
  },

  /* ==================== 수도권 이월 (4차에서 미착수 → 5차로, 14건) ==================== */
  {
    id: 'p5-goyang-sinsa',
    name: '고양신사선',
    kind: '이월',
    span: '고양 ~ 서울 신사',
    geom: {
      sketch: [
        { place: '고양시청', lonlat: [126.832, 37.6584], src: 'https://ko.wikipedia.org/wiki/%EA%B3%A0%EC%96%91%EC%8B%9C%EC%B2%AD' },
        { station: '신사' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시점 = 고양시청 기준(정확한 노선·역 위치 미정)',
  },
  {
    id: 'p5-je2-gyeongin',
    name: '제2경인선',
    kind: '이월',
    span: '인천 청학 ~ 광명 노온사',
    geom: {
      sketch: [
        { station: '청학' },
        { place: '광명 노온사동', lonlat: [126.8444, 37.4513], src: 'https://ko.wikipedia.org/wiki/%EB%85%B8%EC%98%A8%EC%82%AC%EB%8F%99' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '끝점 = 광명 노온사동 중심(정확한 역 위치 미정)',
  },
  {
    id: 'p5-singuro',
    name: '신구로선',
    kind: '이월',
    span: '시흥대야 ~ 서울 목동',
    geom: {
      sketch: [
        { station: '시흥대야' },
        { station: '목동' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시·종점 기준 개략선',
  },
  {
    id: 'p5-wirye-samdong',
    name: '위례삼동선',
    kind: '이월',
    span: '위례 ~ 경기광주 삼동',
    geom: {
      sketch: [
        { station: '위례중앙광장' },
        { station: '삼동' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시·종점 기준 개략선',
  },
  {
    id: 'p5-ilsan-ext',
    name: '일산선 연장',
    kind: '이월',
    span: '고양 대화 ~ 파주 금릉',
    geom: {
      sketch: [
        { station: '대화' },
        { station: '금릉' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시·종점 기준 개략선',
  },
  {
    id: 'p5-bundang-ext',
    name: '분당선 연장',
    kind: '이월',
    span: '용인 기흥 ~ 오산',
    geom: {
      sketch: [
        { station: '기흥' },
        { station: '오산' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시·종점 기준 개략선',
  },
  {
    id: 'p5-shinbundang-homaesil-bongdam',
    name: '신분당선(호매실~봉담)',
    kind: '이월',
    span: '수원 호매실 ~ 화성 봉담',
    geom: {
      sketch: [
        { station: '호매실' },
        { place: '화성 봉담읍', lonlat: [126.9493, 37.2204], src: 'https://ko.wikipedia.org/wiki/%EB%B4%89%EB%8B%B4%EC%9D%8D' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '끝점 = 봉담읍행정복지센터 부근(정확한 역 위치 미정)',
  },
  {
    id: 'p5-incheon2-goyang',
    name: '인천2호선 고양 연장',
    kind: '이월',
    span: '인천 독정 ~ 고양 일산(킨텍스·중산)',
    geom: {
      sketch: [
        { station: '독정' },
        { station: '킨텍스' },
        { station: '일산' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '독정~킨텍스~일산 개략선(중산 방면 세부 종점 미정)',
  },
  {
    id: 'p5-byeollae-ext',
    name: '별내선 연장',
    kind: '이월',
    span: '남양주 별내 ~ 별내별가람',
    geom: {
      sketch: [
        { station: '별내' },
        { station: '별내별가람' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시·종점 기준 개략선',
  },
  {
    id: 'p5-pyeongtaek-bubal',
    name: '평택부발선',
    kind: '이월',
    span: '평택 ~ 이천 부발',
    geom: {
      sketch: [
        { station: '평택' },
        { station: '부발' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '시·종점 기준 개략선',
  },
  {
    id: 'p5-dongtan-cheongju-airport',
    name: '동탄~청주공항 광역철도(수도권내륙선)',
    kind: '이월',
    span: '화성 동탄 ~ 청주국제공항',
    geom: {
      sketch: [
        { station: '동탄' },
        { station: '청주공항' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '수도권 구간 포함 4차 이월 광역철도 · 동탄~청주공항 개략선',
  },
  {
    id: 'p5-gwangmyeong-pyeongtaek-2track',
    name: '광명~평택 2복선화',
    kind: '이월',
    upgrade: true,
    span: '광명 ~ 평택 (경부고속선)',
    geom: { line: 'gyeongbu-line-ktx', from: '광명', to: '평택' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(2복선화) · 경부고속선은 평택역 서쪽 통과(가장 가까운 지점 기준)',
  },
  {
    id: 'p5-bundang-wangsimni-cheongnyangni',
    name: '분당선(왕십리~청량리)',
    kind: '이월',
    upgrade: true,
    span: '왕십리 ~ 청량리 (수인·분당선)',
    geom: { line: 'suin-bundang-line', from: '왕십리', to: '청량리' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(단선 구간 개량)',
  },
  {
    id: 'p5-arex-express',
    name: '공항철도 급행화',
    kind: '이월',
    upgrade: true,
    span: '서울역 ~ 인천공항2터미널 (인천국제공항철도)',
    geom: { line: 'arex', from: '서울', to: '인천공항2터미널' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(급행화)',
  },

  /* ==================== 수도권 추가 검토 (17건 — 공청회 표 사진 대조 원문) ==================== */
  {
    id: 'p5-sincheon-sillim',
    name: '신천신림선',
    kind: '추가 검토',
    span: '시흥~신림',
    geom: {
      sketch: [
        { station: '신천', id: 'st-5921531703' },
        { place: '광명 하안동', lonlat: [126.86429, 37.47849], src: 'https://ko.wikipedia.org/wiki/%ED%95%98%EC%95%88%EB%8F%99' },
        { station: '신림' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #1(복선전철) · 시흥 신천~하안~신림 개략선',
  },
  {
    id: 'p5-wirye-gwacheon-anyang',
    name: '위례~과천선 안양 연장',
    kind: '추가 검토',
    span: '과천청사~광명',
    geom: {
      sketch: [
        { station: '정부과천청사' },
        { station: '안양' },
        { station: '광명' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #2(복선전철) · 과천청사~안양~광명 개략선',
  },
  {
    id: 'p5-daejang-hongdae-cheongna',
    name: '대장홍대선 청라 연장',
    kind: '추가 검토',
    span: '대장~청라',
    geom: {
      sketch: [
        { station: '대장' },
        { station: '청라국제도시' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #3(복선전철) · 시·종점 기준 개략선',
  },
  {
    id: 'p5-gyooe-electrification',
    name: '교외선',
    kind: '추가 검토',
    upgrade: true,
    span: '의정부~능곡',
    geom: { line: 'gyooe-line-mugunghwa-train', from: '의정부', to: '대곡', toId: 'st-5937907125' },
    src: SRC_HEARING,
    src2: '',
    note: '기존 선 개량(단선전철화) · 공청회 표 #4(의정부~능곡), 앱 교외선 서쪽 끝 = 대곡역 기준',
  },
  {
    id: 'p5-gyeongin-guro-pyeongchang',
    name: '경인구로선 평창동 연장',
    kind: '추가 검토',
    span: '목동~평창',
    geom: {
      sketch: [
        { station: '목동' },
        { place: '서울 평창동', lonlat: [126.9681, 37.6157], src: 'https://ko.wikipedia.org/wiki/%ED%8F%89%EC%B0%BD%EB%8F%99' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #5(복선전철) · 끝점 = 서울 종로구 평창동 중심(정확한 역 위치 미정)',
  },
  {
    id: 'p5-gyeonggang-namsa',
    name: '경강선 연장',
    kind: '추가 검토',
    span: '경기광주~남사',
    geom: {
      sketch: [
        { station: '경기광주' },
        { place: '용인 남사읍', lonlat: [127.1495, 37.114], src: 'https://ko.wikipedia.org/wiki/%EB%82%A8%EC%82%AC%EC%9D%8D' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #6(복선전철) · 끝점 = 남사읍행정복지센터 부근(정확한 역 위치 미정)',
  },
  {
    id: 'p5-sungui-songu',
    name: '숭의송우선',
    kind: '추가 검토',
    span: '숭의~송우',
    geom: { line: 'gtx-g' },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #7(복선전철) · 앱 GTX-G 노선안과 양 끝(숭의~송우) 좌표 일치',
  },
  {
    id: 'p5-shinbundang-gunpo-ansan-uiwang',
    name: '신분당선 군포안산의왕 연장',
    kind: '추가 검토',
    span: '광교~반월',
    geom: {
      sketch: [
        { station: '광교' },
        { station: '의왕' },
        { station: '반월' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #8(복선전철) · 광교~의왕·군포~반월 개략선',
  },
  {
    id: 'p5-tongillo',
    name: '통일로선',
    kind: '추가 검토',
    span: '지축~금촌',
    geom: {
      sketch: [
        { station: '지축' },
        { station: '금촌' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #9(복선전철) · 시·종점 기준 개략선',
  },
  {
    id: 'p5-sinansan-daebudo',
    name: '신안산선 대부도 연장',
    kind: '추가 검토',
    span: '한양대~대부도',
    geom: {
      sketch: [
        { place: '한양대(안산 ERICA)', lonlat: [126.83588, 37.29358], src: 'https://ko.wikipedia.org/wiki/%ED%95%9C%EC%96%91%EB%8C%80%ED%95%99%EA%B5%90_ERICA%EC%BA%A0%ED%8D%BC%EC%8A%A4' },
        { place: '안산 대부도', lonlat: [126.58496, 37.24356], src: 'https://ko.wikipedia.org/wiki/%EB%8C%80%EB%B6%80%EB%8F%84' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #10(복선전철) · 안산 한양대 ERICA~대부동행정복지센터 기준(정확한 역 위치 미정)',
  },
  {
    id: 'p5-wirye-munsan',
    name: '위례문산선',
    kind: '추가 검토',
    span: '위례~문산',
    geom: { line: 'gtx-h' },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #11(복선전철) · 앱 GTX-H 노선안과 양 끝(위례~문산) 좌표 일치',
  },
  {
    id: 'p5-incheon-sinhang',
    name: '인천신항선',
    kind: '추가 검토',
    span: '인천신항~월곶',
    geom: {
      sketch: [
        { place: '인천신항', lonlat: [126.6295, 37.3449], src: 'https://ko.wikipedia.org/wiki/%EC%9D%B8%EC%B2%9C%EC%8B%A0%ED%95%AD' },
        { station: '월곶' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #21(단선전철) · 송도 인천신항~수인·분당선 월곶 개략선',
  },
  {
    id: 'p5-wirye-gwacheon-songpa',
    name: '위례과천선 송파연장',
    kind: '추가 검토',
    span: '문정법조타운~몽촌토성',
    geom: {
      sketch: [
        { station: '문정' },
        { station: '몽촌토성' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #22(복선전철) · 문정역(법조타운 인근)~몽촌토성역 개략선',
  },
  {
    id: 'p5-ktx-paju',
    name: 'KTX 파주연장',
    kind: '추가 검토',
    span: '행신차량기지~능곡',
    geom: {
      sketch: [
        { station: '행신' },
        { station: '능곡' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #25(복선전철) · 행신(차량기지 인근)~능곡 연결 구간 개략선',
  },
  {
    id: 'p5-gyeonggi-south-eastwest',
    name: '경기남부동서횡단선',
    kind: '추가 검토',
    span: '전곡항~부발',
    geom: {
      sketch: [
        { place: '화성 전곡항', lonlat: [126.65228, 37.18662], src: 'https://ko.wikipedia.org/wiki/%EC%A0%84%EA%B3%A1%ED%95%AD' },
        { station: '부발' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #29(단선전철) · 화성 전곡항~이천 부발역 시·종점 기준 개략선',
  },
  {
    id: 'p5-seobu-anyang',
    name: '서울 서부선 안양 연장',
    kind: '추가 검토',
    span: '관악~안양',
    geom: {
      sketch: [
        { station: '서울대입구' },
        { station: '안양' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #34(복선전철) · 시점 = 관악구 서부선 종점(서울대입구) 기준 개략선',
  },
  {
    id: 'p5-line3-yangju',
    name: '서울3호선 양주 연장',
    kind: '추가 검토',
    span: '고양~양주',
    geom: {
      sketch: [
        { station: '지축' },
        { place: '양주시청', lonlat: [127.0458, 37.7853], src: 'https://ko.wikipedia.org/wiki/%EC%96%91%EC%A3%BC%EC%8B%9C%EC%B2%AD' },
      ],
    },
    src: SRC_HEARING,
    src2: '',
    note: '공청회 표 #35(복선전철) · 고양(지축역)~양주시청 기준(정확한 분기·종점 역 위치 미정)',
  },
];

module.exports = { SRC_HEARING, PLAN5_ITEMS };
