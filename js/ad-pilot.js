(() => {
  'use strict';
  const production = location.hostname === 'hanja.chatgpts.kr';
  let revision = 0;
  let shownInDocument = false;
  let expiryTimer;
  let followUp = false;
  let button, panel, message, signIn, checkout;
  let adFreeUntil=0;
  let signedIn=false;
  function refreshPanel() {
    if (!panel) return;
    const enabled=adFreeUntil>Date.now();
    if (enabled) {
      const date=new Intl.DateTimeFormat('ko-KR',{dateStyle:'long',timeZone:'Asia/Seoul'}).format(adFreeUntil);
      message.textContent='이 계정은 '+date+'까지 광고 없이 이용할 수 있어요.';
    } else {
      message.textContent=production
        ? '월 100원 자동결제 베타예요. 플레이한자에 로그인하는 것과 같은 이메일로 결제해 주세요. 광고 제거는 판매자가 주문을 확인한 뒤 수동으로 적용해요.'
        : '광고 없이 이용하는 기능을 준비 중이에요.';
    }
    signIn.hidden=enabled||signedIn||/^\/login(?:\.html)?$/.test(location.pathname);
    checkout.hidden=enabled||!signedIn||!production;
  }
  function offerControl(active, session, until=0) {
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
          panel.innerHTML='<h2 id="hanja-adfree-title">광고 제거</h2><p id="hanja-adfree-message"></p>' +
            '<div class="hanja-adfree-actions"><a href="/login.html">로그인</a>' +
            '<a data-beta-checkout href="https://litt.ly/chatgpts/sale/sqbPCoz" rel="noopener noreferrer" target="_blank" hidden>월 100원 베타 신청</a>' +
            '<form method="dialog"><button type="submit" autofocus>닫기</button></form></div>';
          document.body.appendChild(panel);
          message=panel.querySelector('p');
          signIn=panel.querySelector('a');
          checkout=panel.querySelector('[data-beta-checkout]');
          panel.addEventListener('close',()=>button.focus());
        }
        refreshPanel();
        if (!panel.open) panel.showModal();
      });
      logo.after(button);
    }
    button.className='hanja-adfree-badge'+(active?' is-active':'');
    button.textContent=active?'광고 없음':'광고 제거';
    refreshPanel();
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
  function showAdFree(session, until, recheckMs) {
    document.documentElement.dataset.hanjaAds='ad-free';
    offerControl(true,session,until);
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
      showAdFree(session,result.validUntil,result.recheckMs);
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
