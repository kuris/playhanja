(() => {
  'use strict';
  const production = location.hostname === 'hanja.chatgpts.kr';
  let revision = 0;
  let shownInDocument = false;
  let expiryTimer;
  let followUp = false;
  let badge;
  function addAds() {
    if (!production || document.querySelector('script[data-hanja-adsense]')) return;
    (window.adsbygoogle = window.adsbygoogle || []).requestNonPersonalizedAds=1;
    const ad=document.createElement('script');
    ad.dataset.hanjaAdsense='1';
    ad.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3321070604000141&tfat=1';
    ad.async=true; ad.crossOrigin='anonymous';
    document.head.appendChild(ad);
  }
  function showAdFree(session, until) {
    document.documentElement.dataset.hanjaAds='ad-free';
    if (!badge) {
      badge=document.createElement('span');
      badge.className='hanja-adfree-badge';
      badge.textContent='광고 없음';
      const authBox=document.querySelector('.nav-wrap .auth-box');
      const logo=document.querySelector('.nav-wrap .logo');
      if (authBox) authBox.before(badge);
      else if (logo) logo.after(badge);
      else document.body.prepend(badge);
    }
    badge.hidden=false;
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
    expiryTimer=setTimeout(() => void render(), Math.max(1,Math.min(2147483000,until-Date.now()+100)));
  }
  function showRegular() {
    document.documentElement.dataset.hanjaAds='ads-eligible';
    if (badge) badge.hidden=true;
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
    if (!session?.access_token || !production) { showRegular(); return; }
    let result;
    try {
      const response=await fetch('/api/ad-pilot',{cache:'no-store',credentials:'same-origin',
        headers:{Authorization:'Bearer '+session.access_token},signal:AbortSignal.timeout(3200)});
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
      showAdFree(session,result.validUntil);
    } else { showRegular(); }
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
