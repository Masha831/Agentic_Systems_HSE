'use strict';
/* A reservation belongs to this story in the current family archive. */
window.openPrintBook = function (story, {icon, esc}) {
  const covers = {ink: 'Хвойная', wine: 'Вишнёвая', linen: 'Льняная'};
  const dialog = document.createElement('dialog');
  dialog.className = 'edition';
  dialog.setAttribute('aria-labelledby', 'editionTitle');
  const get = selector => dialog.querySelector(selector);
  const sid = story.id;
  const link = order => `<a class="btn btn-secondary" download href="${esc(API.printFile(sid, order.id))}">${icon('i-download')} Скачать PDF</a>`;
  const description = order => `${covers[order.cover]} · ${order.copies} экз. · № ${esc(order.id.slice(0,8))}`;
  dialog.innerHTML = `
    <button type="button" class="edition-close icon-btn" aria-label="Закрыть" autofocus>${icon('i-x')}</button>
    <section class="edition-preview" aria-label="Предпросмотр книги">
      <div class="edition-page"><img hidden alt=""></div>
      <nav aria-label="Страницы макета">
        <button type="button" class="icon-btn" aria-label="Предыдущая страница" disabled>${icon('i-chevron-left')}</button>
        <span role="status">Собираем книгу…</span>
        <button type="button" class="icon-btn" aria-label="Следующая страница" disabled>${icon('i-chevron-right')}</button>
      </nav>
    </section>
    <section class="edition-options">
      <header><p>Семейная книга · 18 × 21 см</p><h2 id="editionTitle">Заказать книгу</h2></header>
      <form>
        <p class="edition-story">«${esc(story.title)}»<br>Все сохранённые главы этой истории</p>
        <fieldset><legend>Обложка · <span>${covers.ink}</span></legend>
          ${Object.entries(covers).map(([key,name])=>`<label title="${name}"><input type="radio" name="cover" value="${key}" aria-label="${name}" ${key==='ink'?'checked':''}></label>`).join('')}
        </fieldset>
        <div class="edition-count"><label for="editionCopies">Тираж</label>
          <div><button type="button" aria-label="Уменьшить тираж" disabled>−</button>
          <input id="editionCopies" name="copies" type="number" inputmode="numeric" min="1" max="20" required value="1">
          <button type="button" aria-label="Увеличить тираж">+</button></div>
        </div>
        <p class="edition-info">Пробная заявка сохранится в этом архиве. Без оплаты и отправки в типографию.</p>
        <button type="submit" class="btn btn-primary" disabled>Сохранить заявку</button>
        <p class="edition-error" role="alert" hidden></p>
        <button type="button" class="btn btn-secondary edition-retry" hidden>Обновить макет</button>
      </form>
      <div class="edition-result" hidden tabindex="-1"></div>
      <details hidden><summary>Сохранённые заявки</summary><div></div></details>
      <p class="edition-history-error" role="alert" hidden>Не удалось загрузить список заявок.</p>
    </section>`;
  const form = get('form');
  const {copies, cover} = form.elements;
  const [less, more] = dialog.querySelectorAll('.edition-count button');
  const [prev, next] = dialog.querySelectorAll('nav button');
  const image = get('img');
  const status = get('[role="status"]');
  const submit = get('[type="submit"]');
  const retry = get('.edition-retry');
  const error = get('.edition-error');
  let request, preview, index = 0;
  function turn(i) {
    index = i;
    const count = preview.pages.length;
    image.src = 'data:image/jpeg;base64,' + preview.pages[i];
    image.alt = i ? `Страница ${i}` : `Обложка: ${story.title}`;
    image.hidden = false;
    image.classList.toggle('edition-cover', i===0);
    status.textContent = `${i ? 'Страница '+i : 'Обложка'} · ${i+1} / ${count}`;
    prev.disabled = i === 0;
    next.disabled = i === count-1;
  }
  function showError(e) {
    error.textContent = e.status ? e.message : 'Нет связи с сервером. Проверьте подключение.';
    error.hidden = retry.hidden = false;
    submit.disabled = true;
  }
  async function load() {
    request?.abort();
    const controller = request = new AbortController();
    get('legend span').textContent = covers[cover.value];
    status.textContent = 'Собираем книгу…';
    image.hidden = error.hidden = retry.hidden = true;
    prev.disabled = next.disabled = submit.disabled = true;
    preview = null;
    try {
      const result = await API.printPreview(sid, cover.value, controller.signal);
      if (controller.signal.aborted) return;
      preview = result;
      turn(0);
      submit.disabled = false;
    } catch (e) {
      if (controller.signal.aborted) return;
      status.textContent = 'Макет не готов';
      showError(e);
    }
  }
  async function history() {
    try {
      const orders = await API.printOrders(sid);
      get('details div').innerHTML = orders.map(o => `<article><p>${description(o)}</p>${link(o)}</article>`).join('');
      get('details').hidden = !orders.length;
      get('.edition-history-error').hidden = true;
    } catch { get('.edition-history-error').hidden = false; }
  }
  function count() {
    less.disabled = copies.valueAsNumber <= 1;
    more.disabled = copies.valueAsNumber >= 20;
  }
  less.onclick = () => { copies.stepDown(); count(); };
  more.onclick = () => { copies.stepUp(); count(); };
  copies.oninput = count;
  prev.onclick = () => turn(index-1);
  next.onclick = () => turn(index+1);
  get('fieldset').onchange = load;
  retry.onclick = load;
  form.onsubmit = async e => {
    e.preventDefault();
    if (!preview || submit.disabled) return;
    const body = {cover:cover.value, copies:copies.valueAsNumber, revision:preview.revision};
    submit.disabled = get('fieldset').disabled = copies.disabled = less.disabled = more.disabled = true;
    submit.textContent = 'Сохраняем…';
    try {
      const order = await API.reservePrint(sid, body);
      form.hidden = get('details').hidden = true;
      get('h2').textContent = 'Заявка сохранена';
      const result = get('.edition-result');
      result.innerHTML = `<p>${description(order)}</p><p class="edition-info">Макет сохранён в этом архиве. Оплаты не было, в типографию ничего не отправлено.</p>${link(order)}`;
      result.hidden = false;
      result.focus();
    } catch (e) {
      get('fieldset').disabled = copies.disabled = false;
      count();
      submit.textContent = 'Сохранить заявку';
      showError(e);
      history();
    }
  };
  const close = () => dialog.close();
  get('.edition-close').onclick = close;
  window.addEventListener('hashchange', close);
  dialog.onclose = () => {
    window.removeEventListener('hashchange', close);
    request?.abort();
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  history();
  load();
};
