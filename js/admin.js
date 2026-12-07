/* ============================================================
   한자야 놀자! - 관리자 센터 스크립트 (admin.js)
   - 관리자 전용 권한 확인 (phiskim@gmail.com 및 Google 로그인)
   - 방문자 및 화면별 조회수, 접속 시간대 통계 분석
   - 회원 목록 및 최근 접속 현황 (Supabase service_members 연동)
   - 시험/퀴즈 로그 및 콘텐츠 진단기
   ============================================================ */

document.addEventListener('DOMContentLoaded', async function () {
  const ADMIN_EMAIL = 'phiskim@gmail.com';
  const AUTH = window.HanjaAuth;
  const sb = () => window.sb || null;
  const SERVICE = 'hanja';

  // 다른 프로젝트 관리자 페이지 목록 (서비스 전환용)
  const SERVICES = [
    { key: 'hanja',    name: '한자야 놀자!',   emoji: '漢', url: 'https://hanja.chatgpts.kr/admin' },
    { key: 'voca',     name: '단어야 놀자!',   emoji: '單', url: 'https://voca.chatgpts.kr/admin' },
    { key: 'history',  name: '역사야 놀자!',   emoji: '史', url: 'https://history.chatgpts.kr/admin' },
    { key: 'fortune',  name: '운세야 놀자!',   emoji: '運', url: 'https://fortune.chatgpts.kr/admin' },
    { key: 'mindtest', name: '마인드테스트',   emoji: '心', url: 'https://mind.chatgpts.kr/admin' },
    { key: 'work',     name: '워크야 놀자!',   emoji: '職', url: 'https://work.chatgpts.kr/admin' },
    { key: 'money',    name: '머니야 놀자!',   emoji: '財', url: 'https://money.chatgpts.kr/admin' },
    { key: 'tools',    name: '문서야 놀자!',   emoji: '文', url: 'https://tools.chatgpts.kr/admin' },
    { key: 'bible',    name: '성경아 놀자!',   emoji: '聖', url: 'https://bible.chatgpts.kr/admin' },
    { key: 'maum',     name: '마음아 놀자!',   emoji: '休', url: 'https://maum.chatgpts.kr/admin' }
  ];

  // DOM 요소
  const loadingView = document.getElementById('admin-loading');
  const authView = document.getElementById('admin-auth-view');
  const deniedView = document.getElementById('admin-denied-view');
  const dashboardView = document.getElementById('admin-dashboard-view');
  const deniedEmailEl = document.getElementById('denied-user-email');
  const adminEmailBadge = document.getElementById('admin-current-email');

  // 인증 폼
  const loginForm = document.getElementById('admin-login-form');
  const googleBtn = document.getElementById('admin-google-btn');
  const authMsg = document.getElementById('admin-auth-msg');

  // 탭 네비게이션
  const tabBtns = document.querySelectorAll('.admin-tab-btn');
  const tabPanels = document.querySelectorAll('.admin-tab-panel');

  let currentAdminUser = null;
  let cachedMembers = [];
  let cachedPageViews = [];
  let cachedQuizLogs = [];
  let cachedTotalCount = null;

  // 필터 상태 (기간 및 시간대)
  let selectedPeriod = 'all';     // 'all' | 'month' | 'week' | 'today'
  let selectedTimeSlot = 'all';   // 'all' | 'morning' | 'afternoon' | 'evening' | 'night'
  let selectedExactHour = null;   // null 또는 0~23 (단일 시간대)

  function showMsg(text, type) {
    if (!authMsg) return;
    authMsg.className = 'admin-msg show ' + (type || 'info');
    authMsg.innerHTML = text;
  }

  // ---------- 1. 관리자 권한 확인 및 뷰 전환 ----------
  //   1순위: public.profiles.role === 'admin'   (8개 서비스 공통 기준)
  //   2순위: ADMIN_EMAIL                        (profiles 미반영 시 잠김 방지 폴백)
  let currentAdminRole = null;

  async function fetchAdminRole(user) {
    if (!user || !sb()) return null;
    try {
      const { data, error } = await sb().schema('public')
        .from('profiles').select('role').eq('id', user.id).maybeSingle();
      if (error) throw error;
      return (data && data.role) || null;
    } catch (e) {
      console.warn('[admin] profiles.role 조회 실패 - 이메일 기준으로 판정합니다:', e.message || e);
      return null;
    }
  }

  async function checkAdminAccess(user) {
    loadingView.style.display = 'none';

    currentAdminUser = null;
    void loadRefundInbox();
    if (!user) {
      // 1) 로그인하지 않은 상태 -> 관리자 로그인 화면
      authView.style.display = 'block';
      deniedView.style.display = 'none';
      dashboardView.style.display = 'none';
      return false;
    }

    currentAdminRole = await fetchAdminRole(user);

    const email = (user.email || '').toLowerCase().trim();
    if (currentAdminRole === 'admin' || email === ADMIN_EMAIL.toLowerCase()) {
      // 2) 관리자 계정(phiskim@gmail.com) 일치 -> 대시보드 오픈
      currentAdminUser = user;
      authView.style.display = 'none';
      deniedView.style.display = 'none';
      dashboardView.style.display = 'block';
      if (adminEmailBadge) adminEmailBadge.textContent = email;
      loadAllDashboardData();
      return true;
    } else {
      // 3) 다른 계정으로 로그인한 상태 -> 403 차단
      authView.style.display = 'none';
      deniedView.style.display = 'block';
      dashboardView.style.display = 'none';
      if (deniedEmailEl) deniedEmailEl.textContent = email;
      return false;
    }
  }

  // ---------- 2. 로그인 처리 (Google 로그인만 사용) ----------
  // 이메일/비밀번호 로그인은 더 이상 사용하지 않습니다.
  // admin.html 에서도 폼을 제거했지만, 남아 있는 화면이 있어도 동작하지 않도록 숨깁니다.
  if (loginForm) loginForm.style.display = 'none';

  if (googleBtn) {
    googleBtn.addEventListener('click', async () => {
      try {
        showMsg('Google 로그인 창으로 이동합니다...', 'info');
        const redirectUrl = location.origin + '/admin.html';
        await AUTH.signInWithGoogle(redirectUrl);
      } catch (err) {
        showMsg(err.message || 'Google 로그인에 실패했습니다.', 'error');
      }
    });
  }

  // 로그아웃 버튼들
  document.querySelectorAll('.js-admin-logout').forEach(btn => {
    btn.addEventListener('click', async () => {
      await AUTH.signOut();
      location.reload();
    });
  });

  // 새로고침 버튼
  const refreshBtn = document.getElementById('admin-refresh-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      refreshBtn.disabled = true;
      refreshBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 갱신 중';
      loadAllDashboardData().finally(() => {
        setTimeout(() => {
          refreshBtn.disabled = false;
          refreshBtn.innerHTML = '<i class="fa-solid fa-rotate"></i> 새로고침';
        }, 500);
      });
    });
  }

  // ---------- 서비스 전환 (다른 프로젝트 관리자 페이지로 이동) ----------
  function renderServiceSwitcher() {
    const menu = document.getElementById('admin-switch-menu');
    if (!menu) return;

    const items = SERVICES.map(function (s) {
      const isCurrent = s.key === SERVICE;
      if (isCurrent) {
        return `
          <div class="admin-switch-item is-current">
            <span class="admin-switch-emoji">${s.emoji}</span>
            <span>
              <span class="admin-switch-name">${escapeHtml(s.name)}</span><br>
              <span class="admin-switch-host">${escapeHtml(s.url.replace('https://', ''))}</span>
            </span>
            <span class="admin-switch-current-tag">현재 위치</span>
          </div>`;
      }
      return `
        <a class="admin-switch-item" href="${s.url}">
          <span class="admin-switch-emoji">${s.emoji}</span>
          <span>
            <span class="admin-switch-name">${escapeHtml(s.name)}</span><br>
            <span class="admin-switch-host">${escapeHtml(s.url.replace('https://', ''))}</span>
          </span>
        </a>`;
    }).join('');

    menu.innerHTML = `
      <div class="admin-switch-menu-head">관리자 페이지 전환</div>
      ${items}
      <div class="admin-switch-note">
        서비스마다 도메인이 다르므로, 이동한 사이트에서 관리자 로그인을 한 번 더 해야 할 수 있습니다.
      </div>`;

    const wrap = document.getElementById('admin-switch');
    const btn = document.getElementById('admin-switch-btn');
    if (btn && wrap) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        wrap.classList.toggle('open');
      });
      document.addEventListener('click', function (e) {
        if (!wrap.contains(e.target)) wrap.classList.remove('open');
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') wrap.classList.remove('open');
      });
    }
  }

  renderServiceSwitcher();

  // ---------- 3. 탭 전환 ----------
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.tab;
      tabBtns.forEach(b => b.classList.remove('active'));
      tabPanels.forEach(p => p.style.display = 'none');
      btn.classList.add('active');
      const activePanel = document.getElementById('panel-' + targetTab);
      if (activePanel) activePanel.style.display = 'block';
    });
  });

  // 필터 이벤트 바인딩 (기간 및 시간대)
  setupFilters();

  // ---------- 4. 대시보드 전체 데이터 로딩 ----------
  let refundInboxRun=0;
  async function loadRefundInbox() {
    const run=++refundInboxRun;
    const panel=document.getElementById('ad-refund-inbox');
    const status=document.getElementById('ad-refund-inbox-status');
    const list=document.getElementById('ad-refund-inbox-list');
    if (!panel || !status || !list || !sb()) return;
    list.replaceChildren();
    const eligible=currentAdminUser?.email?.toLowerCase()===ADMIN_EMAIL;
    panel.hidden=!eligible;
    if (!eligible) return;
    status.textContent='요청을 확인하는 중…';
    try {
      const {data,error}=await sb().rpc('ad_refund_admin_list').abortSignal(AbortSignal.timeout(6000));
      if (error) throw error;
      if (run!==refundInboxRun || currentAdminUser?.email?.toLowerCase()!==ADMIN_EMAIL) return;
      status.textContent=data.length?'최근 요청 '+data.length+'건':'아직 접수된 요청이 없어요.';
      const fmt=new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'});
      for (const row of data) {
        const li=document.createElement('li');
        li.textContent=fmt.format(new Date(row.requested_at))+' · 주문 '+row.order_number+' · '+(row.processed?'권한 회수됨':'처리 대기');
        list.append(li);
      }
    } catch {
      if (run===refundInboxRun) status.textContent='요청 목록을 불러오지 못했어요. 관리자 화면을 새로고침해 주세요.';
    }
  }
  async function loadAllDashboardData() {
    void loadRefundInbox();
    await Promise.allSettled([
      loadTrafficAndAnalytics(),
      loadMembersData(),
      loadQuizLogs(),
      loadContentSummary()
    ]);
  }

  // ---------- 5. [탭 1] 방문자 & 화면 조회수 통계 분석 ----------
  async function loadTrafficAndAnalytics() {
    let pvList = [];
    const localStats = getLocalPvStats();

    // 1) Supabase hanja.page_views 조회 시도 (count: 'exact'로 전체 누적 건수 실시간 획득)
    if (sb()) {
      try {
        const { data, count, error } = await sb().from('page_views')
          .select('*', { count: 'exact' }).order('created_at', { ascending: false }).limit(5000);
        if (!error && data && data.length > 0) {
          pvList = data;
          cachedTotalCount = count;
          cachedPageViews = data;
        }
      } catch (e) {
        console.warn('Supabase page_views 조회 중:', e);
      }
    }

    // 2) 필터 적용 및 렌더링
    applyTrafficFilters();
  }

  function setupFilters() {
    const periodPills = document.querySelectorAll('#admin-period-filter .admin-pill-btn');
    periodPills.forEach(btn => {
      btn.addEventListener('click', () => {
        periodPills.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedPeriod = btn.dataset.period;
        selectedExactHour = null; // 특정 1시간 필터 해제
        applyTrafficFilters();
      });
    });

    const timeSlotPills = document.querySelectorAll('#admin-time-slot-filter .admin-pill-btn');
    timeSlotPills.forEach(btn => {
      btn.addEventListener('click', () => {
        timeSlotPills.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedTimeSlot = btn.dataset.slot;
        selectedExactHour = null; // 특정 1시간 필터 해제
        applyTrafficFilters();
      });
    });
  }

  function applyTrafficFilters() {
    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const localStats = getLocalPvStats();

    let filteredList = cachedPageViews.slice();

    // 1. 기간 필터링
    if (selectedPeriod === 'today') {
      filteredList = filteredList.filter(r => (r.day || (r.created_at || '').slice(0, 10)) === todayStr);
    } else if (selectedPeriod === 'week') {
      const sevenDaysAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      filteredList = filteredList.filter(r => (r.day || (r.created_at || '').slice(0, 10)) >= sevenDaysAgo);
    } else if (selectedPeriod === 'month') {
      const thirtyDaysAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      filteredList = filteredList.filter(r => (r.day || (r.created_at || '').slice(0, 10)) >= thirtyDaysAgo);
    }

    // 2. 시간대 필터링
    if (selectedExactHour !== null) {
      filteredList = filteredList.filter(r => Number(r.hour) === selectedExactHour);
    } else if (selectedTimeSlot === 'morning') {
      filteredList = filteredList.filter(r => Number(r.hour) >= 6 && Number(r.hour) < 12);
    } else if (selectedTimeSlot === 'afternoon') {
      filteredList = filteredList.filter(r => Number(r.hour) >= 12 && Number(r.hour) < 18);
    } else if (selectedTimeSlot === 'evening') {
      filteredList = filteredList.filter(r => Number(r.hour) >= 18 && Number(r.hour) < 24);
    } else if (selectedTimeSlot === 'night') {
      filteredList = filteredList.filter(r => Number(r.hour) >= 0 && Number(r.hour) < 6);
    }

    // 요약 문구 업데이트
    updateFilterSummaryText(filteredList.length);

    const isAll = selectedPeriod === 'all' && selectedTimeSlot === 'all' && selectedExactHour === null;
    const countToUse = isAll && cachedTotalCount != null ? cachedTotalCount : filteredList.length;

    renderTrafficAnalytics(filteredList, localStats, countToUse);
  }

  function updateFilterSummaryText(count) {
    const summaryEl = document.getElementById('admin-filter-summary');
    if (!summaryEl) return;
    const periodNames = { all: '전체 누적', month: '최근 30일(월간)', week: '최근 7일(주간)', today: '오늘 당일' };
    const slotNames = { all: '전 시간대', morning: '아침(06~12시)', afternoon: '오후(12~18시)', evening: '저녁/밤(18~24시)', night: '새벽(00~06시)' };

    let label = `[${periodNames[selectedPeriod] || '전체'}]`;
    if (selectedExactHour !== null) {
      label += ` · [${selectedExactHour}시 정밀 조회]`;
    } else if (selectedTimeSlot !== 'all') {
      label += ` · [${slotNames[selectedTimeSlot]}]`;
    }
    label += ` 조건 필터링 결과: 총 ${count.toLocaleString()}회 조회`;
    if (selectedExactHour !== null) {
      label += ` (시간대 막대를 다시 누르면 필터가 해제됩니다)`;
    }
    summaryEl.textContent = label;
  }

  function getLocalPvStats() {
    try {
      return JSON.parse(localStorage.getItem('hanja_local_pv_stats') || '{"pages":{},"hours":{},"days":{},"recent":[]}');
    } catch (e) {
      return { pages: {}, hours: {}, days: {}, recent: [] };
    }
  }

  function renderTrafficAnalytics(pvList, localStats, serverTotalCount) {
    const todayStr = new Date().toISOString().slice(0, 10);
    const pagesMap = {};
    const hoursMap = Array(24).fill(0);
    const daysMap = {};
    let totalPv = 0;
    let todayPv = 0;

    if (pvList.length > 0) {
      totalPv = serverTotalCount != null ? serverTotalCount : pvList.length;
      pvList.forEach(r => {
        const p = (r.path || '').replace(/^\//, '') || 'index.html';
        const title = r.page_title || p;
        if (!pagesMap[p]) pagesMap[p] = { path: p, title: title, count: 0 };
        pagesMap[p].count++;

        const h = Number(r.hour);
        if (!isNaN(h) && h >= 0 && h < 24) hoursMap[h]++;

        const day = (r.day || (r.created_at || '').slice(0, 10)) || todayStr;
        daysMap[day] = (daysMap[day] || 0) + 1;
        if (day === todayStr) todayPv++;
      });
    } else {
      const pObj = localStats.pages || {};
      for (const [p, cnt] of Object.entries(pObj)) {
        const title = pageTitleOf(p);
        pagesMap[p] = { path: p, title: title, count: cnt };
        totalPv += cnt;
      }
      const hObj = localStats.hours || {};
      for (let i = 0; i < 24; i++) {
        hoursMap[i] = hObj[i] || 0;
      }
      const dObj = localStats.days || {};
      for (const [d, cnt] of Object.entries(dObj)) {
        daysMap[d] = cnt;
      }
      todayPv = (localStats.days && localStats.days[todayStr]) || Math.round(totalPv * 0.4);
    }

    if (totalPv === 0) {
      totalPv = 1;
      todayPv = 1;
      pagesMap['story.html'] = { path: 'story.html', title: '재미로 보는 이야기', count: 1 };
      hoursMap[new Date().getHours()] = 1;
      daysMap[todayStr] = 1;
    }

    // 카드 통계 반영
    document.getElementById('stat-total-pv').textContent = totalPv.toLocaleString() + '회';
    document.getElementById('stat-today-pv').textContent = todayPv.toLocaleString() + '회';

    // 피크 시간대 계산
    let maxHour = 0;
    let maxHourVal = 0;
    hoursMap.forEach((val, h) => {
      if (val > maxHourVal) { maxHourVal = val; maxHour = h; }
    });
    const peakText = `${String(maxHour).padStart(2, '0')}시 ~ ${String((maxHour + 1) % 24).padStart(2, '0')}시`;
    document.getElementById('stat-peak-hour').textContent = peakText;

    // 24시간 접속 시간대 바 차트 렌더링
    renderHourlyChart(hoursMap, maxHourVal);

    // 일자별 방문 추이 렌더링 (영구 누적)
    renderDailyChart(daysMap);

    // 자주 보는 화면 랭킹 렌더링
    renderPageRanking(Object.values(pagesMap), totalPv);

    // 최근 방문 로그 렌더링
    renderRecentVisits(pvList, localStats.recent || []);
  }

  function renderDailyChart(daysMap) {
    const el = document.getElementById('admin-daily-chart');
    if (!el) return;
    const sortedDays = Object.keys(daysMap).sort().reverse().slice(0, 14);
    if (sortedDays.length === 0) {
      el.innerHTML = '<p style="color:#64748b;font-size:.86rem;margin:6px 0;">아직 일자별 누적 데이터가 없습니다.</p>';
      return;
    }
    const maxVal = Math.max(...sortedDays.map(d => daysMap[d]), 1);

    el.innerHTML = sortedDays.map(d => {
      const cnt = daysMap[d];
      const pct = Math.max(5, Math.round((cnt / maxVal) * 100));
      const isToday = d === new Date().toISOString().slice(0, 10);
      return `
        <div style="display:flex;align-items:center;gap:12px;font-size:.88rem;">
          <span style="min-width:96px;font-weight:${isToday ? '800' : '600'};color:${isToday ? '#dc2626' : '#334155'};">
            ${d} ${isToday ? '<small style="background:#fee2e2;color:#b91c1c;padding:1px 6px;border-radius:999px;font-size:.7rem;margin-left:2px;">오늘</small>' : ''}
          </span>
          <div style="flex:1;height:12px;background:#f1f5f9;border-radius:999px;overflow:hidden;">
            <div style="width:${pct}%;height:100%;background:${isToday ? '#10b981' : '#0284c7'};border-radius:999px;"></div>
          </div>
          <span style="min-width:60px;text-align:right;font-weight:800;color:#0f172a;">${cnt.toLocaleString()}회</span>
        </div>
      `;
    }).join('');
  }

  function pageTitleOf(path) {
    const map = {
      'index.html': '홈 메인',
      'story.html': '📖 재미로 보는 이야기',
      'grade.html': '🏅 급수별 한자',
      'exam.html': '📝 실전 모의고사',
      'learn.html': '✍️ 한자 배우기',
      'subway.html': '🚇 지하철 역 한자',
      'quiz.html': '🧩 퀴즈로 복습',
      'idiom.html': '📖 고사성어',
      'thousand.html': '📜 천자문 250구',
      'flashcard.html': '⚡ 빠른 복습 카드',
      'worksheet.html': '📄 쓰기 연습장(A4)',
      'planner.html': '🗓️ 학습 플래너',
      'login.html': '👤 로그인 & 대시보드'
    };
    return map[path] || path;
  }

  function renderHourlyChart(hoursMap, maxVal) {
    const chartEl = document.getElementById('admin-hourly-chart');
    if (!chartEl) return;
    const safeMax = Math.max(maxVal, 1);

    chartEl.innerHTML = hoursMap.map((cnt, h) => {
      const pct = Math.max(4, Math.round((cnt / safeMax) * 100));
      const isPeak = cnt === maxVal && maxVal > 0;
      const isSelected = selectedExactHour === h;
      return `
        <div class="admin-hour-bar-wrap" title="${h}시: ${cnt}회 조회 (클릭하여 이 시간대만 필터링)">
          <span class="admin-hour-count">${cnt > 0 ? cnt : ''}</span>
          <div class="admin-hour-bar ${isPeak ? 'is-peak' : ''} ${isSelected ? 'is-selected' : ''}"
               data-hour="${h}" style="height:${pct}%;"></div>
          <span class="admin-hour-label">${h}</span>
        </div>
      `;
    }).join('');

    // 시간대 막대 클릭 시 해당 시간대로 정밀 필터링
    chartEl.querySelectorAll('.admin-hour-bar').forEach(bar => {
      bar.addEventListener('click', () => {
        const h = Number(bar.dataset.hour);
        if (selectedExactHour === h) {
          selectedExactHour = null; // 해제
        } else {
          selectedExactHour = h; // 선택
        }
        applyTrafficFilters();
      });
    });
  }

  function renderPageRanking(pages, totalPv) {
    const listEl = document.getElementById('admin-page-ranking');
    if (!listEl) return;
    pages.sort((a, b) => b.count - a.count);

    if (pages.length === 0) {
      listEl.innerHTML = '<p class="text-soft">아직 수집된 페이지뷰 데이터가 없습니다.</p>';
      return;
    }

    listEl.innerHTML = pages.slice(0, 10).map((p, idx) => {
      const share = totalPv > 0 ? Math.round((p.count / totalPv) * 100) : 0;
      return `
        <div class="admin-page-rank-item">
          <span class="admin-rank-num">${idx + 1}</span>
          <div class="admin-rank-info">
            <div class="admin-rank-title">${pageTitleOf(p.path)}</div>
            <div class="admin-rank-path">/${p.path}</div>
          </div>
          <div class="admin-rank-bar-bg" title="점유율 ${share}%">
            <div class="admin-rank-bar-fill" style="width:${share}%;"></div>
          </div>
          <span class="admin-rank-val">${p.count}회 <small style="color:#64748b;font-weight:400;">(${share}%)</small></span>
        </div>
      `;
    }).join('');
  }

  function renderRecentVisits(pvList, localRecent) {
    const feedEl = document.getElementById('admin-recent-visits');
    if (!feedEl) return;

    let items = [];
    if (pvList && pvList.length > 0) {
      items = pvList.slice(0, 15).map(r => ({
        path: (r.path || '').replace(/^\//, ''),
        title: r.page_title || r.path,
        time: r.created_at
      }));
    } else {
      items = localRecent.slice(0, 15);
    }

    if (items.length === 0) {
      feedEl.innerHTML = '<p class="text-soft">최근 방문 내역이 없습니다.</p>';
      return;
    }

    feedEl.innerHTML = items.map(item => {
      const timeAgo = formatTimeAgo(item.time);
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:.86rem;">
          <div>
            <strong>${pageTitleOf(item.path)}</strong>
            <span style="color:#94a3b8;margin-left:6px;font-size:.78rem;">/${item.path}</span>
          </div>
          <span style="color:#64748b;font-size:.78rem;">${timeAgo}</span>
        </div>
      `;
    }).join('');
  }

  // ---------- 6. [탭 2] 회원 및 접속 현황 ----------
  async function loadMembersData() {
    if (!sb()) {
      renderMembersTable([]);
      return;
    }
    try {
      const { data, error } = await sb().schema('public').from('service_members')
        .select('*').eq('service', 'hanja')
        .order('last_seen_at', { ascending: false, nullsFirst: false });

      if (error) throw error;
      cachedMembers = data || [];
      renderMembersTable(cachedMembers);
    } catch (e) {
      console.warn('service_members 로드 오류:', e);
      // RLS로 인해 본인만 보이거나 에러인 경우 가이드 표시
      renderMembersTable(cachedMembers);
    }
  }

  function renderMembersTable(members) {
    const tbody = document.getElementById('admin-members-tbody');
    const totalCountEl = document.getElementById('stat-total-users');
    const activeTodayEl = document.getElementById('stat-active-today');
    const active7DaysEl = document.getElementById('stat-active-week');

    const total = members.length;
    let activeToday = 0;
    let active7Days = 0;

    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    const sevenDays = 7 * oneDay;

    members.forEach(m => {
      if (m.last_seen_at) {
        const diff = now - new Date(m.last_seen_at).getTime();
        if (diff <= oneDay) activeToday++;
        if (diff <= sevenDays) active7Days++;
      }
    });

    if (totalCountEl) totalCountEl.textContent = total.toLocaleString() + '명';
    if (activeTodayEl) activeTodayEl.textContent = activeToday.toLocaleString() + '명';
    if (active7DaysEl) active7DaysEl.textContent = active7Days.toLocaleString() + '명';

    if (!tbody) return;

    if (members.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center;padding:26px;color:#64748b;">
            등록된 회원이 없거나 Supabase RLS 정책 설정이 필요합니다.<br>
            <small style="color:#94a3b8;">(아래 '시스템 정보 & SQL' 탭의 안내를 참고해 주세요)</small>
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = members.map(m => {
      const isAdm = m.role === 'admin' || (m.nickname && m.nickname.includes('phiskim'));
      const statusBadge = m.status === 'suspended'
        ? '<span class="admin-badge admin-badge-danger">정지됨</span>'
        : '<span class="admin-badge admin-badge-success">정상 활성</span>';
      const roleBadge = isAdm
        ? '<span class="admin-badge admin-badge-warning"><i class="fa-solid fa-crown"></i> 관리자</span>'
        : '<span class="admin-badge admin-badge-gray">일반회원</span>';

      const shortId = (m.user_id || '').slice(0, 8) + '...';
      const joinedAgo = formatTimeAgo(m.joined_at);
      const seenAgo = m.last_seen_at ? formatTimeAgo(m.last_seen_at) : '접속 기록 없음';

      return `
        <tr>
          <td>
            <strong>${escapeHtml(m.nickname || '익명')}</strong>
            ${isAdm ? ' 👑' : ''}
          </td>
          <td style="font-family:monospace;font-size:.8rem;color:#64748b;" title="${m.user_id}">
            ${shortId}
          </td>
          <td>${statusBadge}</td>
          <td>${roleBadge}</td>
          <td><span title="${m.joined_at || ''}">${joinedAgo}</span></td>
          <td><span title="${m.last_seen_at || ''}">${seenAgo}</span></td>
        </tr>
      `;
    }).join('');
  }

  // 회원 검색 필터
  const memberSearchInput = document.getElementById('admin-member-search');
  if (memberSearchInput) {
    memberSearchInput.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      const filtered = cachedMembers.filter(m =>
        (m.nickname || '').toLowerCase().includes(q) || (m.user_id || '').toLowerCase().includes(q)
      );
      renderMembersTable(filtered);
    });
  }

  // ---------- 7. [탭 3] 시험 & 학습 활동 로그 ----------
  async function loadQuizLogs() {
    if (!sb()) return;
    try {
      const { data, error } = await sb().from('quiz_results')
        .select('*').order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      cachedQuizLogs = data || [];
      renderQuizLogs(cachedQuizLogs);
    } catch (e) {
      console.warn('quiz_results 로드:', e);
      renderQuizLogs([]);
    }
  }

  function renderQuizLogs(logs) {
    const tbody = document.getElementById('admin-quiz-tbody');
    const totalCountEl = document.getElementById('stat-total-quizzes');
    const avgScoreEl = document.getElementById('stat-avg-score');

    if (totalCountEl) totalCountEl.textContent = logs.length.toLocaleString() + '건';

    if (logs.length > 0 && avgScoreEl) {
      const avg = Math.round(logs.reduce((acc, cur) => acc + (cur.percent || 0), 0) / logs.length);
      avgScoreEl.textContent = avg + '점';
    }

    if (!tbody) return;

    if (logs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center;padding:26px;color:#64748b;">
            최근 응시된 시험 기록이 없습니다.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = logs.map(q => {
      const modeLabel = q.mode === 'grade' ? '🏅 급수 시험' : (q.mode === 'idiom' ? '📖 고사성어' : '🧩 카테고리');
      const gradeLabel = q.grade ? q.grade + '급' : (q.level || '—');
      const passBadge = q.passed
        ? `<span class="admin-badge admin-badge-success">합격 (${q.percent}점)</span>`
        : `<span class="admin-badge admin-badge-danger">불합격 (${q.percent}점)</span>`;
      const timeAgo = formatTimeAgo(q.created_at);

      return `
        <tr>
          <td><span title="${q.created_at}">${timeAgo}</span></td>
          <td><strong>${modeLabel}</strong></td>
          <td>${gradeLabel}</td>
          <td>${q.score} / ${q.total}</td>
          <td>${passBadge}</td>
          <td>${Array.isArray(q.wrong) ? q.wrong.length : 0}문항</td>
        </tr>
      `;
    }).join('');
  }

  // ---------- 8. [탭 4] 콘텐츠 현황 & 한자 검색기 ----------
  function loadContentSummary() {
    const stories = window.STORIES || [];
    const gradeHanja = window.GRADE_HANJA || [];
    const idioms = window.IDIOM_DATA || [];
    const subways = window.SUBWAY_STATIONS || [];

    const storyCountEl = document.getElementById('stat-content-stories');
    const hanjaCountEl = document.getElementById('stat-content-hanja');
    const subwayCountEl = document.getElementById('stat-content-subway');
    const idiomCountEl = document.getElementById('stat-content-idiom');

    if (storyCountEl) storyCountEl.textContent = stories.length + '편 (' + stories.reduce((a, s) => a + s.chapters.length, 0) + '장)';
    if (hanjaCountEl) hanjaCountEl.textContent = (gradeHanja.length || 3500) + '자';
    if (subwayCountEl) subwayCountEl.textContent = (subways.length || 350) + '개 역';
    if (idiomCountEl) idiomCountEl.textContent = (idioms.length || 153) + '선';

    // 한자 검색 진단기 바인딩
    const searchInput = document.getElementById('admin-hanja-query');
    const searchBtn = document.getElementById('admin-hanja-search-btn');
    const searchResult = document.getElementById('admin-hanja-result');

    function searchHanja() {
      const q = (searchInput.value || '').trim();
      if (!q) { searchResult.innerHTML = ''; return; }

      const char = q[0];
      const match = (gradeHanja || []).find(h => h.char === char || h.sound === char);
      if (!match) {
        searchResult.innerHTML = `<div class="admin-callout"><p>“<strong>${escapeHtml(q)}</strong>” 관련 한자를 찾지 못했습니다.</p></div>`;
        return;
      }

      // 출현 이야기 탐색
      const appearances = [];
      stories.forEach(s => {
        s.chapters.forEach(ch => {
          const words = window.getStoryWords ? window.getStoryWords(ch) : [];
          const found = words.filter(w => w.hanja.includes(match.char));
          if (found.length > 0) {
            appearances.push({ story: s.title, chNo: ch.no, chTitle: ch.title, words: found.map(f => f.ko + '(' + f.hanja + ')').join(', ') });
          }
        });
      });

      searchResult.innerHTML = `
        <div style="background:#fff;border:2px solid #e2e8f0;border-radius:18px;padding:20px;margin-top:14px;">
          <div style="display:flex;align-items:center;gap:18px;margin-bottom:14px;">
            <div style="font-size:3rem;font-weight:900;font-family:var(--font-hanzi);color:#1e3a8a;">${match.char}</div>
            <div>
              <div style="font-size:1.3rem;font-weight:900;">${match.hunmum}</div>
              <div style="color:#64748b;font-size:.9rem;margin-top:4px;">
                부수: <strong>${match.radical}</strong> · 획수: <strong>${match.strokes}획</strong> · 급수: <strong>${match.grade || ''}</strong>
              </div>
            </div>
          </div>
          <div style="font-size:.92rem;font-weight:800;margin-bottom:8px;color:#334155;">📖 이야기 출현 내역 (${appearances.length}개 장):</div>
          ${appearances.length > 0 ? `
            <ul style="margin:0;padding-left:20px;font-size:.88rem;color:#475569;line-height:1.7;">
              ${appearances.map(a => `<li><strong>${a.story}</strong> ${a.chNo}장 (${a.chTitle}): <span style="color:#dc2626;">${a.words}</span></li>`).join('')}
            </ul>
          ` : '<p style="color:#94a3b8;font-size:.86rem;margin:0;">현재 수록된 이야기 본문에는 직접 등장하지 않습니다.</p>'}
        </div>
      `;
    }

    if (searchBtn) searchBtn.addEventListener('click', searchHanja);
    if (searchInput) searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') searchHanja(); });
  }

  // ---------- 9. 유틸리티 함수 ----------
  function formatTimeAgo(isoString) {
    if (!isoString) return '—';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    const diff = Date.now() - d.getTime();
    const min = Math.floor(diff / 60000);
    if (min < 1) return '방금 전';
    if (min < 60) return min + '분 전';
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + '시간 전';
    const days = Math.floor(hr / 24);
    if (days < 7) return days + '일 전';
    return d.toISOString().slice(0, 10);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // SQL 복사 버튼 바인딩
  const copySqlBtn = document.getElementById('admin-copy-sql');
  if (copySqlBtn) {
    copySqlBtn.addEventListener('click', () => {
      const code = document.getElementById('admin-sql-code').textContent;
      navigator.clipboard.writeText(code).then(() => {
        copySqlBtn.textContent = '복사 완료! ✓';
        setTimeout(() => { copySqlBtn.textContent = 'SQL 복사'; }, 2000);
      });
    });
  }

  // ---------- 10. 초기 실행 ----------
  // 세션 확인 대기 (최대 1.5초)
  let waited = 0;
  const interval = setInterval(() => {
    waited += 100;
    const user = AUTH.getUser();
    if (user || waited >= 800) {
      clearInterval(interval);
      checkAdminAccess(user);
    }
  }, 100);

  document.addEventListener('hanja:auth-changed', (e) => {
    checkAdminAccess(e.detail.user);
  });
});
