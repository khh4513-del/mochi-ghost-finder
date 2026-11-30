(() => {
  const EV = window.EVIDENCE;
  const GH = window.GHOSTS;
  const OBS = window.OBSERVATIONS;
  const $ = id => document.getElementById(id);

  // ---------- 언어 (설정 창에서 변경, 기본 한국어) ----------
  const T = (k, v) => window.I18N.t(k, v);
  const EN = () => window.I18N.lang === 'en';
  const D = window.DATA_EN;
  const evKo = Object.fromEntries(EV.map(e => [e.key, e.name]));
  const SHORT_KO = { emf: 'EMF', box: '주파수', uv: 'UV', orb: '오브', writing: '책', freezing: '온도', dots: 'DOTS' };
  const evN = k => EN() ? D.evidence[k] : evKo[k];          // 증거 이름
  const evS = k => EN() ? D.short[k] : SHORT_KO[k];          // 증거 짧은 이름 (미니 모드)
  const gName = g => EN() ? g.en : g.name;                   // 유령 이름
  const gTip = g => EN() ? D.tips[g.id] : g.tip;             // 유령 특징
  const obsLabel = o => EN() ? D.obs[o.id] : o.label;        // 정황 증거 문구
  const groupName = gr => EN() ? D.groups[gr] : gr;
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
    if (s < 60) return { p: 0, t: T('sm.p0') };
    if (s < 90) return { p: 1, t: T('sm.p1') };
    if (s < 180) return { p: 2, t: T('sm.p2') };
    return { p: 3, t: T('sm.p3') };
  }
  // 헌팅이 시작된 시간으로 판정하고, 맞는 정황 증거를 자동 체크
  function smudgeVerdict(s) {
    if (s < 57) return { warn: true, t: T('sm.miss', { s: Math.floor(s) }) };
    if (s < 87) return { obs: 'smudge_60', t: T('sm.demon', { s: Math.floor(s) }) };
    if (s < 90) return { warn: true, t: T('sm.edge90', { s: Math.floor(s) }) };
    if (s < 177) return { obs: 'smudge_early', t: T('sm.notSpirit', { s: Math.floor(s) }) };
    return { warn: true, t: T('sm.edge180', { s: Math.floor(s) }) };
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
    const ph = on ? smudgePhase(s) : { p: '', t: T('sm.idle') };
    $('smudgePhase').textContent = on && smudge.hunt != null ? T('sm.logged') : ph.t;
    $('smudgePhase').className = `smudge-phase ${on && smudge.hunt == null ? 'p' + ph.p : ''}`;
    $('smudgeHunt').hidden = smudge.hunt == null;
    $('smudgeHunt').style.left = `${(s / SMUDGE_END) * 100}%`;
    const v = on && smudge.hunt != null ? smudgeVerdict(s) : null;
    $('smudgeResult').innerHTML = v ? v.t : '';
    $('smudgeResult').classList.toggle('warn', !!(v && v.warn));
    $('smudgeStart').innerHTML = `🕯 ${T(on ? 'sm.restart' : 'sm.start')} <kbd>F6</kbd>`;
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
    if (s.any) return T('spd.any');
    if (s.unknown) return T('spd.unknown');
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
    if (v < 0.8) return T('spd.crawl');
    if (v < 1.3) return T('spd.vslow');
    if (v < 1.6) return T('spd.slow');
    if (v < 1.85) return T('spd.normal');
    if (v < 2.3) return T('spd.fast');
    if (v < 2.8) return T('spd.vfast');
    return T('spd.ultra');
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
        if (!all.includes(k)) bad.push(T('why.noEv', { ev: evN(k) }));
        else { score += 3; reasons.push({ c: 'good', t: `✓ ${evN(k)}${g.fakeOrb && k === 'orb' ? T('why.fakeOrb') : ''}` }); }
      });
      const foundReal = found.filter(k => g.ev.includes(k)).length;
      if (foundReal > n) bad.push(T('why.tooMany', { n, m: foundReal }));
      const ruledOwn = ruled.filter(k => g.ev.includes(k));
      if (ruledOwn.length > 3 - n) bad.push(T('why.ruled', { list: ruledOwn.map(k => evN(k)).join(', ') }));
      if (n > 0 && g.forced) g.forced.filter(k => ruled.includes(k))
        .forEach(k => bad.push(T('why.forced', { ev: evN(k) })));
      if (g.fakeOrb && ruled.includes('orb')) bad.push(T('why.mimicOrb'));
      if (g.fakeOrb && found.includes('orb') && found.length >= 2)
        reasons.push({ c: 'info', t: T('why.mimicCheck') });

      // 정황 증거
      activeObs.forEach(o => {
        const hit = o.ghosts.includes(g.id);
        if (o.type === 'only') {
          if (!hit) bad.push(T('why.clue', { label: obsLabel(o) }));
          else { score += 6; reasons.push({ c: 'good', t: `★ ${obsLabel(o)}` }); }
        } else if (o.type === 'exclude') {
          if (hit) bad.push(T('why.clue', { label: obsLabel(o) }));
        } else if (hit) {
          score += 3; reasons.push({ c: 'good', t: `• ${obsLabel(o)}` });
        }
      });

      // 발소리
      let speedState = null;
      if (sp) {
        speedState = speedMatch(g, sp.base);
        const v = sp.base.toFixed(2);
        if (speedState === 'match') { score += 3; reasons.push({ c: 'good', t: T('why.spdMatch', { v, opt: speedOptions(g) }) }); }
        else if (speedState === 'unknown') reasons.push({ c: 'info', t: T('why.spdUnknown', { v }) });
        else if (speedState === 'los') reasons.push({ c: 'warn', t: T('why.spdLos', { v, opt: speedOptions(g) }) });
        else { score -= 4; reasons.push({ c: 'bad', t: T('why.spdMiss', { v, opt: speedOptions(g) }) }); }
      }

      if (state.manualOut.has(g.id)) bad.push(T('why.manual'));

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
      const st = s === 1 ? T('ev.found') : s === 2 ? T('ev.ruled') : (!possibleEv.has(e.key) ? T('ev.none') : '');
      return `<button class="ev-btn ${cls}" data-k="${e.key}"><span class="num">${i + 1}</span><span class="ico">${e.icon}</span>${evN(e.key)}<span class="st">${st}</span></button>`;
    }).join('');
    return possibleEv;
  }

  // ---------- 게임용 미니 모드 ----------
  const isCompact = () => document.body.classList.contains('compact');
  let nextEvText = '';   // 다음 추천 증거 (전체 화면에서 계산해 미니 모드에도 표시)
  function renderCompact(results, possibleEv) {
    if (!isCompact()) return;
    const alive = results.filter(r => r.ok).sort((a, b) => b.score - a.score);
    const sp = tapStats();
    const evRow = EV.map((e, i) => {
      const s = state.ev[e.key];
      const cls = s === 1 ? 'found' : s === 2 ? 'ruled' : (!possibleEv.has(e.key) ? 'impossible' : '');
      return `<span class="${cls}">${evS(e.key)}<i>${i + 1}</i></span>`;
    }).join('');
    const MAX = 5;
    const list = alive.slice(0, MAX).map((r, i) => {
      // 증거는 위 칸에 이미 보이므로 정황·속도만 짧게
      const spd = { match: T('cv.spdMatch'), los: T('cv.spdLos'), miss: T('cv.spdMiss'), unknown: T('cv.spdUnknown') }[r.speedState] || '';
      const obs = r.reasons.filter(x => /^[★•]/.test(x.t)).map(x => x.t).slice(0, 2);
      const why = [spd, ...obs].filter(Boolean).join(' · ');
      const rem = r.remaining.length && r.remaining.length < 3 ? T('cv.left', { list: r.remaining.map(k => evS(k)).join('·') }) : '';
      return `<li class="${i === 0 && alive.length > 1 && r.score > alive[1].score ? 'top' : ''} ${r.speedState === 'miss' ? 'weak' : ''}">
        <span class="nm">${gName(r.g)}</span> <small>${r.score > 0 ? T('res.score', { n: r.score }) : ''}</small>
        <span class="why">${[why, rem].filter(Boolean).join(' | ') || gTip(r.g)}</span></li>`;
    }).join('');
    const next = nextEvText;
    $('compact').innerHTML = `
      <div class="cv-head"><b>${alive.length === 1 ? T('cv.confirmed', { name: gName(alive[0].g) }) : alive.length ? T('cv.count', { n: alive.length }) : T('cv.none')}</b>
        <span class="cv-speed">${sp ? `♪ ${sp.base.toFixed(2)} m/s` : state.taps.length ? T('cv.tap', { n: state.taps.length }) : ''}</span></div>
      <div class="cv-ev">${evRow}</div>
      ${alive.length > 1 || !alive.length ? `<ul class="cv-list">${list}</ul>` : `<div class="cv-more">💡 ${gTip(alive[0].g)}</div>`}
      ${alive.length > MAX ? `<div class="cv-more">${T('cv.more', { n: alive.length - MAX })}</div>` : ''}
      ${next ? `<div class="cv-next">${T('cv.next', { ev: next })}</div>` : ''}
      ${smudge.start != null ? `<div class="cv-smudge">${compactSmudgeHTML()}</div>` : ''}
      ${updateState.state === 'ready' ? `<div class="cv-update">${T('cv.updReady', { v: updateState.version })}</div>` : ''}
      ${updateState.state === 'available' ? `<div class="cv-update">${T('cv.updAvail', { v: updateState.version })}</div>` : ''}
      <div class="cv-keys">${T(IS_MAC ? 'cv.keysMac' : 'cv.keys')}</div>`;
    if (window.phasmo) window.phasmo.fit($('compact').offsetHeight + 2);
  }
  // ---------- 자동 업데이트 알림 ----------
  let updateState = { state: 'idle' };
  function renderUpdate() {
    const bar = $('updateBar');
    const u = updateState;
    if (u.state === 'downloading') {
      bar.hidden = false;
      bar.innerHTML = T('upd.downloading', { v: u.version || '', p: u.percent != null ? ` (${u.percent}%)` : '…' });
    } else if (u.state === 'ready') {
      bar.hidden = false;
      bar.innerHTML = `${T('upd.ready', { v: u.version })} <button id="installNow">${T('upd.restart')}</button>`;
      $('installNow').onclick = () => window.phasmo.installUpdate();
    } else if (u.state === 'available') {
      // 맥: 자동 설치 대신 다운로드 페이지 안내
      bar.hidden = false;
      bar.innerHTML = `${T('upd.avail', { v: u.version })} <button id="installNow">${T('upd.get')}</button>`;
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
      $('tapClass').textContent = state.taps.length ? T('fs.more', { n: 3 - state.taps.length }) : '-';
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
    const chips = g.ev.map(k => `<span class="chip ${state.ev[k] === 1 ? 'found' : ''}">${evN(k)}</span>`).join('')
      + (g.fakeOrb ? `<span class="chip fake ${state.ev.orb === 1 ? 'found' : ''}">${evS('orb')}${T('why.fakeOrb')}</span>` : '');
    const rs = r.reasons.slice();
    if (r.remaining.length && r.remaining.length < 3)
      rs.push({ c: 'info', t: T('res.remaining', { list: r.remaining.map(k => evN(k)).join(', ') }) });
    rs.push({ c: 'info', t: `💡 ${gTip(g)}` });
    return `<div class="card ${top ? 'top' : ''} ${r.speedState === 'miss' ? 'weak' : ''}">
      <div class="card-head"><span class="card-name">${gName(g)}</span>${EN() ? '' : `<span class="card-en">${g.en}</span>`}
        <span class="card-score">${r.score > 0 ? T('res.score', { n: r.score }) : ''}</span>
        <button class="card-x" data-out="${g.id}" title="${T('res.exclude')}">✕</button></div>
      <div class="chips">${chips}</div>
      <ul class="reasons">${rs.map(x => `<li class="${x.c}">${x.t}</li>`).join('')}</ul>
    </div>`;
  }

  function renderResults(results) {
    const alive = results.filter(r => r.ok).sort((a, b) => b.score - a.score);
    const dead = results.filter(r => !r.ok);

    $('resultSummary').textContent = alive.length === 1 ? T('res.confirmed') : T('res.count', { n: alive.length });
    $('candidates').innerHTML = alive.length
      ? alive.map((r, i) => cardHTML(r, i === 0 && (alive.length === 1 || r.score > alive[1].score))).join('')
      : `<div class="empty">${T('res.empty')}</div>`;

    // 다음에 확인할 증거: 후보를 가장 반반으로 나누는 증거
    const unknown = EV.filter(e => state.ev[e.key] === 0);
    let best = null;
    if (alive.length > 1) unknown.forEach(e => {
      const has = alive.filter(r => r.g.ev.includes(e.key) || (r.g.fakeOrb && e.key === 'orb')).length;
      if (has === 0 || has === alive.length) return;
      const balance = Math.abs(alive.length / 2 - has);
      if (!best || balance < best.balance) best = { e, has, balance };
    });
    nextEvText = best ? `${best.e.icon} ${evN(best.e.key)}` : '';
    $('nextEvidence').innerHTML = best
      ? T('res.next', { ev: nextEvText, a: best.has, b: alive.length - best.has })
      : '';

    $('elimSummary').textContent = T('res.elim', { n: dead.length });
    $('eliminated').innerHTML = dead.map(r => `<div class="elim-row"><b>${gName(r.g)}</b><span>${r.bad[0]}</span>
      ${state.manualOut.has(r.g.id) ? `<button data-in="${r.g.id}">${T('res.restore')}</button>` : ''}</div>`).join('');
  }

  function renderObs() {
    const groups = [...new Set(OBS.map(o => o.group))];
    const tagOf = o => o.type === 'only' ? T('obs.only') : o.type === 'exclude' ? T('obs.exclude') : o.ghosts.map(id => gName(GH.find(g => g.id === id))).join('·');
    $('obsList').innerHTML = groups.map(gr => `<div class="obs-group"><h3>${groupName(gr)}</h3>${
      OBS.filter(o => o.group === gr).map(o => {
        const on = state.obs.has(o.id);
        const tag = o.type === 'hint' ? tagOf(o) : `${tagOf(o)}: ${o.ghosts.filter(x => x !== 'mimic').map(id => gName(GH.find(g => g.id === id))).join('·')}`;
        return `<label class="obs t-${o.type} ${on ? 'checked' : ''}"><input type="checkbox" data-obs="${o.id}" ${on ? 'checked' : ''}>${obsLabel(o)}<span class="tag">${tag}</span></label>`;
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
    const sp = tapStats(); if (!sp) return alert(T('fs.calibAlert'));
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

  // ---------- 설정 창 / 언어 ----------
  function applyLanguage() {
    window.I18N.apply();
    $('evHint').innerHTML = T(IS_MAC ? 'ev.hintMac' : 'ev.hint');
    [...$('langSeg').querySelectorAll('button')].forEach(b => b.classList.toggle('on', b.dataset.lang === window.I18N.lang));
    renderSmudge(); renderObs(); renderUpdate();   // renderUpdate 안에서 전체 render()도 함
  }
  const openSettings = on => { $('settings').hidden = !on; };
  $('settingsBtn').addEventListener('click', () => openSettings($('settings').hidden));
  $('settingsClose').addEventListener('click', () => openSettings(false));
  $('settings').addEventListener('click', e => { if (e.target === $('settings')) openSettings(false); });
  $('langSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    window.I18N.set(b.dataset.lang); applyLanguage();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') openSettings(false); });

  [...$('evCount').querySelectorAll('button')].forEach(x => x.classList.toggle('on', +x.dataset.n === state.evCount));
  renderSpeedMarks();
  applyLanguage();
})();
