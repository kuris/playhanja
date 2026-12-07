(() => {
  'use strict';
  const production = location.hostname === 'hanja.chatgpts.kr';
  const statusUrl='/?membership=check';
  let returning=production && location.pathname==='/' && new URLSearchParams(location.search).get('membership')==='check';
  let returnDialogShown=false;
  let revision = 0;
  let shownInDocument = false;
  let expiryTimer;
  let followUp = false;
  let button, panel, message, signIn, checkout;
  let statusSection, statusText, statusRefresh;
  let adFreeUntil=0;
  let signedIn=false;
  let refundAccount=null;
  let refundSection, refundButton, refundStatus;
  let refundRun=0;
  let refundBusy=false;
  function clearRefund() {
    refundRun++;
    refundBusy=false;
    if (!refundSection) return;
    refundButton.disabled=false;
    refundButton.hidden=false;
    refundStatus.textContent='';
  }
  async function refundAction(submit) {
    if (!refundAccount || !panel.open || refundBusy) return;
    const run=++refundRun;
    const account=refundAccount;
    refundBusy=true;
    refundButton.disabled=true;
    refundStatus.textContent=submit?'요청을 보내는 중이에요.':'신청 내역을 확인하는 중이에요.';
    let status;
    try {
      const session=await sessionInfo();
      if (session?.user?.id !== account) throw Error('session changed');
      if (run !== refundRun) return;
      const response=await fetch(window.SUPABASE_URL+'/rest/v1/rpc/ad_refund_request',{
        method:'POST',cache:'no-store',
        headers:{apikey:window.SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+session.access_token,
          'Content-Profile':'hanja','Content-Type':'application/json'},
        body:JSON.stringify({p_submit:submit}),signal:AbortSignal.timeout(6000)
      });
      if (!response.ok) throw Error('refund request failed');
      status=await response.json();
    } catch {}
    if (run!==refundRun) return;
    refundBusy=false;
    refundButton.disabled=false;
    refundButton.hidden=status==='requested'||status==='unavailable';
    refundStatus.textContent=status==='requested'
      ? '결제 취소 요청을 접수했어요. 판매자가 리틀리에서 처리하면 광고 제거가 종료돼요.'
      : status==='unavailable'?'취소할 수 있는 결제를 찾지 못했어요. 리틀리 구매 내역을 확인해 주세요.'
      : status==='eligible'?'':'처리 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
  }
  function refreshPanel() {
    if (!panel) return;
    const enabled=adFreeUntil>Date.now();
    if (enabled) {
      const date=new Intl.DateTimeFormat('ko-KR',{dateStyle:'long',timeZone:'Asia/Seoul'}).format(adFreeUntil);
      message.textContent='이 계정은 '+date+'까지 광고 없이 이용할 수 있어요.';
    } else {
      message.textContent=production
        ? '월 1,000원 정기구독이에요. 플레이한자에 로그인한 Google 이메일과 같은 주소로 결제해 주세요. 최초 결제와 갱신은 판매자가 확인한 뒤 적용돼요. 이미 결제했다면 다시 결제하지 말고 리틀리 주문 내역을 확인해 주세요.'
        : '광고 없이 이용하는 기능을 준비 중이에요.';
    }
    signIn.hidden=enabled||signedIn||/^\/login(?:\.html)?$/.test(location.pathname);
    checkout.hidden=enabled||!signedIn||!production;
    refundSection.hidden=!enabled||!refundAccount;
    statusSection.hidden=!returning;
    statusRefresh.hidden=enabled||!signedIn;
    statusText.textContent=enabled
      ? '광고 제거가 적용됐어요.'
      : signedIn
        ? '이 계정에 광고 제거가 아직 적용되지 않았어요. 이미 결제했다면 다시 결제하지 마세요. 판매자 확인 후 이 화면에서 상태를 확인할 수 있어요.'
        : '결제에 사용한 이메일과 같은 Google 계정으로 로그인하면 광고 제거 적용 상태를 확인할 수 있어요.';
    if (returning && !enabled && location.pathname==='/' && new URLSearchParams(location.search).get('membership')==='check') checkout.hidden=true;
  }
  function offerControl(active, session, until=0, canRequestRefund=false) {
    const nextRefundAccount=active&&canRequestRefund?session?.user?.id:null;
    if (nextRefundAccount!==refundAccount) {
      refundAccount=nextRefundAccount;
      clearRefund();
    }
    adFreeUntil=active?until:0;
    signedIn=Boolean(session?.user?.id);
    if (!button) {
      const logo=document.querySelector('.nav-wrap .logo');
      if (!logo) return;
      button=document.createElement('button');
      button.type='button';
      button.setAttribute('aria-haspopup','dialog');
      button.addEventListener('click',()=>{
        if (!panel) {
          panel=document.createElement('dialog');
          panel.className='hanja-adfree-panel';
          panel.setAttribute('aria-labelledby','hanja-adfree-title');
          panel.setAttribute('aria-describedby','hanja-adfree-message');
          panel.innerHTML='<h2 id="hanja-adfree-title" tabindex="-1" autofocus>광고 제거</h2><p id="hanja-adfree-message"></p>' +
            '<div class="hanja-adfree-actions"><a href="/login.html">로그인</a>' +
            '<a data-membership-checkout href="https://litt.ly/chatgpts/sale/CDi72F8" rel="noopener noreferrer" target="_blank" hidden>리틀리에서 월 1,000원 구독</a>' +
            '<form method="dialog"><button type="submit">닫기</button></form></div>' +
            '<section class="hanja-adfree-return" aria-label="광고 제거 적용 상태" hidden>' +
            '<p aria-live="polite" data-membership-status></p>' +
            '<button type="button" data-membership-refresh>광고 제거 상태 다시 확인</button></section>' +
            '<section class="hanja-adfree-refund" aria-label="결제 관리" hidden>' +
            '<p>이번 결제를 환불받으려면 아래에서 요청해 주세요. 다음 달 자동결제만 중단하려면 리틀리 주문 완료 알림의 ‘구매 확인하기’에서 구독을 해지해 주세요.</p>' +
            '<button type="button" data-refund-submit>결제 취소 요청</button>' +
            '<p role="status" data-refund-status></p></section>';
          document.body.appendChild(panel);
          message=panel.querySelector('p');
          signIn=panel.querySelector('a');
          checkout=panel.querySelector('[data-membership-checkout]');
          statusSection=panel.querySelector('.hanja-adfree-return');
          statusText=panel.querySelector('[data-membership-status]');
          statusRefresh=panel.querySelector('[data-membership-refresh]');
          checkout.addEventListener('click',()=>{ returning=true; returnDialogShown=true; setTimeout(refreshPanel,0); });
          statusRefresh.addEventListener('click',()=>location.assign(statusUrl));
          refundSection=panel.querySelector('.hanja-adfree-refund');
          refundButton=panel.querySelector('[data-refund-submit]');
          refundStatus=panel.querySelector('[data-refund-status]');
          refundButton.addEventListener('click',()=>void refundAction(true));
          panel.addEventListener('close',()=>{ clearRefund(); button.focus(); });
        }
        refreshPanel();
        if (!panel.open) {
          panel.showModal();
          void refundAction(false);
        }
      });
      logo.after(button);
    }
    button.className='hanja-adfree-badge'+(active?' is-active':'');
    button.textContent=active?'광고 없음':'광고 제거';
    refreshPanel();
    if (returning && !returnDialogShown) {
      returnDialogShown=true;
      button.click();
    }
  }
  function addAds() {
    if (!production || document.querySelector('script[data-hanja-adsense]')) return;
    (window.adsbygoogle = window.adsbygoogle || []).requestNonPersonalizedAds=1;
    const ad=document.createElement('script');
    ad.dataset.hanjaAdsense='1';
    ad.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3321070604000141&tfat=1';
    ad.async=true; ad.crossOrigin='anonymous';
    document.head.appendChild(ad);
  }
  function showAdFree(session, until, recheckMs, canRequestRefund) {
    document.documentElement.dataset.hanjaAds='ad-free';
    offerControl(true,session,until,canRequestRefund);
    const seenKey='hanja:adfree:first:'+session.user.id+':'+until;
    if (!shownInDocument) {
      shownInDocument=true;
      let seen=false;
      try { seen=localStorage.getItem(seenKey)==='1'; localStorage.setItem(seenKey,'1'); } catch {}
      if (!seen) {
        const notice=document.createElement('div');
        notice.className='hanja-adfree-notice';
        notice.setAttribute('role','status');
        document.body.appendChild(notice);
        requestAnimationFrame(() => { notice.textContent='광고 없이 이용할 수 있어요.'; });
        setTimeout(() => notice.remove(), 3000);
      }
    }
    clearTimeout(expiryTimer);
    expiryTimer=setTimeout(() => void render(), Math.max(1,Math.min(2147483000,until-Date.now()+100,Number.isFinite(recheckMs)?Math.max(30000,recheckMs):2147483000)));
  }
  function showRegular(session=null) {
    document.documentElement.dataset.hanjaAds='ads-eligible';
    offerControl(false,session);
    clearTimeout(expiryTimer);
    addAds();
  }
  async function sessionInfo() {
    if (!window.sb?.auth) return null;
    let timer;
    try {
      return await Promise.race([
        window.sb.auth.getSession().then(r=>r.data?.session ?? null).catch(()=>null),
        new Promise(resolve=> { timer=setTimeout(()=>resolve(null),1800); })
      ]);
    } finally { clearTimeout(timer); }
  }
  async function render() {
    const run=++revision;
    const session=await sessionInfo();
    if (run!==revision) return;
    if (!session?.access_token || !production) { showRegular(session); return; }
    let result;
    try {
      const response=await fetch('/api/ad-pilot',{cache:'no-store',credentials:'same-origin',
        headers:{Authorization:'Bearer '+session.access_token},signal:AbortSignal.timeout(4600)});
      if (response.ok) result=await response.json();
    } catch {}
    if (run!==revision) return;
    if (result?.adFree === true && Number.isSafeInteger(result.validUntil) && result.validUntil>Date.now()) {
      // If an auth event happened after the page already loaded AdSense, start a clean document.
      if (document.querySelector('script[data-hanja-adsense]')) {
        const marker='hanja:adfree:clean-reload';
        try {
          if (sessionStorage.getItem(marker)!=='1') { sessionStorage.setItem(marker,'1'); location.reload(); return; }
        } catch {}
      } else {
        try { sessionStorage.removeItem('hanja:adfree:clean-reload'); } catch {}
      }
      showAdFree(session,result.validUntil,result.recheckMs,result.canRequestRefund===true);
    } else { showRegular(session); }
  }
  function boot() {
    void render();
    window.sb?.auth?.onAuthStateChange(event => {
      if (!['INITIAL_SESSION','SIGNED_IN','SIGNED_OUT','TOKEN_REFRESHED'].includes(event) || followUp) return;
      followUp=true;
      setTimeout(() => { followUp=false; void render(); }, 0);
    });
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot,{once:true});
  else boot();
})();
