(() => {
  'use strict';
  const args = new URLSearchParams(location.hash.slice(1));
  const exp = Number(args.get('until'));
  const token = args.get('key') || '';
  if (location.hash) history.replaceState(null,'',location.pathname + location.search);
  const apply = document.querySelector('#apply');
  const reset = document.querySelector('#reset');
  const badge = document.querySelector('#badge');
  const ad = document.querySelector('#ad-slot');
  const notice = document.querySelector('#notice');
  const detail = document.querySelector('#detail');
  const available = Number.isSafeInteger(exp) && exp > Date.now() && /^[a-f0-9]{64}$/.test(token);
  let shown = false;
  let timer;
  if (!available) {
    apply.disabled = true;
    detail.textContent = '테스트 주문을 적용하려면 채팅으로 받은 전용 링크로 열어 주세요.';
  }
  function render(adFree) {
    document.documentElement.dataset.hanjaAds = adFree ? 'ad-free' : 'ads-eligible';
    badge.hidden = !adFree;
    ad.hidden = adFree;
    apply.hidden = adFree;
    reset.hidden = !adFree;
    detail.textContent = adFree ? '테스트 주문이 확인됐어요. 광고 자리가 사라졌어요.' : '지금은 광고 자리가 보이는 상태예요.';
    if (adFree && !shown) {
      shown = true;
      notice.hidden = false;
      timer = setTimeout(() => { notice.hidden = true; }, 3000);
    } else {
      clearTimeout(timer);
      notice.hidden = true;
    }
  }
  apply.addEventListener('click', async () => {
    apply.disabled = true;
    try {
      const response = await fetch('/api/ad-compare',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ exp,token }),cache:'no-store',signal:AbortSignal.timeout(7000)});
      const data = await response.json();
      if (!response.ok || data.previewOnly !== true || data.adFree !== true) throw new Error('invalid_preview');
      render(true);
      reset.focus();
    } catch {
      detail.textContent = '테스트 주문을 확인하지 못했어요. 링크 유효 시간을 확인해 주세요.';
    } finally { apply.disabled = false; }
  });
  reset.addEventListener('click', () => { render(false); apply.focus(); });
})();
