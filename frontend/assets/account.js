'use strict';
window.createAccount = function ({D,esc,icon,openSheet,toast,busy,hasGuestWork}) {
  const user=D.user, family=user.family;
  const submit=(label,kind='primary')=>`<button type="submit" class="btn btn-${kind}">${label}</button>`;
  const go=(action,label,style='word-btn')=>`<button type="button" class="${style}" data-profile="${action}">${label}</button>`;
  const field=(name,label,options='')=>`<label>${label}<input class="input" name="${name}" required ${options}></label>`;
  const warning='Все участники видят и могут менять записи в общей книге. Личные истории остаются у вас.';
  function menu() {
    return `<button type="button" class="me account-entry" data-action="account">
      <span class="avatar avatar-sm t-neutral" aria-hidden="true">${user.login?esc(user.initials):icon('i-users')}</span>
      <span class="od-field"><span class="me-name">${user.login?esc(user.fullName):'Войти или создать аккаунт'}</span>
      <span class="me-sub">${!user.login?'Пригласить семью':family?.active?esc(family.name):'Личная книга'}</span></span>
      ${icon('i-chevron-right')}</button>`;
  }
  function show(title,body,action='') {
    openSheet(title,`<form class="account-form">${body}<p class="account-error" role="alert"></p></form>`);
    const form=document.querySelector('.account-form');
    form.addEventListener('submit',e=>{
      e.preventDefault();
      if(action) send(form,action,Object.fromEntries(new FormData(form)));
    });
    form.addEventListener('click',async e=>{
      const control=e.target.closest('[data-profile]');
      if(!control)return;
      const dest=control.dataset.profile;
      if(dest==='copy'){
        const code=form.querySelector('output').textContent;
        try { await navigator.clipboard.writeText(code); control.textContent='Код скопирован'; }
        catch { form.querySelector('.account-error').textContent='Выделите и скопируйте код вручную.'; }
      } else if(['logout','family/personal','family/shared','family/invite','family/leave'].includes(dest)) {
        send(form,dest,{});
      } else open(dest);
    });
  }
  function open(view='') {
    const back=go('main','Назад');
    if(!user.login) {
      const register=view==='register';
      const hasWork=hasGuestWork();
      show(register?'Создать аккаунт':'Войти',`
        <p class="help">${register?'Сохраните рассказы в личной книге. Потом можно создать семью или ввести код приглашения.':'Войдите, чтобы открыть свою книгу или присоединиться к семье.'}</p>
        ${!register && hasWork?'<p class="help">При входе в другой аккаунт гостевые записи станут недоступны. Чтобы сохранить их, создайте аккаунт.</p>':''}
        ${register?field('name','Ваше имя','autocomplete="name" maxlength="60" placeholder="Анна"'):''}
        ${field('login','Логин','autocomplete="username" autocapitalize="none" maxlength="32" minlength="3" placeholder="Например, anna_23"')}
        ${field('password','Пароль',`type="password" autocomplete="${register?'new':'current'}-password" minlength="8" maxlength="128" placeholder="Минимум 8 символов"`)}
        ${register && user.transfer && !hasWork?`<details><summary>Перенести прежний архив</summary>
        <label>Код переноса<input class="input" name="transfer" autocomplete="off"></label>
        <p class="help">Для записей, сделанных до появления аккаунтов на этом сервере.</p></details>`:''}
        ${submit(register?'Создать аккаунт':'Войти')}
        ${register?go('main','Уже есть аккаунт'):go('register','Создать аккаунт','btn btn-secondary')}`,register?'register':'login');
      return;
    }
    if(view==='create') return show('Создать семью',`<p class="help">${warning}</p>
      ${field('name','Название семьи','maxlength="60" placeholder="Например, Орловы"')}
      ${submit('Создать и получить код')}${back}`,'family/create');
    if(view==='join') return show('Войти в семью',`<p class="help">Введите код от близкого человека. ${warning}</p>
      ${field('code','Код семьи','maxlength="32" autocapitalize="characters" autocomplete="off" placeholder="XXXXX-XXXXX"')}
      ${submit('Присоединиться')}${back}`,'family/join');
    if(view==='leave') return show('Выйти из семьи?',`<p>Все общие записи останутся в семье «${esc(family.name)}». Для возвращения понадобится новый код.</p>
      ${go('family/leave','Выйти из семьи','btn btn-primary')}${back}`);
    if(view==='invite') return show('Пригласить близкого',`<p>Один код для одного человека. Он действует сутки. Предыдущий код перестанет работать.</p>
      ${go('family/invite','Получить новый код','btn btn-primary')}${back}`);
    show('Аккаунт и семья',`<div><h3>${esc(user.fullName)}</h3><p class="help">@${esc(user.login)}</p></div>
      ${family?`<div class="book-picker">
        ${['Личная книга',family.name].map((label,i)=>`<button type="button" data-profile="family/${i?'shared':'personal'}" ${i===Number(family.active)?'disabled':''}>
          ${icon(i?'i-tree':'i-book')}<span>${esc(label)}<small>${i?'Видна всей семье':'Только для вас'}</small></span>${i===Number(family.active)?icon('i-check'):''}</button>`).join('')}
      </div>
      <div><h3>В семье · ${family.members.length}</h3><p class="help">${family.members.map(esc).join(', ')}</p></div>
      ${family.owner?go('invite','Пригласить близкого','btn btn-primary'):go('leave','Выйти из семьи')}`:
      `<p class="help">Сейчас ваша книга видна только вам. Для общих историй создайте семью или введите код близкого человека.</p>
      ${go('create','Создать семью','btn btn-primary')}${go('join','Ввести код семьи','btn btn-secondary')}`}
      ${go('logout','Выйти из аккаунта')}`);
  }
  function invitation(code) {
    show('Код семьи',`<p>Передайте этот код одному близкому. Он действует сутки, до первого использования.</p>
      <output>${esc(code)}</output>${go('copy','Скопировать код','btn btn-primary')}
      <p class="help">Близкому нужно открыть этот же сервис, войти в свой аккаунт и нажать «Ввести код семьи».</p>
      ${go('main','К моей семье')}`);
  }
  function reload(hash='#/') {
    history.replaceState(null,'',hash);
    location.reload();
  }
  let sending=false;
  async function send(form,action,data) {
    if(sending)return;
    const error=form.querySelector('.account-error');
    if(busy()) {error.textContent='Сначала завершите запись или сохранение.';return;}
    error.textContent='';
    sending=true;
    form.inert=true;
    try {
      const result=await API.account(action,data);
      if(action==='family/invite') return invitation(result.code);
      if(result.code) {
        try { sessionStorage.setItem('pomnu-invite',result.code); } catch {}
      }
      try { localStorage.setItem('pomnu-switch',String(Date.now())); } catch {}
      reload(action==='register'?'#/account':'#/');
    } catch(e) {
      error.textContent=typeof e.data==='string'?e.data:'Не удалось выполнить действие. Проверьте соединение.';
    } finally {form.inert=false;sending=false;}
  }
  function afterBoot() {
    if(!D.server)return;
    if(['#/account','#/register'].includes(location.hash)) {
      const registering=location.hash==='#/register';
      history.replaceState(null,'','#/');
      open(registering?'register':'main');
    }
    try {
      const code=sessionStorage.getItem('pomnu-invite');
      sessionStorage.removeItem('pomnu-invite');
      if(code && family?.owner) invitation(code);
    } catch {}
    window.addEventListener('storage',e=>{
      if(e.key!=='pomnu-switch')return;
      if(!busy())reload();
      else toast('Аккаунт изменился в другой вкладке. Скачайте запись и обновите страницу.');
    });
    window.addEventListener('pageshow',e=>{if(e.persisted)reload();});
  }
  return {open,menu,afterBoot};
};
