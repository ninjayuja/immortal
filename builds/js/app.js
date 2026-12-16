/* ============================================================
   디아블로 이모탈 커뮤니티 빌드 — diablo.tv/builds 한국어 미러
   단일 페이지 앱: 해시 라우팅 (#/build/:id, #/create, #/edit/:id, #b=공유)
   저장: 브라우저 localStorage 전용 (서버 DB/외부 API 키 없음)
   ============================================================ */
(function () {
  'use strict';

  const DB = window.DB;
  const STORE_KEY = 'diabloBuilds.myBuilds.v1';

  // ---------------------------------------------------------- lookups
  const classById = {};
  const classByKey = {};
  DB.classes.forEach(c => { classById[c.id] = c; classByKey[c.key] = c; });
  const buildsById = {};
  DB.builds.forEach(b => { buildsById[b.id] = b; });
  const metricByKey = {};
  DB.metrics.forEach(m => { metricByKey[m.key] = m; });
  const catByKey = {};
  DB.categories.forEach(c => { catByKey[c.key] = c; });

  const TONE_KO = { weak: '약함', average: '보통', strong: '강함' };

  // ---------------------------------------------------------- utils
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function dateKo(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}.${m}.${dd}`;
  }
  function toneOf(v) {
    if (v === 'strong') return 'green';
    if (v === 'average') return 'yellow';
    if (v === 'weak') return 'red';
    return 'empty';
  }
  function highlightNums(escaped) {
    return escaped.replace(/(\+?\d+(?:\.\d+)?%?)/g, '<span class="num">$1</span>');
  }
  function numHighlight(text) {
    return highlightNums(esc(text || ''));
  }
  function cls(build) {
    return classById[build && build.classId] || { id: 0, key: 'unknown', en: 'Unknown', ko: '알 수 없는 직업', icon: 'assets/img/all.png' };
  }
  function essenceOf(id) { return DB.essences[String(id)] || null; }
  function skillOf(id) { return DB.skills[String(id)] || null; }
  function gemOf(id) { return DB.gems[String(id)] || null; }
  function setOf(name) { return DB.sets[name] || null; }
  function paragonOf(id) { return DB.paragons[String(id)] || null; }

  function imgTag(src, alt, clsName, extra) {
    return `<img src="${esc(src)}" alt="${esc(alt || '')}" class="${clsName || ''}" loading="lazy" ${extra || ''} onerror="this.style.visibility='hidden'">`;
  }

  // ---------------------------------------------------------- toast
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { el.hidden = true; }, 220);
    }, 2200);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fall through to legacy copy */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------- my builds storage
  function loadMyBuilds() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(b => b && typeof b === 'object' && b.id) : [];
    } catch (e) { return []; }
  }
  function saveMyBuilds(arr) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(arr)); return true; }
    catch (e) { showToast('브라우저 저장 공간에 저장하지 못했습니다.'); return false; }
  }
  function findAnyBuild(id) {
    if (buildsById[id]) return buildsById[id];
    return loadMyBuilds().find(b => b.id === id) || null;
  }

  // ---------------------------------------------------------- share encoding
  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function b64urlDecode(s) {
    let t = s.replace(/-/g, '+').replace(/_/g, '/');
    while (t.length % 4) t += '=';
    const bin = atob(t);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  function compactBuildForShare(b) {
    return {
      v: 1, name: b.name || '', classId: Number(b.classId) || 1, author: b.author || '',
      pvp: !!b.pvp, pve: !!b.pve, leveling: !!b.leveling,
      categories: b.categories || [], description: b.description || '',
      essences: b.essences || {}, sets: b.sets || {}, gems: b.gems || [], skills: b.skills || [],
      paragon: b.paragon || {}, evaluation: b.evaluation || null,
      createdAt: b.createdAt || new Date().toISOString(),
    };
  }
  function encodeShare(b) {
    return b64urlEncode(JSON.stringify(compactBuildForShare(b)));
  }
  function decodeShare(code) {
    try {
      const obj = JSON.parse(b64urlDecode(code));
      if (!obj || typeof obj !== 'object' || !obj.name) return null;
      if (!classById[Number(obj.classId)]) return null;
      obj.id = 'shared';
      obj.shared = true;
      obj.author = obj.author || '익명';
      obj.popularity = obj.popularity || 0;
      obj.essences = obj.essences && typeof obj.essences === 'object' ? obj.essences : {};
      obj.sets = obj.sets && typeof obj.sets === 'object' ? obj.sets : {};
      obj.gems = Array.isArray(obj.gems) ? obj.gems : [];
      obj.skills = Array.isArray(obj.skills) ? obj.skills : [];
      obj.paragon = obj.paragon && typeof obj.paragon === 'object' ? obj.paragon : {};
      obj.evaluation = obj.evaluation && typeof obj.evaluation === 'object' ? obj.evaluation : null;
      obj.categories = Array.isArray(obj.categories) ? obj.categories : [];
      return obj;
    } catch (e) { return null; }
  }
  function shareUrlFor(b) {
    if (b && b.shared) return location.href;
    if (b && String(b.id).startsWith('my-')) {
      return location.origin + location.pathname + '#b=' + encodeShare(b);
    }
    return location.origin + location.pathname + '#/build/' + encodeURIComponent(b.id);
  }

  // ---------------------------------------------------------- 검색 인덱스
  const hayCache = new Map();
  function haystack(b) {
    if (hayCache.has(b.id) && !b.shared) return hayCache.get(b.id);
    const parts = [b.name, b.author, b.description || '', b.descriptionEn || ''];
    const c = cls(b);
    parts.push(c.ko, c.en);
    Object.values(b.essences || {}).forEach(id => {
      const e = essenceOf(id);
      if (e) parts.push(e.ko, e.en, e.skillKo, e.skillEn, e.desc);
    });
    Object.keys(b.sets || {}).forEach(n => {
      const s = setOf(n);
      parts.push(n, s ? s.ko : '');
    });
    (b.gems || []).forEach(id => { const g = gemOf(id); if (g) parts.push(g.ko, g.en); });
    (b.skills || []).forEach(id => { const s = skillOf(id); if (s) parts.push(s.ko, s.en); });
    const pd = b.paragon || {};
    (pd.normalIds || []).concat(pd.legendId ? [pd.legendId] : []).forEach(id => {
      const p = paragonOf(id); if (p) parts.push(p.ko, p.en);
    });
    if (pd.treeKo) parts.push(pd.treeKo, pd.treeEn || '');
    if (b.evaluation) {
      (b.evaluation.counters || []).forEach(x => parts.push(x));
    }
    const s = parts.filter(Boolean).join(' ').toLowerCase();
    if (!b.shared) hayCache.set(b.id, s);
    return s;
  }

  // ---------------------------------------------------------- list state
  const state = {
    cls: 'all',        // 'all' | class key (wizard, ...)
    query: '',
    cat: 'all',        // 'all' | 'pvp' | 'pve'
    sort: 'popular',   // 'popular' | 'newest' | 'name'
    subcats: [],
    myOnly: false,
  };

  function myBuildsAsList() {
    return loadMyBuilds().map(b => Object.assign({}, b, { isMine: true }));
  }

  function filterBuilds() {
    let list = DB.builds.map(b => Object.assign({}, b, { isMine: false })).concat(myBuildsAsList());
    if (state.myOnly) list = list.filter(b => b.isMine);
    if (state.cls !== 'all') {
      const c = classByKey[state.cls];
      if (c) list = list.filter(b => Number(b.classId) === c.id);
    }
    if (state.cat === 'pvp') list = list.filter(b => b.pvp);
    if (state.cat === 'pve') list = list.filter(b => b.pve);
    if (state.subcats.length) {
      list = list.filter(b => (b.categories || []).some(k => state.subcats.includes(k)));
    }
    const q = state.query.trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      list = list.filter(b => {
        const h = haystack(b);
        return tokens.every(t => h.includes(t));
      });
    }
    if (state.sort === 'newest') {
      list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    } else if (state.sort === 'name') {
      list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    } else {
      list.sort((a, b) => (b.popularity || 0) - (a.popularity || 0) || new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }
    return list;
  }

  // ---------------------------------------------------------- card rendering
  function essenceChipHtml(slot, id) {
    const e = essenceOf(id);
    const slotKo = DB.slots.ko[slot] || '';
    if (!e) return '';
    const sk = e.skillId ? skillOf(e.skillId) : null;
    const icon = sk ? sk.icon : 'assets/img/icon.png';
    const title = `${slotKo} · ${e.ko} (${e.en})${e.skillKo ? ' · ' + e.skillKo : ''}`;
    return `<div class="essence-chip${e.missing ? ' missing' : ''}" title="${esc(title)}">
      ${imgTag(icon, e.skillKo || e.ko, '', 'width="26" height="26"')}
      <span class="ec-name">${esc(e.ko)}</span>
    </div>`;
  }

  function evalBlockHtml(ev) {
    const metrics = (ev && ev.metrics) || {};
    const col = (title, keys) => {
      const rows = keys.map(k => {
        const m = metricByKey[k];
        return `<div class="eval-row"><span class="dot ${toneOf(metrics[k])}"></span><span class="ev-label">${esc(m.ko)}<small>${esc(m.en)}</small></span></div>`;
      }).join('');
      return `<section class="eval-col"><h4 class="eval-head">${esc(title)}</h4>${rows}</section>`;
    };
    const g1 = DB.metrics.filter(m => m.group === 'pvpve').map(m => m.key);
    const g2 = DB.metrics.filter(m => m.group === 'pvp').map(m => m.key);
    return `<div class="eval-block"><div class="eval-cols">
      ${col('PVP & PVE', g1)}${col('PVP', g2)}
    </div></div>`;
  }

  function setRowHtml(b) {
    const entries = Object.entries(b.sets || {}).filter(([, n]) => Number(n) > 0);
    if (!entries.length) return '';
    const pills = entries.slice(0, 4).map(([name, count]) => {
      const s = setOf(name) || { ko: name, en: name, icon: 'assets/img/icon.png' };
      return `<span class="set-pill" title="${esc(s.ko + ' (' + s.en + ') ×' + count)}">
        ${imgTag(s.icon, s.ko, '', 'width="22" height="22"')}
        <span class="set-name">${esc(s.ko)}</span><span class="set-x">×${esc(count)}</span>
      </span>`;
    }).join('');
    return `<div class="set-row">${pills}</div>`;
  }

  function cardHtml(b) {
    const c = cls(b);
    const badges = [];
    if (b.verified) badges.push('<span class="badge badge-verified">검증</span>');
    if (b.isMine) badges.push('<span class="badge badge-mine">내 빌드</span>');
    if (b.pve) badges.push('<span class="badge badge-pve">PvE</span>');
    if (b.pvp) badges.push('<span class="badge badge-pvp">PvP</span>');
    if (b.leveling) badges.push('<span class="badge badge-lv">입문</span>');
    const chips = DB.slots.order.map(slot => {
      const id = (b.essences || {})[slot];
      return id ? essenceChipHtml(slot, id) : '';
    }).join('');
    const href = '#/build/' + encodeURIComponent(b.id);
    return `<a class="card" href="${href}" data-build-id="${esc(b.id)}" aria-label="${esc(`[${c.ko}] ${b.name}`)}">
      <div class="card-inner">
        <div class="card-head">
          ${imgTag(c.icon, c.ko, 'card-class-icon')}
          <div class="card-head-main" style="min-width:0">
            <div class="card-title-row">
              <h3 class="card-title" title="${esc(b.name)}">${esc(b.name || '이름 없는 빌드')}</h3>
              <div class="card-badges">${badges.join('')}</div>
            </div>
          </div>
        </div>
        <div class="card-meta">
          <span class="author">by ${esc(b.author || '익명')}</span>
          <span class="views">조회수 <b>${Number(b.popularity) || 0}</b></span>
          <span class="date">${esc(dateKo(b.createdAt))}</span>
        </div>
        <div class="essence-grid">${chips}</div>
        ${setRowHtml(b)}
        ${evalBlockHtml(b.evaluation)}
      </div>
    </a>`;
  }

  // ---------------------------------------------------------- list view
  function classFilterHtml() {
    const all = `<button type="button" class="class-btn${state.cls === 'all' ? ' active' : ''}" data-cls="all" aria-pressed="${state.cls === 'all'}">
        ${imgTag('assets/img/all.png', '전체', '')}
        <span class="class-ko">전체</span>
      </button>`;
    const rest = DB.classes.map(c => {
      const active = state.cls === c.key;
      return `<button type="button" class="class-btn${active ? ' active' : ''}" data-cls="${esc(c.key)}" aria-pressed="${active}" title="${esc(c.ko + ' (' + c.en + ')')}">
        ${imgTag(c.icon, c.ko, '')}
        <span class="class-ko">${esc(c.ko)}</span>
      </button>`;
    }).join('');
    return all + rest;
  }

  function subcatHtml() {
    return DB.categories.map(c => {
      const on = state.subcats.includes(c.key);
      return `<button type="button" class="subcat ${c.kind}${on ? ' active' : ''}" data-subcat="${esc(c.key)}" aria-pressed="${on}" title="${esc(c.en)}">${esc(c.ko)}</button>`;
    }).join('');
  }

  function renderList() {
    document.title = '디아블로 이모탈 커뮤니티 빌드 — diablo.tv/builds 한국어 미러';
    setActiveNav('list');
    const myCount = loadMyBuilds().length;
    document.getElementById('main').innerHTML = `
      <div class="page">
        <h1 class="page-title">커뮤니티 빌드</h1>
        <p class="page-sub"><b>diablo.tv/builds</b> 한국어 미러 · 10개 직업 <b>${DB.builds.length}</b>개 빌드 · 2026.12.16 기준</p>

        <div class="class-filter" role="tablist" aria-label="직업 필터">${classFilterHtml()}</div>

        <div class="toolbar">
          <div class="search-row">
            <div class="search-box">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.3-4.3"></path></svg>
              <input id="searchInput" class="search-input" type="search" autocomplete="off"
                placeholder="빌드명 · 작성자 · 정수 · 세트 · 스킬 · 보석 검색…" value="${esc(state.query)}" aria-label="빌드 검색" />
              <button type="button" id="searchClear" class="search-clear${state.query ? ' show' : ''}" aria-label="검색어 지우기">×</button>
            </div>
            <button type="button" id="myBuildsBtn" class="btn btn-my${state.myOnly ? ' active' : ''}" aria-pressed="${state.myOnly}">내 빌드${myCount ? ' ' + myCount : ''}</button>
            <a class="btn btn-gold" href="#/create">＋ 빌드 만들기</a>
          </div>

          <div class="filter-row">
            <div class="filter-group">
              <span class="filter-label">카테고리</span>
              <div class="seg" role="group" aria-label="카테고리 필터">
                <button type="button" data-cat="all" class="${state.cat === 'all' ? 'active' : ''}">전체</button>
                <button type="button" data-cat="pvp" data-v="pvp" class="${state.cat === 'pvp' ? 'active' : ''}">PvP</button>
                <button type="button" data-cat="pve" data-v="pve" class="${state.cat === 'pve' ? 'active' : ''}">PvE</button>
              </div>
            </div>
            <div class="filter-group">
              <label class="filter-label" for="sortSel">정렬</label>
              <select id="sortSel" class="ctl" aria-label="정렬">
                <option value="popular"${state.sort === 'popular' ? ' selected' : ''}>조회수순</option>
                <option value="newest"${state.sort === 'newest' ? ' selected' : ''}>최신순</option>
                <option value="name"${state.sort === 'name' ? ' selected' : ''}>이름순</option>
              </select>
            </div>
          </div>

          <div class="subcats" aria-label="세부 카테고리">
            <span class="filter-label" style="margin-right:2px">세부</span>
            ${subcatHtml()}
          </div>
        </div>

        <p class="result-line" id="resultLine"></p>
        <div class="grid" id="buildGrid"></div>
      </div>`;

    wireList();
    renderGrid();
  }

  function renderGrid() {
    const grid = document.getElementById('buildGrid');
    const line = document.getElementById('resultLine');
    if (!grid) return;
    const list = filterBuilds();
    if (!list.length) {
      grid.innerHTML = `<div class="empty-state"><b>조건에 맞는 빌드가 없습니다</b>검색어나 필터를 바꿔 보세요.${state.myOnly ? '<br>아직 저장한 내 빌드가 없다면 <a href="#/create">＋ 빌드 만들기</a>로 첫 빌드를 만들어 보세요.' : ''}</div>`;
    } else {
      grid.innerHTML = list.map(cardHtml).join('');
    }
    if (line) {
      line.innerHTML = state.myOnly
        ? `내 빌드 <b>${list.length}</b>개 (이 브라우저에 저장됨)`
        : `빌드 <b>${list.length}</b>개 표시 중 · 전체 <b>${DB.builds.length + loadMyBuilds().length}</b>개`;
    }
  }

  function wireList() {
    const main = document.getElementById('main');
    main.querySelectorAll('.class-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cls = btn.getAttribute('data-cls');
        main.querySelectorAll('.class-btn').forEach(x => {
          const on = x === btn;
          x.classList.toggle('active', on);
          x.setAttribute('aria-pressed', on);
        });
        renderGrid();
      });
    });
    const input = document.getElementById('searchInput');
    const clear = document.getElementById('searchClear');
    if (input) {
      input.addEventListener('input', () => {
        state.query = input.value;
        clear.classList.toggle('show', !!state.query);
        renderGrid();
      });
    }
    if (clear) {
      clear.addEventListener('click', () => {
        state.query = '';
        input.value = '';
        clear.classList.remove('show');
        renderGrid();
        input.focus();
      });
    }
    const myBtn = document.getElementById('myBuildsBtn');
    if (myBtn) {
      myBtn.addEventListener('click', () => {
        state.myOnly = !state.myOnly;
        myBtn.classList.toggle('active', state.myOnly);
        myBtn.setAttribute('aria-pressed', state.myOnly);
        renderGrid();
      });
    }
    main.querySelectorAll('.seg button[data-cat]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cat = btn.getAttribute('data-cat');
        main.querySelectorAll('.seg button[data-cat]').forEach(x => x.classList.toggle('active', x === btn));
        renderGrid();
      });
    });
    const sortSel = document.getElementById('sortSel');
    if (sortSel) sortSel.addEventListener('change', () => { state.sort = sortSel.value; renderGrid(); });
    main.querySelectorAll('.subcat').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.getAttribute('data-subcat');
        if (state.subcats.includes(k)) state.subcats = state.subcats.filter(x => x !== k);
        else state.subcats = state.subcats.concat([k]);
        btn.classList.toggle('active', state.subcats.includes(k));
        btn.setAttribute('aria-pressed', state.subcats.includes(k));
        renderGrid();
      });
    });
  }

  // ---------------------------------------------------------- summary text
  function metricSummary(b, group) {
    const ev = b.evaluation || {};
    const metrics = ev.metrics || {};
    return DB.metrics.filter(m => m.group === group).map(m => {
      const v = metrics[m.key];
      return `${m.ko} ${TONE_KO[v] || '미평가'}`;
    }).join(' · ');
  }

  function buildSummary(b) {
    const c = cls(b);
    const L = [];
    const flags = [];
    if (b.pvp) flags.push('PvP');
    if (b.pve) flags.push('PvE');
    if (b.leveling) flags.push('입문');
    L.push(`⚔️ [${c.ko}] ${b.name || '이름 없는 빌드'}`);
    L.push(`작성자: ${b.author || '익명'} · 조회수 ${Number(b.popularity) || 0} · ${dateKo(b.createdAt) || '-'}${flags.length ? ' · ' + flags.join('/') : ''}`);
    L.push('');
    L.push('■ 정수 8부위');
    DB.slots.order.forEach(slot => {
      const id = (b.essences || {})[slot];
      if (!id) return;
      const e = essenceOf(id);
      if (!e) return;
      L.push(`- ${DB.slots.ko[slot]}: ${e.ko} (${e.en})${e.skillKo ? ' · ' + e.skillKo : ''}`);
    });
    const setEntries = Object.entries(b.sets || {}).filter(([, n]) => Number(n) > 0);
    L.push('');
    L.push('■ 세트');
    if (setEntries.length) {
      setEntries.forEach(([name, n]) => {
        const s = setOf(name);
        L.push(`- ${s ? s.ko : name} (${s ? s.en : name}) ×${n}`);
      });
    } else L.push('- 없음');
    L.push('');
    L.push('■ 전설 보석');
    const gems = (b.gems || []).map(id => gemOf(id)).filter(Boolean);
    if (gems.length) L.push(gems.map(g => `${g.ko}(${g.stars}★)`).join(', '));
    else L.push('- 없음');
    L.push('');
    L.push('■ 스킬');
    const skills = (b.skills || []).map(id => skillOf(id)).filter(Boolean);
    L.push(skills.length ? skills.map(s => s.ko).join(', ') : '- 없음');
    L.push('');
    L.push('■ 정복자');
    const pd = b.paragon || {};
    const treeNode = (pd.normalIds || []).map(id => paragonOf(id)).find(Boolean);
    const tree = treeNode ? { ko: treeNode.treeKo, en: treeNode.treeEn } : null;
    const nodes = (pd.normalIds || []).map(id => paragonOf(id)).filter(Boolean);
    const legend = pd.legendId ? paragonOf(pd.legendId) : null;
    if (tree || nodes.length || legend) {
      L.push(`- ${tree ? tree.ko : '트리'}: ${nodes.map(n => n.ko).join(', ') || '없음'}${legend ? ` + 전설: ${legend.ko}` : ''}`);
    } else L.push('- 없음');
    L.push('');
    L.push('■ 작성자 평가');
    if (b.evaluation && Object.keys(b.evaluation.metrics || {}).length) {
      L.push(`PVP&PVE: ${metricSummary(b, 'pvpve')}`);
      L.push(`PVP: ${metricSummary(b, 'pvp')}`);
    } else L.push('- 평가 없음');
    const counters = (b.evaluation && b.evaluation.counters) || [];
    if (counters.length) {
      L.push('');
      L.push('■ 카운터 공략');
      counters.forEach(c2 => {
        String(c2).split('\n').filter(x => x.trim()).forEach(line => L.push(`- ${line.trim().replace(/^-+\s*/, '')}`));
      });
    }
    if (b.description && b.description.trim()) {
      L.push('');
      L.push('■ 추가 설명');
      L.push(b.description.trim());
    }
    L.push('');
    if (buildsById[b.id]) L.push(`원본: https://diablo.tv/builds/${b.id}`);
    L.push(`한국어 미러: ${shareUrlFor(b)}`);
    return L.join('\n');
  }

  // ---------------------------------------------------------- detail view
  function badgesHtml(b, opts) {
    const o = opts || {};
    const out = [];
    if (b.verified) out.push('<span class="badge badge-verified">검증</span>');
    if (o.shared) out.push('<span class="badge badge-shared">공유받은 빌드</span>');
    else if (b.isMine) out.push('<span class="badge badge-mine">내 빌드</span>');
    if (b.pve) out.push('<span class="badge badge-pve">PvE</span>');
    if (b.pvp) out.push('<span class="badge badge-pvp">PvP</span>');
    if (b.leveling) out.push('<span class="badge badge-lv">입문</span>');
    return out.join('');
  }

  function essenceCardsHtml(b) {
    const cards = [];
    DB.slots.order.forEach(slot => {
      const id = (b.essences || {})[slot];
      if (!id) return;
      const e = essenceOf(id);
      if (!e) return;
      const sk = e.skillId ? skillOf(e.skillId) : null;
      const icon = sk ? sk.icon : 'assets/img/icon.png';
      const desc = e.missing ? esc(e.desc) : highlightNums(esc(e.desc || ''));
      cards.push(`<article class="essence-card" data-slot="${esc(slot)}">
        <div class="ec-top">
          ${imgTag(icon, e.skillKo || e.ko, 'ec-icon')}
          <div style="min-width:0">
            <div class="ec-slot-label">${esc(DB.slots.ko[slot] || '')} · ${esc(DB.slots.en[slot] || '')}</div>
            <div class="ec-ko">${esc(e.ko)}</div>
            <div class="ec-en">${esc(e.en)}</div>
          </div>
        </div>
        <div class="ec-skill">${esc(e.skillKo || '')}${e.skillEn ? ` <small>${esc(e.skillEn)}</small>` : ''}</div>
        <div class="ec-desc">${desc || '<span class="muted">효과 설명이 없습니다.</span>'}</div>
        ${e.descEn ? `<details><summary>영문 원문 보기</summary><div class="en-orig">${esc(e.descEn)}</div></details>` : ''}
      </article>`);
    });
    if (!cards.length) return '<p class="muted">등록된 정수가 없습니다.</p>';
    return `<div class="essence-cards">${cards.join('')}</div>`;
  }

  function skillsHtml(b) {
    const list = (b.skills || []).map(id => skillOf(id)).filter(Boolean);
    if (!list.length) return '<p class="muted">등록된 사용 스킬이 없습니다.</p>';
    return `<div class="icon-strip">${list.map(s => `<div class="skill-tile" title="${esc(s.ko + ' (' + s.en + ')')}">
        <span class="ring">${imgTag(s.icon, s.ko, '')}</span>
        <span class="st-ko">${esc(s.ko)}</span><span class="st-en">${esc(s.en)}</span>
      </div>`).join('')}</div>`;
  }

  function setsDetailHtml(b) {
    const entries = Object.entries(b.sets || {}).filter(([, n]) => Number(n) > 0);
    if (!entries.length) return '<p class="muted">등록된 세트 조합이 없습니다.</p>';
    entries.sort((a, b2) => Number(b2[1]) - Number(a[1]));
    return `<div class="set-detail-grid">${entries.map(([name, count]) => {
      const s = setOf(name) || { ko: name, en: name, icon: 'assets/img/icon.png', bonuses: [] };
      const bonuses = (s.bonuses || []).map(bn => {
        const on = Number(count) >= bn.pieces;
        return `<div class="set-bonus${on ? '' : ' inactive'}"><b>${bn.pieces}세트</b>${esc(bn.desc)}<span class="en-orig">${esc(bn.descEn)}</span></div>`;
      }).join('');
      return `<article class="set-card">
        <div class="set-card-head">
          ${imgTag(s.icon, s.ko, '')}
          <div><div class="set-ko">${esc(s.ko)}</div><div class="set-en">${esc(s.en)}</div></div>
          <span class="set-count">×${esc(count)}</span>
        </div>
        ${bonuses}
      </article>`;
    }).join('')}</div>`;
  }

  function gemsHtml(b) {
    const gems = b.gems || [];
    const tiles = [];
    for (let i = 0; i < Math.max(8, gems.length); i++) {
      const g = gems[i] ? gemOf(gems[i]) : null;
      if (!g) {
        tiles.push(`<article class="gem-card" style="opacity:.45"><div class="gem-img-wrap"><div style="width:52px;height:52px;border-radius:10px;border:1px dashed var(--border);display:grid;place-items:center;color:var(--muted-2)">—</div></div><div style="min-width:0"><div class="gem-name">빈 슬롯</div><div class="gem-en">전설 보석 ${i + 1}</div></div></article>`);
        continue;
      }
      tiles.push(`<article class="gem-card">
        <div class="gem-img-wrap">
          ${imgTag(g.image, g.ko, '')}
          <span class="gem-stars">${esc(g.stars)}★</span>
        </div>
        <div style="min-width:0">
          <div class="gem-name">${esc(g.ko)}</div>
          <div class="gem-en">${esc(g.en)}</div>
          <div class="gem-desc">${numHighlight(g.desc)}</div>
          ${g.descEn ? `<button type="button" class="gem-more" data-act="toggle-gem">설명 더 보기</button>` : ''}
        </div>
      </article>`);
    }
    return `<div class="gem-grid">${tiles.join('')}</div>`;
  }

  function paragonHtml(b) {
    const pd = b.paragon || {};
    const nodes = (pd.normalIds || []).map(id => paragonOf(id)).filter(Boolean);
    const legend = pd.legendId ? paragonOf(pd.legendId) : null;
    if (!nodes.length && !legend) return '<p class="muted">등록된 정복자 트리가 없습니다.</p>';
    let treeKo = '정복자', treeEn = 'Paragon';
    if (pd.treeKo) { treeKo = pd.treeKo; treeEn = pd.treeEn || ''; }
    else if (nodes[0]) { treeKo = nodes[0].treeKo; treeEn = nodes[0].treeEn; }
    const nodeHtml = (p, extra) => `<div class="paragon-node${extra ? ' ' + extra : ''}" title="${esc(p.ko + ' (' + p.en + ')')}">
        ${imgTag(p.icon || 'assets/img/icon.png', p.ko, '')}
        <div><div class="pn-ko">${esc(p.ko)}</div><div class="pn-en">${esc(p.en)}</div></div>
      </div>`;
    return `<div class="paragon-wrap">
      <div class="paragon-box">
        <div class="paragon-tree-head">
          <span class="pt-name">${esc(treeKo)}${treeEn ? ` <small class="muted" style="font-weight:500;font-size:11px">${esc(treeEn)}</small>` : ''}</span>
          <span class="pt-count">${nodes.length}/5${legend ? ' + 1/1' : ''}</span>
        </div>
        <div class="paragon-nodes">${nodes.map(n => nodeHtml(n)).join('') || '<span class="muted">선택한 노드 없음</span>'}</div>
      </div>
      <div class="paragon-box">
        <div class="paragon-tree-head">
          <span class="pt-name">전설 기술 <small class="muted" style="font-weight:500;font-size:11px">Legendary Skills</small></span>
          <span class="pt-count">${legend ? '1/1' : '0/1'}</span>
        </div>
        <div class="paragon-nodes">${legend ? nodeHtml(legend, 'legend') : '<span class="muted">선택한 전설 기술 없음</span>'}</div>
      </div>
    </div>`;
  }

  function evaluationHtml(b) {
    const ev = b.evaluation;
    if (!ev || (!Object.keys(ev.metrics || {}).length && !(ev.counters || []).length)) {
      return '<div class="text-box"><p class="muted" style="margin:0">작성자 평가가 등록되지 않은 빌드입니다.</p></div>';
    }
    const metrics = ev.metrics || {};
    const panel = (title, group) => `<div class="eval-panel"><h4>${esc(title)}</h4>${DB.metrics.filter(m => m.group === group).map(m => {
      const v = metrics[m.key];
      return `<div class="eval-metric">
        <div class="em-label">${esc(m.ko)}<small>${esc(m.en)}</small></div>
        <div class="eval-bar">
          ${['weak', 'average', 'strong'].map(k => `<span class="eval-pill ${k}${v === k ? ' on' : ''}">${TONE_KO[k]}</span>`).join('')}
        </div>
      </div>`;
    }).join('')}</div>`;
    const tc = ev.teamContext;
    const tcHtml = tc ? `<div class="eval-panel" style="margin-top:12px"><h4>상대 전력별 강점 <small class="muted" style="font-weight:500;font-size:11px">적 팀이…</small></h4>
      <div class="team-context">
        <div class="tc-item ${tc.weaker || 'empty'}"><b>적이 약할 때</b><span>${TONE_KO[tc.weaker] || '미평가'}</span></div>
        <div class="tc-item ${tc.equal || 'empty'}"><b>동급일 때</b><span>${TONE_KO[tc.equal] || '미평가'}</span></div>
        <div class="tc-item ${tc.stronger || 'empty'}"><b>적이 강할 때</b><span>${TONE_KO[tc.stronger] || '미평가'}</span></div>
      </div></div>` : '';
    return `<div class="eval-detail">${panel('PVP & PVE', 'pvpve')}${panel('PVP', 'pvp')}</div>${tcHtml}`;
  }

  function countersHtml(b) {
    const counters = (b.evaluation && b.evaluation.counters) || [];
    if (!counters.length) return '<p class="muted">등록된 카운터 공략이 없습니다.</p>';
    const items = [];
    counters.forEach(c => {
      String(c).split('\n').map(x => x.trim()).filter(Boolean).forEach(line => {
        items.push(`<li>${esc(line.replace(/^-+\s*/, ''))}</li>`);
      });
    });
    return `<ul class="counter-list">${items.join('')}</ul>`;
  }

  function descriptionHtml(b) {
    const ko = (b.description || '').trim();
    const en = (b.descriptionEn || '').trim();
    if (!ko && !en) return '<div class="text-box"><p class="muted" style="margin:0">추가 설명이 없습니다.</p></div>';
    return `<div class="text-box">
      <div class="desc-ko">${esc(ko || '한국어 설명이 없습니다. 영문 원문을 확인하세요.')}</div>
      ${en ? `<details><summary>영문 원문 보기</summary><div class="en-orig">${esc(en)}</div></details>` : ''}
    </div>`;
  }

  function renderDetail(build, opts) {
    const o = opts || {};
    const c = cls(build);
    document.title = `${build.name || '빌드'} · [${c.ko}] · 디아블로 이모탈 커뮤니티 빌드`;
    setActiveNav('');
    const isMine = !!build.isMine || String(build.id).startsWith('my-');
    const isShared = !!build.shared;
    const cats = (build.categories || []).map(k => catByKey[k]).filter(Boolean);

    const sharedBanner = isShared ? `<div class="shared-banner">
        <span>🔗 공유 링크로 열린 빌드입니다. 이 브라우저에는 아직 저장되지 않았습니다.</span>
        <span style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-gold btn-sm" data-act="save-shared">💾 내 빌드로 저장</button>
          <a class="btn btn-sm" href="#/">목록으로</a>
        </span>
      </div>` : '';

    const actions = [];
    actions.push(`<button type="button" class="btn btn-gold" data-act="copy-summary">📋 단톡방 복사용 요약</button>`);
    actions.push(`<button type="button" class="btn" data-act="copy-link">🔗 공유 링크 복사</button>`);
    if (isMine) {
      actions.push(`<a class="btn" href="#/edit/${encodeURIComponent(build.id)}">✏️ 수정</a>`);
      actions.push(`<button type="button" class="btn btn-danger" data-act="delete-mine">🗑 삭제</button>`);
    }

    document.getElementById('main').innerHTML = `
      <div class="page">
        <div class="back-row">
          <div class="breadcrumb"><a href="#/">← 커뮤니티 빌드 목록</a></div>
        </div>
        ${sharedBanner}
        <section class="detail-card">
          <div class="detail-head">
            ${imgTag(c.icon, c.ko, 'detail-class-icon')}
            <div class="detail-head-main">
              <div class="detail-class-name">${esc(c.ko)} <small>${esc(c.en)}</small></div>
              <h1 class="detail-title">${esc(build.name || '이름 없는 빌드')}</h1>
              <div class="detail-meta">
                ${badgesHtml(build, { shared: isShared })}
                <span>작성자 <b>${esc(build.author || '익명')}</b></span>
                <span>조회수 <b>${Number(build.popularity) || 0}</b></span>
                <span>등록 <b>${esc(dateKo(build.createdAt) || '-')}</b></span>
              </div>
              ${cats.length ? `<div class="card-cats" style="margin-top:6px">${cats.map(k => `<span class="cat-tag">${esc(k.ko)}</span>`).join('')}</div>` : ''}
              <div class="detail-actions">${actions.join('')}</div>
            </div>
          </div>
        </section>

        <h2 class="section-title">선택 정수 8부위 <small>Selected Essences</small></h2>
        ${essenceCardsHtml(build)}

        <h2 class="section-title">사용 스킬 <small>Skills</small></h2>
        ${skillsHtml(build)}

        <h2 class="section-title">세트 조합 <small>Item Sets</small></h2>
        ${setsDetailHtml(build)}

        <h2 class="section-title">전설 보석 <small>Legendary Gems</small></h2>
        ${gemsHtml(build)}

        <h2 class="section-title">정복자 트리 <small>Paragons</small></h2>
        ${paragonHtml(build)}

        <h2 class="section-title">작성자 평가 <small>Author's Evaluation</small></h2>
        ${evaluationHtml(build)}

        <h2 class="section-title">추가 설명 <small>Additional Info</small></h2>
        ${descriptionHtml(build)}

        <h2 class="section-title">카운터 공략 <small>How to counter</small></h2>
        <div class="text-box">${countersHtml(build)}</div>
      </div>`;

    wireDetail(build);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function wireDetail(build) {
    const main = document.getElementById('main');
    main.querySelectorAll('[data-act]').forEach(el => {
      el.addEventListener('click', async (ev) => {
        const act = el.getAttribute('data-act');
        if (act === 'copy-summary') {
          const text = buildSummary(Object.assign({}, build, { isMine: false }));
          const ok = await copyText(text);
          showToast(ok ? '📋 단톡방 복사용 요약을 복사했습니다.' : '복사하지 못했습니다. 브라우저 권한을 확인하세요.');
        } else if (act === 'copy-link') {
          const url = shareUrlFor(build);
          const ok = await copyText(url);
          showToast(ok ? '🔗 공유 링크를 복사했습니다.' : '복사하지 못했습니다.');
        } else if (act === 'delete-mine') {
          if (!window.confirm('이 내 빌드를 삭제할까요? 되돌릴 수 없습니다.')) return;
          const rest = loadMyBuilds().filter(b => b.id !== build.id);
          saveMyBuilds(rest);
          showToast('내 빌드를 삭제했습니다.');
          location.hash = '#/';
        } else if (act === 'save-shared') {
          const arr = loadMyBuilds();
          const copy = compactBuildForShare(build);
          copy.id = 'my-' + Date.now().toString(36);
          copy.createdAt = new Date().toISOString();
          copy.updatedAt = copy.createdAt;
          delete copy.v;
          arr.unshift(copy);
          if (saveMyBuilds(arr)) {
            showToast('💾 내 빌드에 저장했습니다.');
            location.hash = '#/build/' + encodeURIComponent(copy.id);
          }
        } else if (act === 'toggle-gem') {
          const card = el.closest('.gem-card');
          if (card) {
            card.classList.toggle('open');
            el.textContent = card.classList.contains('open') ? '설명 접기' : '설명 더 보기';
          }
        }
      });
    });
  }

  // ---------------------------------------------------------- create / edit view
  function essenceOptionsFor(classId, slot) {
    const poolSlot = slot === '15' ? '10' : slot === '16' ? '12' : slot;
    return Object.values(DB.essences)
      .filter(e => !e.missing && e.slot === poolSlot)
      .filter(e => {
        const sk = e.skillId ? skillOf(e.skillId) : null;
        return sk && Number(sk.classId) === Number(classId);
      })
      .sort((a, b) => String(a.ko).localeCompare(String(b.ko), 'ko'));
  }
  function skillsFor(classId) {
    return Object.values(DB.skills)
      .filter(s => Number(s.classId) === Number(classId))
      .sort((a, b) => String(a.ko).localeCompare(String(b.ko), 'ko'));
  }
  function paragonsForTree(treeId) {
    return Object.values(DB.paragons)
      .filter(p => String(p.treeId) === String(treeId) && String(p.treeId) !== '99')
      .sort((a, b) => String(a.ko).localeCompare(String(b.ko), 'ko'));
  }
  function legends() {
    return Object.values(DB.paragons).filter(p => String(p.treeId) === '99')
      .sort((a, b) => String(a.ko).localeCompare(String(b.ko), 'ko'));
  }
  function treeList() {
    const map = {};
    Object.values(DB.paragons).forEach(p => {
      if (String(p.treeId) === '99') return;
      if (!map[p.treeId]) map[p.treeId] = { id: String(p.treeId), ko: p.treeKo, en: p.treeEn };
    });
    return Object.values(map).sort((a, b) => Number(a.id) - Number(b.id));
  }
  function allGemsSorted() {
    return Object.values(DB.gems).sort((a, b) => b.stars - a.stars || String(a.ko).localeCompare(String(b.ko), 'ko'));
  }
  function allSetsSorted() {
    return Object.values(DB.sets).sort((a, b) => String(a.ko).localeCompare(String(b.ko), 'ko'));
  }

  function buildFormHtml(existing) {
    const b = existing || {
      classId: 1, name: '', author: '', pvp: true, pve: false, leveling: false, categories: [],
      essences: {}, sets: {}, gems: [], skills: [], paragon: { treeId: '1', normalIds: [], legendId: '' },
      evaluation: { metrics: {}, counters: [] }, description: '',
    };
    const classId = Number(b.classId) || 1;
    const slotOpts = (slot, selected) => {
      const list = essenceOptionsFor(classId, slot);
      const opts = ['<option value="">— 선택 안 함 —</option>'].concat(list.map(e =>
        `<option value="${esc(e.id)}"${String(selected) === String(e.id) ? ' selected' : ''}>${esc(e.ko)} (${esc(e.en)}) · ${esc(e.skillKo)}</option>`));
      return opts.join('');
    };
    const slotFields = DB.slots.order.map(slot => `<div class="field slot-field">
        <label for="ess_${slot}">${esc(DB.slots.ko[slot])} <span class="sf-en">${esc(DB.slots.en[slot])}</span></label>
        <select id="ess_${slot}" data-slot="${slot}" class="ctl">${slotOpts(slot, (b.essences || {})[slot])}</select>
      </div>`).join('');

    const selectedSkills = new Set((b.skills || []).map(String));
    const skillChecks = skillsFor(classId).map(s => `<label><input type="checkbox" name="skill" value="${esc(s.id)}"${selectedSkills.has(String(s.id)) ? ' checked' : ''}><span>${esc(s.ko)} <small class="muted">${esc(s.en)}</small></span></label>`).join('');

    const setEntries = Object.entries(b.sets || {});
    const setRows = (setEntries.length ? setEntries : [['', 4]]).map(([name, count]) => setRowEditHtml(name, count)).join('');

    const gemSel = (i, selected) => {
      const opts = ['<option value="">— 선택 안 함 —</option>'].concat(allGemsSorted().map(g =>
        `<option value="${esc(g.id)}"${String(selected) === String(g.id) ? ' selected' : ''}>${esc(g.ko)} (${esc(g.en)}) · ${g.stars}★</option>`));
      return opts.join('');
    };
    const gemFields = [];
    for (let i = 0; i < 8; i++) {
      gemFields.push(`<div class="field"><label for="gem_${i}">전설 보석 ${i + 1}</label>
        <select id="gem_${i}" class="ctl gem-sel">${gemSel(i, (b.gems || [])[i])}</select></div>`);
    }

    const trees = treeList();
    const treeId = (b.paragon && b.paragon.treeId) ? String(b.paragon.treeId) : (trees[0] ? trees[0].id : '1');
    const treeOpts = trees.map(t => `<option value="${esc(t.id)}"${String(treeId) === String(t.id) ? ' selected' : ''}>${esc(t.ko)} (${esc(t.en)})</option>`).join('');
    const normalChecked = new Set(((b.paragon && b.paragon.normalIds) || []).map(String));
    const legendSelected = (b.paragon && b.paragon.legendId) ? String(b.paragon.legendId) : '';
    const legendOpts = ['<option value="">— 선택 안 함 —</option>'].concat(legends().map(p =>
      `<option value="${esc(p.id)}"${legendSelected === String(p.id) ? ' selected' : ''}>${esc(p.ko)} (${esc(p.en)})</option>`)).join('');

    const metrics = (b.evaluation && b.evaluation.metrics) || {};
    const metricEdits = DB.metrics.map(m => `<div class="metric-edit">
        <span>${esc(m.ko)} <small class="muted">${esc(m.en)}</small></span>
        <select class="ctl metric-sel" data-metric="${esc(m.key)}" aria-label="${esc(m.ko)} 평가">
          <option value=""${!metrics[m.key] ? ' selected' : ''}>미평가</option>
          <option value="weak"${metrics[m.key] === 'weak' ? ' selected' : ''}>약함</option>
          <option value="average"${metrics[m.key] === 'average' ? ' selected' : ''}>보통</option>
          <option value="strong"${metrics[m.key] === 'strong' ? ' selected' : ''}>강함</option>
        </select>
      </div>`).join('');

    const catChecks = DB.categories.map(c => `<label><input type="checkbox" name="cat" value="${esc(c.key)}"${(b.categories || []).includes(c.key) ? ' checked' : ''}>${esc(c.ko)} <small class="muted">${esc(c.en)}</small></label>`).join('');
    const countersText = ((b.evaluation && b.evaluation.counters) || []).join('\n');

    return `
      <div class="page">
        <div class="back-row">
          <div class="breadcrumb"><a href="#/">← 커뮤니티 빌드 목록</a></div>
        </div>
        <h1 class="page-title">${existing && String(existing.id).startsWith('my-') ? '내 빌드 수정' : '내 빌드 만들기'}</h1>
        <p class="page-sub">이 브라우저(localStorage)에만 저장됩니다 · <b>🔗 공유 링크</b>로 단톡방에 바로 공유하세요</p>

        <form id="buildForm" autocomplete="off">
          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">기본 정보</h2>
            <div class="form-grid cols-3">
              <div class="field">
                <label for="f_class">직업</label>
                <select id="f_class" class="ctl">${DB.classes.map(c => `<option value="${c.id}"${c.id === classId ? ' selected' : ''}>${esc(c.ko)} (${esc(c.en)})</option>`).join('')}</select>
              </div>
              <div class="field">
                <label for="f_name">빌드 이름 *</label>
                <input id="f_name" type="text" maxlength="80" placeholder="예: PvP 번개 파장 마법사" value="${esc(b.name || '')}" required>
              </div>
              <div class="field">
                <label for="f_author">작성자</label>
                <input id="f_author" type="text" maxlength="40" placeholder="닉네임" value="${esc(b.author || '')}">
              </div>
            </div>
            <div class="form-grid" style="margin-top:12px">
              <div class="field">
                <span class="flabel">태그</span>
                <div class="check-row">
                  <label><input type="checkbox" id="f_pvp"${b.pvp ? ' checked' : ''}>PvP</label>
                  <label><input type="checkbox" id="f_pve"${b.pve ? ' checked' : ''}>PvE</label>
                  <label><input type="checkbox" id="f_lv"${b.leveling ? ' checked' : ''}>입문</label>
                </div>
              </div>
              <div class="field">
                <span class="flabel">세부 카테고리 (선택)</span>
                <div class="check-row">${catChecks}</div>
              </div>
            </div>
          </section>

          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">정수 8부위 <small>Selected Essences</small></h2>
            <p class="muted" style="font-size:12.5px;margin-top:-4px">직업을 바꾸면 해당 직업의 정수 목록으로 바뀝니다. 정수 이름은 <b>한국어 (영문 원명)</b>으로 표시됩니다.</p>
            <div class="slot-fields" id="slotFields">${slotFields}</div>
          </section>

          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">사용 스킬 <small>Skills (최대 5개)</small></h2>
            <div class="paragon-checks" id="skillChecks">${skillChecks || '<span class="muted">이 직업의 스킬 데이터가 없습니다.</span>'}</div>
          </section>

          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">세트 조합 <small>Item Sets</small></h2>
            <div class="set-rows" id="setRows">${setRows}</div>
            <div style="margin-top:8px"><button type="button" class="btn btn-sm" id="addSetBtn">＋ 세트 추가</button></div>
          </section>

          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">전설 보석 8칸 <small>Legendary Gems</small></h2>
            <div class="form-grid" id="gemFields">${gemFields.join('')}</div>
          </section>

          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">정복자 트리 <small>Paragons</small></h2>
            <div class="form-grid">
              <div class="field">
                <label for="f_tree">정복자 트리</label>
                <select id="f_tree" class="ctl">${treeOpts}</select>
              </div>
              <div class="field">
                <label for="f_legend">전설 기술 (전설 노드 1개)</label>
                <select id="f_legend" class="ctl">${legendOpts}</select>
              </div>
            </div>
            <div class="field" style="margin-top:10px">
              <span class="flabel">트리 노드 <small>(최대 5개 선택)</small></span>
              <div class="paragon-checks" id="paragonChecks">${paragonsForTree(treeId).map(p => `<label><input type="checkbox" value="${esc(p.id)}"${normalChecked.has(String(p.id)) ? ' checked' : ''}><span>${esc(p.ko)} <small class="muted">${esc(p.en)}</small></span></label>`).join('') || '<span class="muted">이 트리의 노드 데이터가 없습니다.</span>'}</div>
            </div>
          </section>

          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">작성자 평가 <small>10개 지표</small></h2>
            <div class="metric-grid">${metricEdits}</div>
          </section>

          <section class="form-card">
            <h2 class="section-title" style="margin-top:0">추가 설명 · 카운터 공략</h2>
            <div class="form-grid">
              <div class="field">
                <label for="f_desc">추가 설명</label>
                <textarea id="f_desc" placeholder="운용법, 재련·보석 팁 등을 자유롭게 적어 주세요.">${esc(b.description || '')}</textarea>
              </div>
              <div class="field">
                <label for="f_counters">카운터 공략 <small>(한 줄에 하나씩)</small></label>
                <textarea id="f_counters" placeholder="예: 원거리 폭딜 주의&#10;제어기 연계 조심">${esc(countersText)}</textarea>
              </div>
            </div>
          </section>

          <div class="form-actions">
            <button type="submit" class="btn btn-gold">💾 저장하고 상세 보기</button>
            <button type="button" class="btn" id="saveShareBtn">💾 저장 + 🔗 공유 링크 복사</button>
            <a class="btn btn-ghost" href="#/">취소</a>
            <span class="feedback" id="formFeedback"></span>
          </div>
          <div class="share-box" id="shareBox" hidden>
            <input id="shareUrlInput" type="text" readonly aria-label="공유 링크">
            <button type="button" class="btn btn-gold btn-sm" id="shareCopyBtn">🔗 공유 링크 복사</button>
          </div>
        </form>
      </div>`;
  }

  function setRowEditHtml(name, count) {
    const sets = allSetsSorted();
    const setOpts = ['<option value="">— 세트 선택 —</option>'].concat(sets.map(s =>
      `<option value="${esc(s.name)}"${name === s.name ? ' selected' : ''}>${esc(s.ko)} (${esc(s.en)})</option>`)).join('');
    const cntOpts = [2, 4, 6].map(n => `<option value="${n}"${Number(count) === n ? ' selected' : ''}>×${n}</option>`).join('');
    return `<div class="set-row-edit" data-set-row>
      <select class="ctl set-name-sel">${setOpts}</select>
      <select class="ctl set-cnt-sel">${cntOpts}</select>
      <button type="button" class="btn btn-sm btn-danger" data-act="remove-set">삭제</button>
    </div>`;
  }

  let editingId = null;
  function renderGateCheck() {}

  function renderCreate(editId) {
    editingId = editId || null;
    let existing = null;
    if (editingId) {
      existing = loadMyBuilds().find(b => b.id === editingId) || null;
      if (!existing) {
        showToast('수정할 빌드를 찾을 수 없습니다.');
        location.hash = '#/';
        return;
      }
    }
    document.title = (editingId ? '내 빌드 수정' : '내 빌드 만들기') + ' — 디아블로 이모탈 커뮤니티 빌드';
    setActiveNav('create');
    document.getElementById('main').innerHTML = buildFormHtml(existing);
    wireCreate(existing);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function readForm(existing) {
    const main = document.getElementById('main');
    const classId = Number(main.querySelector('#f_class').value) || 1;
    const name = main.querySelector('#f_name').value.trim();
    const author = main.querySelector('#f_author').value.trim();
    if (!name) { showToast('빌드 이름을 입력해 주세요.'); main.querySelector('#f_name').focus(); return null; }
    const essences = {};
    main.querySelectorAll('#slotFields select[data-slot]').forEach(sel => {
      if (sel.value) essences[sel.getAttribute('data-slot')] = String(sel.value);
    });
    const sets = {};
    main.querySelectorAll('#setRows [data-set-row]').forEach(row => {
      const nm = row.querySelector('.set-name-sel').value;
      const cnt = Number(row.querySelector('.set-cnt-sel').value);
      if (nm && cnt > 0) sets[nm] = cnt;
    });
    const gems = [];
    main.querySelectorAll('#gemFields .gem-sel').forEach(sel => { gems.push(sel.value || ''); });
    const skills = [];
    main.querySelectorAll('#skillChecks input[name="skill"]:checked').forEach(cb => skills.push(String(cb.value)));
    if (skills.length > 5) {
      showToast('사용 스킬은 최대 5개만 저장됩니다. 앞의 5개만 반영합니다.');
      skills.length = 5;
    }
    const treeId = main.querySelector('#f_tree').value;
    const normalIds = [];
    main.querySelectorAll('#paragonChecks input[type="checkbox"]:checked').forEach(cb => normalIds.push(String(cb.value)));
    const legendId = main.querySelector('#f_legend').value || null;
    const metrics = {};
    main.querySelectorAll('.metric-sel').forEach(sel => {
      if (sel.value) metrics[sel.getAttribute('data-metric')] = sel.value;
    });
    const counters = main.querySelector('#f_counters').value.split('\n').map(s => s.trim()).filter(Boolean);
    const categories = [];
    main.querySelectorAll('input[name="cat"]:checked').forEach(cb => categories.push(cb.value));
    const description = main.querySelector('#f_desc').value.trim();
    const now = new Date().toISOString();

    return {
      id: existing ? existing.id : ('my-' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36)),
      classId, name, author: author || '익명',
      pvp: main.querySelector('#f_pvp').checked,
      pve: main.querySelector('#f_pve').checked,
      leveling: main.querySelector('#f_lv').checked,
      verified: false, popularity: existing && existing.popularity ? existing.popularity : 0,
      createdAt: existing && existing.createdAt ? existing.createdAt : now,
      updatedAt: now,
      categories, description, descriptionEn: '',
      essences, sets, gems: gems.filter(Boolean), skills,
      paragon: { treeId, normalIds: normalIds.slice(0, 5), legendId },
      evaluation: (Object.keys(metrics).length || counters.length) ? { metrics, counters, teamContext: existing && existing.evaluation ? existing.evaluation.teamContext || null : null } : null,
      isMine: true,
    };
  }

  function saveFromForm(existing, copyShare) {
    const build = readForm(existing);
    if (!build) return false;
    const arr = loadMyBuilds();
    const idx = arr.findIndex(b => b.id === build.id);
    if (idx >= 0) arr[idx] = build; else arr.unshift(build);
    if (!saveMyBuilds(arr)) return false;
    const url = location.origin + location.pathname + '#b=' + encodeShare(build);
    if (copyShare) {
      copyText(url).then(ok => showToast(ok ? '💾 저장하고 🔗 공유 링크를 복사했습니다.' : '저장했습니다. 아래 링크를 복사하세요.'));
      const box = document.getElementById('shareBox');
      const input = document.getElementById('shareUrlInput');
      if (box && input) { box.hidden = false; input.value = url; input.select(); }
    } else {
      showToast('💾 내 빌드에 저장했습니다.');
    }
    location.hash = '#/build/' + encodeURIComponent(build.id);
    return true;
  }

  function wireCreate(existing) {
    const main = document.getElementById('main');
    const form = main.querySelector('#buildForm');

    function refreshSlotFields() {
      const classId = Number(main.querySelector('#f_class').value) || 1;
      main.querySelectorAll('#slotFields select[data-slot]').forEach(sel => {
        const slot = sel.getAttribute('data-slot');
        const prev = sel.value;
        const list = essenceOptionsFor(classId, slot);
        sel.innerHTML = ['<option value="">— 선택 안 함 —</option>'].concat(list.map(e =>
          `<option value="${esc(e.id)}"${String(prev) === String(e.id) ? ' selected' : ''}>${esc(e.ko)} (${esc(e.en)}) · ${esc(e.skillKo)}</option>`)).join('');
      });
      const skillChecks = main.querySelector('#skillChecks');
      const prevSkills = new Set(Array.from(main.querySelectorAll('#skillChecks input[name="skill"]:checked')).map(cb => cb.value));
      skillChecks.innerHTML = skillsFor(classId).map(s => `<label><input type="checkbox" name="skill" value="${esc(s.id)}"${prevSkills.has(String(s.id)) ? ' checked' : ''}><span>${esc(s.ko)} <small class="muted">${esc(s.en)}</small></span></label>`).join('') || '<span class="muted">이 직업의 스킬 데이터가 없습니다.</span>';
      // 정수 선택이 비워졌으면 해당 스킬 체크도 해제
      refreshParagons();
    }

    function refreshParagons() {
      const treeId = main.querySelector('#f_tree').value;
      const box = main.querySelector('#paragonChecks');
      const prev = new Set(Array.from(box.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value));
      const list = paragonsForTree(treeId);
      box.innerHTML = list.map(p => `<label><input type="checkbox" value="${esc(p.id)}"${prev.has(String(p.id)) ? ' checked' : ''}><span>${esc(p.ko)} <small class="muted">${esc(p.en)}</small></span></label>`).join('') || '<span class="muted">이 트리의 노드 데이터가 없습니다.</span>';
      box.querySelectorAll('input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', () => {
          const checked = box.querySelectorAll('input[type="checkbox"]:checked');
          if (checked.length > 5) {
            cb.checked = false;
            showToast('정복자 노드는 최대 5개까지 선택할 수 있습니다.');
          }
        });
      });
    }

    main.querySelector('#f_class').addEventListener('change', refreshSlotFields);
    main.querySelector('#f_tree').addEventListener('change', refreshParagons);
    refreshParagons();

    main.querySelector('#addSetBtn').addEventListener('click', () => {
      const box = main.querySelector('#setRows');
      if (box.querySelectorAll('[data-set-row]').length >= 4) { showToast('세트는 최대 4개까지 추가할 수 있습니다.'); return; }
      box.insertAdjacentHTML('beforeend', setRowEditHtml('', 4));
    });
    main.querySelector('#setRows').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act="remove-set"]');
      if (!btn) return;
      const row = btn.closest('[data-set-row]');
      const rows = main.querySelectorAll('#setRows [data-set-row]');
      if (rows.length <= 1) {
        row.querySelector('.set-name-sel').value = '';
      } else {
        row.remove();
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      saveFromForm(existing, false);
    });
    main.querySelector('#saveShareBtn').addEventListener('click', () => {
      saveFromForm(existing, true);
    });
    const copyBtn = main.querySelector('#shareCopyBtn');
    if (copyBtn) copyBtn.addEventListener('click', async () => {
      const input = main.querySelector('#shareUrlInput');
      if (!input || !input.value) return;
      const ok = await copyText(input.value);
      showToast(ok ? '🔗 공유 링크를 복사했습니다.' : '복사하지 못했습니다.');
    });
  }

  // ---------------------------------------------------------- shared view
  let sharedBuild = null;
  function renderShared(code) {
    const b = decodeShare(code);
    if (!b) {
      document.getElementById('main').innerHTML = `<div class="page"><div class="empty-state"><b>공유 링크를 읽을 수 없습니다</b>링크가 잘렸거나 손상되었습니다. <a href="#/">목록으로 돌아가기</a></div></div>`;
      return;
    }
    sharedBuild = b;
    renderDetail(b, { shared: true });
  }

  // ---------------------------------------------------------- nav active
  function setActiveNav(which) {
    const a = document.getElementById('nav-list');
    const c = document.getElementById('nav-create');
    if (a) a.classList.toggle('active', which === 'list');
    if (c) c.classList.toggle('active', which === 'create');
  }

  // ---------------------------------------------------------- router
  function route() {
    const h = location.hash || '';
    if (h.startsWith('#b=')) {
      renderShared(h.slice(3));
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (h.startsWith('#/build/')) {
      const id = decodeURIComponent(h.slice('#/build/'.length));
      const b = findAnyBuild(id);
      if (b) {
        const isMine = String(b.id).startsWith('my-');
        renderDetail(isMine ? Object.assign({}, b, { isMine: true }) : b, {});
      } else {
        document.getElementById('main').innerHTML = `<div class="page"><div class="empty-state"><b>빌드를 찾을 수 없습니다</b>삭제되었거나 잘못된 주소입니다. <a href="#/">목록으로 돌아가기</a></div></div>`;
      }
      return;
    }
    if (h === '#/create') { renderCreate(null); return; }
    if (h.startsWith('#/edit/')) { renderCreate(decodeURIComponent(h.slice('#/edit/'.length))); return; }
    renderList();
  }

  window.addEventListener('hashchange', route);
  window.addEventListener('DOMContentLoaded', route);
  if (document.readyState !== 'loading') route();
})();
