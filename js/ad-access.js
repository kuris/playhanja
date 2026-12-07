(() => {
  'use strict';
  const endpoint = '/api/ad-preview';
  let revision = 0;
  let pendingSession;
  function getSession() {
    if (!window.sb?.auth) return Promise.resolve(null);
    if (!pendingSession) {
      pendingSession = window.sb.auth.getSession()
        .then(result => result.data?.session ?? null)
        .catch(() => null)
        .finally(() => { pendingSession = null; });
    }
    return pendingSession;
  }
  async function call(method, body, session) {
    const headers = session?.access_token ? { Authorization: 'Bearer ' + session.access_token } : {};
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(endpoint, {
      method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
      cache: 'no-store', signal: AbortSignal.timeout(7500)
    });
    if (response.status === 404) return { enabled: false, adFree: false };
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error('ad-test'), { status: response.status, code: result.error });
    return result;
  }
  function loadExistingAds() {
    if (document.querySelector('script[data-hanja-adsense]')) return;
    // Actual ads belong only on the registered production host. Preview tests
    // the same decision without sending test traffic to the advertising network.
    document.documentElement.dataset.hanjaAds = 'ads-eligible';
    if (location.hostname !== 'hanja.chatgpts.kr') return;
    (window.adsbygoogle = window.adsbygoogle || []).requestNonPersonalizedAds = 1;
    const script = document.createElement('script');
    script.dataset.hanjaAdsense = '1';
    script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-3321070604000141&tfat=1';
    script.async = true;
    script.crossOrigin = 'anonymous';
    document.head.appendChild(script);
  }
  async function apply() {
    const version = ++revision;
    const session = await getSession();
    let status = { adFree: false };
    if (session?.access_token && location.hostname !== 'hanja.chatgpts.kr') {
      try { status = await call('GET', null, session); } catch { /* preview only; no test ad traffic */ }
    }
    if (version !== revision) return;
    if (status.adFree === true) document.documentElement.dataset.hanjaAds = 'ad-free';
    else loadExistingAds();
  }
  window.HanjaAdPreview = {
    async status() { return call('GET', null, await getSession()); },
    async claim(order) { return call('POST', { order }, await getSession()); }
  };
  if (!document.querySelector('meta[name="google-adsense-account"]')) return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, { once: true });
  else void apply();
  if (window.sb?.auth) window.sb.auth.onAuthStateChange(() => { setTimeout(apply, 0); });
})();
