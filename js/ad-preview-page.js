(() => {
  'use strict';
  const status = document.querySelector('#status');
  const login = document.querySelector('#sign-in');
  const form = document.querySelector('#claim');
  const learn = document.querySelector('#learn');
  const submit = form.querySelector('button');
  function active(result) {
    form.hidden = true;
    login.hidden = true;
    learn.hidden = false;
    status.textContent = '테스트 이용권이 연결됐어요. 이 브라우저에서 광고 없이 확인할 수 있어요. ' +
      '만료: ' + new Intl.DateTimeFormat('ko-KR', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(result.until);
  }
  async function init() {
    try {
      const result = await window.HanjaAdPreview.status();
      if (!result.enabled) { status.textContent = '이 링크에서는 테스트가 활성화되어 있지 않아요.'; return; }
      if (result.adFree) { active(result); return; }
      if (!window.sb) throw new Error('login_unavailable');
      const session = (await window.sb.auth.getSession()).data?.session;
      login.hidden = Boolean(session);
      form.hidden = !session;
      status.textContent = session ? '리틀리 테스트 주문번호를 넣어 주세요.' : '리틀리에서 주문할 때 쓴 Google 계정으로 로그인해 주세요.';
    } catch { status.textContent = '연결 확인이 늦어지고 있어요. 잠시 후 새로고침해 주세요.'; }
  }
  login.addEventListener('click', async () => {
    login.disabled = true;
    try {
      const { error } = await window.sb.auth.signInWithOAuth({ provider:'google', options:{ redirectTo:location.origin + '/ad-preview' } });
      if (error) throw error;
    } catch { status.textContent = '로그인을 열지 못했어요. 다시 시도해 주세요.'; login.disabled = false; }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); submit.disabled = true;
    try { const result = await window.HanjaAdPreview.claim(form.order.value.trim()); form.reset(); active(result); }
    catch (error) {
      status.textContent = error.status === 403 ? '이 주문을 확인할 수 없어요. 주문번호와 Google 계정을 확인해 주세요.'
        : '연결하지 못했어요. 로그인 상태를 확인하고 다시 시도해 주세요.';
    } finally { submit.disabled = false; }
  });
  void init();
})();
