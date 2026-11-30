(() => {
  const EV = window.EVIDENCE;
  const GH = window.GHOSTS;
  const OBS = window.OBSERVATIONS;
  const evName = Object.fromEntries(EV.map(e => [e.key, e.name]));
  const $ = id => document.getElementById(id);
  const IS_MAC = (window.phasmo && window.phasmo.platform === 'darwin') || location.search.includes('mac');

  const SPEED_TOL = 0.18;     // 속도 일치 허용 오차 (m/s)
  const LOS_MAX = 1.65;       // 시야 가속 최대 배율
  const BAR_MAX = 3.2;        // 속도 막대 최대값

  // ---------- 상태 ----------
  const saved = JSON.parse(localStorage.getItem('phasmo-settings') || '{}');
  const state = {
    evCount: saved.evCount ?? 3,
    stepLen: saved.stepLen ?? 0.85,
    speedMul: saved.speedMul ?? 1,
    ev: {},            // key -> 0 미확인 / 1 발견 / 2 없음
    obs: new Set(),
    manualOut: new Set(),
    taps: [],
  };
  EV.forEach(e => (state.ev[e.key] = 0));
  const saveSettings = () => localStorage.setItem('phasmo-settings', JSON.stringify({
    evCount: state.evCount, stepLen: state.stepLen, speedMul: state.speedMul,
  }));

  // ---------- 발소리 ----------
  function tapStats() {
    const t = state.taps;
    if (t.length < 3) return null;
    const iv = [];
    for (let i = 1; i < t.length; i++) iv.push(t[i] - t[i - 1]);
    const sorted = [...iv].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    // 중앙값에서 크게 벗어난 탭(놓친 박자 등) 제외
    const good = iv.filter(x => Math.abs(x - med) < med * 0.35);
    const avg = good.reduce((a, b) => a + b, 0) / good.length;
    const stepsPerSec = 1000 / avg;
    const raw = stepsPerSec * state.stepLen;              // 실제 측정 속도
    return { bpm: stepsPerSec * 60, raw, base: raw / state.speedMul, n: t.length };
  }
  function tap() {
    const now = performance.now();
    const last = state.taps[state.taps.length - 1];
    if (last && now - last > 2000) state.taps = [];       // 2초 이상 끊기면 새 측정
    state.taps.push(now);
    if (state.taps.length > 12) state.taps.shift();
    const b = $('tapBtn');
    b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 90);
    render();
  }
  function tapReset() { state.taps = []; render(); }

  // ---------- 향초 타이머 ----------
  // 향초를 맞은 유령은 일정 시간 헌팅 불가: 데몬 60초 / 일반 90초 / 스피릿 180초 (나무위키 기준)
  // 버튼을 누르는 반응이 늦으면 실제보다 시간이 짧게 재지므로, 경계 부근(87~90초, 177~180초)은 판단을 보류함
  const SMUDGE_END = 180;
  const smudge = { start: null, hunt: null, timer: null, phase: -1 };
  const smudgeElapsed = () => smudge.start == null ? 0
    : Math.min(SMUDGE_END, ((smudge.hunt ?? performance.now()) - smudge.start) / 1000);
  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function smudgePhase(s) {
    if (s < 60) return { p: 0, t: '🔒 지금은 어떤 유령도 헌팅 못 함' };
    if (s < 90) return { p: 1, t: '⚠ 데몬만 헌팅 가능' };
    if (s < 180) return { p: 2, t: '⚠ 스피릿 빼고 모두 헌팅 가능' };
    return { p: 3, t: '✔ 끝 — 모든 유령 헌팅 가능' };
  }
  // 헌팅이 시작된 시간으로 판정하고, 맞는 정황 증거를 자동 체크
  function smudgeVerdict(s) {
    if (s < 57) return { warn: true, t: `<b>${Math.floor(s)}초</b>에 헌팅 — 향초가 빗나갔거나 효과가 없었던 것 같아요. 판정하지 않았어요.` };
    if (s < 87) return { obs: 'smudge_60', t: `<b>${Math.floor(s)}초</b>에 헌팅 → <b>데몬</b>이에요! (미믹이 흉내 냈을 수도 있어요)` };
    if (s < 90) return { warn: true, t: `<b>${Math.floor(s)}초</b>에 헌팅 — 90초 경계라 데몬인지 확실하지 않아 판정을 보류했어요.` };
    if (s < 177) return { obs: 'smudge_early', t: `<b>${Math.floor(s)}초</b>에 헌팅 → <b>스피릿이 아니에요.</b> (데몬은 아닐 가능성이 높음)` };
    return { warn: true, t: `<b>${Math.floor(s)}초</b>에 헌팅 — 180초 근처라 판별할 정보가 없어요.` };
  }
  function smudgeStart() {
    smudge.start = performance.now(); smudge.hunt = null; smudge.phase = 0;
    clearInterval(smudge.timer);
    smudge.timer = setInterval(smudgeTick, 250);
    renderSmudge(); render();
  }
  function smudgeTick() {
    const s = smudgeElapsed();
    const ph = smudgePhase(s).p;
    if (ph !== smudge.phase) {             // 60/90/180초가 되면 시간 표시가 깜빡임
      smudge.phase = ph;
      const box = document.querySelector('.smudge-box');
      box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
      if (isCompact()) render();
    }
    if (s >= SMUDGE_END) clearInterval(smudge.timer);
    renderSmudge();
    if (isCompact()) renderCompactSmudge();
  }
  function smudgeHunt() {
    if (smudge.start == null || smudge.hunt != null) return;
    smudge.hunt = performance.now();
    clearInterval(smudge.timer);
    const v = smudgeVerdict(smudgeElapsed());
    if (v.obs) { state.obs.add(v.obs); renderObs(); }
    renderSmudge(); render();
  }
  function smudgeStop() {
    clearInterval(smudge.timer);
    smudge.start = null; smudge.hunt = null; smudge.phase = -1;
    renderSmudge(); render();
  }
  function renderSmudge() {
    const s = smudgeElapsed();
    const on = smudge.start != null;
    $('smudgeTime').textContent = fmt(s);
    $('smudgeFill').style.width = `${(s / SMUDGE_END) * 100}%`;
    const ph = on ? smudgePhase(s) : { p: '', t: '향초를 맞히고 시작을 누르세요' };
    $('smudgePhase').textContent = on && smudge.hunt != null ? '헌팅 기록됨' : ph.t;
    $('smudgePhase').className = `smudge-phase ${on && smudge.hunt == null ? 'p' + ph.p : ''}`;
    $('smudgeHunt').hidden = smudge.hunt == null;
    $('smudgeHunt').style.left = `${(s / SMUDGE_END) * 100}%`;
    const v = on && smudge.hunt != null ? smudgeVerdict(s) : null;
    $('smudgeResult').innerHTML = v ? v.t : '';
    $('smudgeResult').classList.toggle('warn', !!(v && v.warn));
    $('smudgeStart').innerHTML = `🕯 ${on ? '다시 시작' : '향초 맞힘'} <kbd>F6</kbd>`;
    $('smudgeHuntBtn').disabled = !on || smudge.hunt != null || s >= SMUDGE_END;
    $('smudgeStop').disabled = !on;
  }
  function compactSmudgeHTML() {
    if (smudge.start == null) return '';
    const s = smudgeElapsed();
    if (smudge.hunt != null) return `🕯 ${smudgeVerdict(s).t}`;
    const ph = smudgePhase(s);
    return `🕯 <b>${fmt(s)}</b> <span class="p${ph.p}">${ph.t}</span>`;
  }
  function renderCompactSmudge() {
    const el = document.querySelector('#compact .cv-smudge');
    if (el) el.innerHTML = compactSmudgeHTML();
  }

  function speedOptions(g) {
    const s = g.speed;
    if (s.any) return '모든 속도(흉내)';
    if (s.unknown) return '속도 정보 부족';
    const parts = [];
    (s.points || []).forEach(p => parts.push(p.toFixed(2).replace(/0$/, '')));
    (s.ranges || []).forEach(([a, b]) => parts.push(`${a}~${b}`));
    return parts.join(' / ') + ' m/s';
  }
  // 반환: 'match' | 'los' | 'miss'
  function speedMatch(g, v) {
    const s = g.speed;
    if (s.any) return 'match';
    if (s.unknown) return 'unknown';
    const pts = s.points || [], rgs = s.ranges || [];
    if (pts.some(p => Math.abs(v - p) <= SPEED_TOL)) return 'match';
    if (rgs.some(([a, b]) => v >= a - SPEED_TOL && v <= b + SPEED_TOL)) return 'match';
    const lo = Math.min(...pts, ...rgs.map(r => r[0]));
    const hi = Math.max(...pts, ...rgs.map(r => r[1]));
    if (v > lo && v <= hi * LOS_MAX + SPEED_TOL) return 'los';
    return 'miss';
  }
  function speedClass(v) {
    if (v < 0.8) return '기어가는 수준 (데오젠 근접?)';
    if (v < 1.3) return '매우 느림';
    if (v < 1.6) return '느림';
    if (v < 1.85) return '보통 (1.7)';
    if (v < 2.3) return '빠름';
    if (v < 2.8) return '매우 빠름';
    return '초고속';
  }

  // ---------- 분석 ----------
  function analyze() {
    const found = EV.filter(e => state.ev[e.key] === 1).map(e => e.key);
    const ruled = EV.filter(e => state.ev[e.key] === 2).map(e => e.key);
    const n = state.evCount;
    const sp = tapStats();
    const activeObs = OBS.filter(o => state.obs.has(o.id));

    return GH.map(g => {
      const reasons = [], bad = [];
      let score = 0;
      const all = g.fakeOrb ? [...g.ev, 'orb'] : g.ev;

      // 직접 증거
      found.forEach(k => {
        if (!all.includes(k)) bad.push(`${evName[k]} 증거가 없는 유령`);
        else { score += 3; reasons.push({ c: 'good', t: `✓ ${evName[k]}${g.fakeOrb && k === 'orb' ? ' (가짜 오브)' : ''}` }); }
      });
      const foundReal = found.filter(k => g.ev.includes(k)).length;
      if (foundReal > n) bad.push(`증거 ${n}개 설정인데 ${foundReal}개가 겹침`);
      const ruledOwn = ruled.filter(k => g.ev.includes(k));
      if (ruledOwn.length > 3 - n) bad.push(`${ruledOwn.map(k => evName[k]).join(', ')} 없음으로 확인`);
      if (n > 0 && g.forced) g.forced.filter(k => ruled.includes(k))
        .forEach(k => bad.push(`${evName[k]}는 이 유령의 필수 증거`));
      if (g.fakeOrb && ruled.includes('orb')) bad.push('미믹은 고스트 오브가 항상 나옴');
      if (g.fakeOrb && found.includes('orb') && found.length >= 2)
        reasons.push({ c: 'info', t: '오브 + 다른 증거 조합 → 미믹 가능성 체크' });

      // 정황 증거
      activeObs.forEach(o => {
        const hit = o.ghosts.includes(g.id);
        if (o.type === 'only') {
          if (!hit) bad.push(`정황: ${o.label}`);
          else { score += 6; reasons.push({ c: 'good', t: `★ ${o.label}` }); }
        } else if (o.type === 'exclude') {
          if (hit) bad.push(`정황: ${o.label}`);
        } else if (hit) {
          score += 3; reasons.push({ c: 'good', t: `• ${o.label}` });
        }
      });

      // 발소리
      let speedState = null;
      if (sp) {
        speedState = speedMatch(g, sp.base);
        const v = sp.base.toFixed(2);
        if (speedState === 'match') { score += 3; reasons.push({ c: 'good', t: `♪ 발소리 ${v} m/s ≈ ${speedOptions(g)}` }); }
        else if (speedState === 'unknown') reasons.push({ c: 'info', t: `♪ ${v} m/s — 이 유령은 속도 자료가 부족해 판단하지 않음` });
        else if (speedState === 'los') reasons.push({ c: 'warn', t: `♪ ${v} m/s — 시야 가속 상태라면 가능 (기본 ${speedOptions(g)})` });
        else { score -= 4; reasons.push({ c: 'bad', t: `♪ ${v} m/s — 속도 불일치 (기본 ${speedOptions(g)})` }); }
      }

      if (state.manualOut.has(g.id)) bad.push('직접 제외함');

      const remaining = g.ev.filter(k => state.ev[k] === 0);
      return { g, score, reasons, bad, speedState, remaining, ok: bad.length === 0 };
    });
  }

  // ---------- 렌더 ----------
  function renderEvidence(results) {
    const alive = results.filter(r => r.ok);
    const possibleEv = new Set();
    alive.forEach(r => { r.g.ev.forEach(k => possibleEv.add(k)); if (r.g.fakeOrb) possibleEv.add('orb'); });
    $('evGrid').innerHTML = EV.map((e, i) => {
      const s = state.ev[e.key];
      const cls = s === 1 ? 'found' : s === 2 ? 'ruled' : (!possibleEv.has(e.key) ? 'impossible' : '');
      const st = s === 1 ? '발견' : s === 2 ? '없음' : (!possibleEv.has(e.key) ? '해당 없음' : '');
      return `<button class="ev-btn ${cls}" data-k="${e.key}"><span class="num">${i + 1}</span><span class="ico">${e.icon}</span>${e.name}<span class="st">${st}</span></button>`;
    }).join('');
    return possibleEv;
  }

  // ---------- 게임용 미니 모드 ----------
  const SHORT = { emf: 'EMF', box: '주파수', uv: 'UV', orb: '오브', writing: '책', freezing: '온도', dots: 'DOTS' };
  const isCompact = () => document.body.classList.contains('compact');
  function renderCompact(results, possibleEv) {
    if (!isCompact()) return;
    const alive = results.filter(r => r.ok).sort((a, b) => b.score - a.score);
    const sp = tapStats();
    const evRow = EV.map((e, i) => {
      const s = state.ev[e.key];
      const cls = s === 1 ? 'found' : s === 2 ? 'ruled' : (!possibleEv.has(e.key) ? 'impossible' : '');
      return `<span class="${cls}">${SHORT[e.key]}<i>${i + 1}</i></span>`;
    }).join('');
    const MAX = 5;
    const list = alive.slice(0, MAX).map((r, i) => {
      // 증거는 위 칸에 이미 보이므로 정황·속도만 짧게
      const spd = { match: '속도 ✓', los: '속도 △(가속시)', miss: '속도 ✗', unknown: '속도 ?' }[r.speedState] || '';
      const obs = r.reasons.filter(x => /^[★•]/.test(x.t)).map(x => x.t).slice(0, 2);
      const why = [spd, ...obs].filter(Boolean).join(' · ');
      const rem = r.remaining.length && r.remaining.length < 3 ? `남은: ${r.remaining.map(k => SHORT[k]).join('·')}` : '';
      return `<li class="${i === 0 && alive.length > 1 && r.score > alive[1].score ? 'top' : ''} ${r.speedState === 'miss' ? 'weak' : ''}">
        <span class="nm">${r.g.name}</span> <small>${r.score > 0 ? r.score + '점' : ''}</small>
        <span class="why">${[why, rem].filter(Boolean).join(' | ') || r.g.tip}</span></li>`;
    }).join('');
    const next = $('nextEvidence').textContent.replace('다음 추천 확인: ', '');
    $('compact').innerHTML = `
      <div class="cv-head"><b>${alive.length === 1 ? '👻 확정: ' + alive[0].g.name : alive.length ? `👻 ${alive.length}종 가능` : '⚠ 후보 없음'}</b>
        <span class="cv-speed">${sp ? `♪ ${sp.base.toFixed(2)} m/s` : state.taps.length ? `♪ 탭 ${state.taps.length}` : ''}</span></div>
      <div class="cv-ev">${evRow}</div>
      ${alive.length > 1 || !alive.length ? `<ul class="cv-list">${list}</ul>` : `<div class="cv-more">💡 ${alive[0].g.tip}</div>`}
      ${alive.length > MAX ? `<div class="cv-more">외 ${alive.length - MAX}종…</div>` : ''}
      ${next ? `<div class="cv-next">다음 확인: <b>${next}</b></div>` : ''}
      ${smudge.start != null ? `<div class="cv-smudge">${compactSmudgeHTML()}</div>` : ''}
      ${updateState.state === 'ready' ? `<div class="cv-update">🔄 새 버전 ${updateState.version} 준비됨 · 끌 때 자동 적용</div>` : ''}
      ${updateState.state === 'available' ? `<div class="cv-update">✨ 새 버전 ${updateState.version} 나옴 · 전체 모드에서 받기</div>` : ''}
      <div class="cv-keys">${IS_MAC
        ? 'F6 향초 · F5 헌팅 · F7 전체화면 · F8 발소리 · F9 리셋 · ⌃⌥1~7 증거 · ⌃⌥0 새 조사'
        : 'F6 향초 · F5 헌팅 · F7 전체화면 · F8 발소리 · F9 리셋 · Num1~7 증거 · Num0 새 조사'}</div>`;
    if (window.phasmo) window.phasmo.fit($('compact').offsetHeight + 2);
  }
  // ---------- 자동 업데이트 알림 ----------
  let updateState = { state: 'idle' };
  function renderUpdate() {
    const bar = $('updateBar');
    const u = updateState;
    if (u.state === 'downloading') {
      bar.hidden = false;
      bar.innerHTML = `🔄 새 버전 <b>${u.version || ''}</b> 받는 중${u.percent != null ? ` (${u.percent}%)` : '…'}`;
    } else if (u.state === 'ready') {
      bar.hidden = false;
      bar.innerHTML = `✨ 새 버전 <b>${u.version}</b> 준비 완료 — 끌 때 자동 적용돼요 <button id="installNow">지금 재시작</button>`;
      $('installNow').onclick = () => window.phasmo.installUpdate();
    } else if (u.state === 'available') {
      // 맥: 자동 설치 대신 다운로드 페이지 안내
      bar.hidden = false;
      bar.innerHTML = `✨ 새 버전 <b>${u.version}</b>이 나왔어요 <button id="installNow">받으러 가기</button>`;
      $('installNow').onclick = () => window.phasmo.openDownload();
    } else bar.hidden = true;
    render();
  }
  function setMode(mode) {
    document.body.classList.toggle('compact', mode === 'compact');
    render();
  }

  function renderSpeed() {
    const sp = tapStats();
    $('tapCount').textContent = state.taps.length;
    if (!sp) {
      $('tapSpeed').textContent = '--';
      $('tapBpm').textContent = '-- BPM';
      $('tapClass').textContent = state.taps.length ? `${3 - state.taps.length}번 더 탭` : '-';
      $('speedNeedle').style.left = '-10px';
      return;
    }
    $('tapSpeed').textContent = sp.base.toFixed(2);
    $('tapBpm').textContent = `${Math.round(sp.bpm)} BPM`;
    $('tapClass').textContent = speedClass(sp.base);
    $('speedNeedle').style.left = `calc(${Math.min(sp.base / BAR_MAX, 1) * 100}% - 1px)`;
  }

  function cardHTML(r, top) {
    const g = r.g;
    const chips = g.ev.map(k => `<span class="chip ${state.ev[k] === 1 ? 'found' : ''}">${evName[k]}</span>`).join('')
      + (g.fakeOrb ? `<span class="chip fake ${state.ev.orb === 1 ? 'found' : ''}">오브(가짜)</span>` : '');
    const rs = r.reasons.slice();
    if (r.remaining.length && r.remaining.length < 3)
      rs.push({ c: 'info', t: `남은 증거: ${r.remaining.map(k => evName[k]).join(', ')}` });
    rs.push({ c: 'info', t: `💡 ${g.tip}` });
    return `<div class="card ${top ? 'top' : ''} ${r.speedState === 'miss' ? 'weak' : ''}">
      <div class="card-head"><span class="card-name">${g.name}</span><span class="card-en">${g.en}</span>
        <span class="card-score">${r.score > 0 ? r.score + '점' : ''}</span>
        <button class="card-x" data-out="${g.id}" title="이 유령 제외">✕</button></div>
      <div class="chips">${chips}</div>
      <ul class="reasons">${rs.map(x => `<li class="${x.c}">${x.t}</li>`).join('')}</ul>
    </div>`;
  }

  function renderResults(results) {
    const alive = results.filter(r => r.ok).sort((a, b) => b.score - a.score);
    const dead = results.filter(r => !r.ok);

    $('resultSummary').textContent = alive.length === 1 ? '확정!' : `${alive.length}종 가능`;
    $('candidates').innerHTML = alive.length
      ? alive.map((r, i) => cardHTML(r, i === 0 && (alive.length === 1 || r.score > alive[1].score))).join('')
      : `<div class="empty">조건에 맞는 유령이 없어요.<br>증거나 정황을 다시 확인해 보세요.</div>`;

    // 다음에 확인할 증거: 후보를 가장 반반으로 나누는 증거
    const unknown = EV.filter(e => state.ev[e.key] === 0);
    let best = null;
    if (alive.length > 1) unknown.forEach(e => {
      const has = alive.filter(r => r.g.ev.includes(e.key) || (r.g.fakeOrb && e.key === 'orb')).length;
      if (has === 0 || has === alive.length) return;
      const balance = Math.abs(alive.length / 2 - has);
      if (!best || balance < best.balance) best = { e, has, balance };
    });
    $('nextEvidence').innerHTML = best
      ? `다음 추천 확인: <b>${best.e.icon} ${best.e.name}</b> (있으면 ${best.has}종 / 없으면 ${alive.length - best.has}종)`
      : '';

    $('elimSummary').textContent = `제외된 유령 (${dead.length})`;
    $('eliminated').innerHTML = dead.map(r => `<div class="elim-row"><b>${r.g.name}</b><span>${r.bad[0]}</span>
      ${state.manualOut.has(r.g.id) ? `<button data-in="${r.g.id}">복구</button>` : ''}</div>`).join('');
  }

  function renderObs() {
    const groups = [...new Set(OBS.map(o => o.group))];
    const tagOf = o => o.type === 'only' ? '확정' : o.type === 'exclude' ? '제외' : o.ghosts.map(id => GH.find(g => g.id === id).name).join('·');
    $('obsList').innerHTML = groups.map(gr => `<div class="obs-group"><h3>${gr}</h3>${
      OBS.filter(o => o.group === gr).map(o => {
        const on = state.obs.has(o.id);
        const tag = o.type === 'hint' ? tagOf(o) : `${tagOf(o)}: ${o.ghosts.filter(x => x !== 'mimic').map(id => GH.find(g => g.id === id).name).join('·')}`;
        return `<label class="obs t-${o.type} ${on ? 'checked' : ''}"><input type="checkbox" data-obs="${o.id}" ${on ? 'checked' : ''}>${o.label}<span class="tag">${tag}</span></label>`;
      }).join('')}</div>`).join('');
  }

  function renderSpeedMarks() {
    $('speedMarks').innerHTML = [1.0, 1.7, 2.5, 3.0].map(v => {
      const p = (v / BAR_MAX) * 100;
      return `<span style="left:${p}%"></span><em style="left:${p}%">${v}</em>`;
    }).join('');
  }

  function render() {
    const results = analyze();
    const possibleEv = renderEvidence(results);
    renderSpeed();
    renderResults(results);
    renderCompact(results, possibleEv);
  }
  function cycleEvidence(k) { state.ev[k] = (state.ev[k] + 1) % 3; render(); }
  function newGame() {
    EV.forEach(e => (state.ev[e.key] = 0));
    state.obs.clear(); state.manualOut.clear(); state.taps = [];
    clearInterval(smudge.timer); smudge.start = null; smudge.hunt = null; smudge.phase = -1;
    renderSmudge(); renderObs(); render();
  }

  // ---------- 이벤트 ----------
  $('evGrid').addEventListener('click', e => {
    const b = e.target.closest('.ev-btn'); if (!b) return;
    cycleEvidence(b.dataset.k);
  });
  $('evGrid').addEventListener('contextmenu', e => {
    const b = e.target.closest('.ev-btn'); if (!b) return;
    e.preventDefault(); state.ev[b.dataset.k] = 0; render();
  });
  $('evCount').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    state.evCount = +b.dataset.n; saveSettings();
    [...$('evCount').querySelectorAll('button')].forEach(x => x.classList.toggle('on', x === b));
    render();
  });
  $('obsList').addEventListener('change', e => {
    const id = e.target.dataset.obs; if (!id) return;
    e.target.checked ? state.obs.add(id) : state.obs.delete(id);
    e.target.closest('.obs').classList.toggle('checked', e.target.checked);
    render();
  });
  $('candidates').addEventListener('click', e => {
    const id = e.target.dataset.out; if (!id) return;
    state.manualOut.add(id); render();
  });
  $('eliminated').addEventListener('click', e => {
    const id = e.target.dataset.in; if (!id) return;
    state.manualOut.delete(id); render();
  });
  $('tapBtn').addEventListener('mousedown', tap);
  $('tapReset').addEventListener('click', tapReset);
  $('tapCalib').addEventListener('click', () => {
    const sp = tapStats(); if (!sp) return alert('먼저 발소리를 3번 이상 탭해 주세요.');
    state.stepLen = +(1.7 * state.speedMul / (sp.bpm / 60)).toFixed(3);
    $('stepLen').value = state.stepLen; saveSettings(); render();
  });
  $('stepLen').value = state.stepLen;
  $('stepLen').addEventListener('change', e => { const v = +e.target.value; if (v > 0) { state.stepLen = v; saveSettings(); render(); } });
  $('speedMul').value = String(state.speedMul);
  $('speedMul').addEventListener('change', e => { state.speedMul = +e.target.value; saveSettings(); render(); });
  $('resetAll').addEventListener('click', newGame);
  $('smudgeStart').addEventListener('click', smudgeStart);
  $('smudgeHuntBtn').addEventListener('click', smudgeHunt);
  $('smudgeStop').addEventListener('click', smudgeStop);
  // 창이 포커스일 때 키보드 (브라우저로 열었을 때도 동작)
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space' || e.code === 'KeyT' || e.code === 'F8') { e.preventDefault(); if (!e.repeat) tap(); }
    if (e.code === 'F9') tapReset();
    if (e.code === 'F6' && !window.phasmo) { e.preventDefault(); smudgeStart(); }
    if (e.code === 'F5' && !window.phasmo) { e.preventDefault(); smudgeHunt(); }
    const m = e.code.match(/^Numpad([0-7])$/);
    if (m && !window.phasmo) { +m[1] === 0 ? newGame() : cycleEvidence(EV[+m[1] - 1].key); }
    if (e.code === 'F7' && !window.phasmo) { e.preventDefault(); setMode(isCompact() ? 'full' : 'compact'); }
  });

  // Electron 전용 (오버레이)
  const api = window.phasmo;
  if (api) {
    api.onHotkey(k => {
      if (k === 'tap') tap();
      else if (k === 'reset') tapReset();
      else if (k === 'newgame') newGame();
      else if (k === 'smudge') smudgeStart();
      else if (k === 'hunt') smudgeHunt();
      else if (k.startsWith('ev')) cycleEvidence(EV[+k.slice(2) - 1].key);
    });
    api.onMode(setMode);
    api.onUpdate(info => { updateState = info; renderUpdate(); });
    api.updateStatus().then(info => { updateState = info; renderUpdate(); });
    api.version().then(v => { $('appVer').textContent = 'v' + v; });
    $('compactBtn').onclick = () => api.compact();
    $('closeBtn').onclick = () => api.close();
    $('minBtn').onclick = () => api.hide();
    $('pinBtn').classList.add('on');
    $('pinBtn').onclick = async () => $('pinBtn').classList.toggle('on', await api.togglePin());
    $('opacity').oninput = e => api.setOpacity(e.target.value / 100);
  } else if (!location.search.includes('demo')) {
    document.querySelector('.win-ctrl').style.display = 'none';
  }

  // 미리보기용 예시 데이터 (index.html?demo=compact 또는 ?demo=full)
  const demo = new URLSearchParams(location.search).get('demo');
  if (demo) {
    state.evCount = 3;
    state.ev.emf = 1; state.ev.box = 1; state.ev.freezing = 2;
    state.obs.add('salt_step');
    const now = performance.now();
    state.taps = [0, 1, 2, 3, 4, 5].map(i => now - (5 - i) * 515);
    if (demo === 'compact') document.body.classList.add('compact');
    if (location.search.includes('upd')) { updateState = { state: IS_MAC ? 'available' : 'ready', version: '1.2.0' }; $('appVer').textContent = 'v1.1.0'; renderUpdate(); }
  }
  if (IS_MAC) $('evHint').innerHTML = '클릭 또는 <kbd>⌃</kbd><kbd>⌥</kbd>+<kbd>1</kbd>~<kbd>7</kbd>: 발견 → 없음 → 미확인';

  [...$('evCount').querySelectorAll('button')].forEach(x => x.classList.toggle('on', +x.dataset.n === state.evCount));
  renderSpeedMarks();
  renderObs();
  render();
})();
