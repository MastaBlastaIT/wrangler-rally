"use strict";

(() => {
  const runner = document.getElementById("runner");
  const shell = document.getElementById("rooms-app");
  const roomsSection = document.getElementById("rooms");
  const stateLabel = document.getElementById("rooms-state-label");
  if (!shell) return;

  const ROOM_KEY = "wrangler-rally:active-room";
  const NICK_KEY = "wrangler-rally:nickname";
  const MAX_SCORE = 10000;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const config = globalThis.wranglerRoomsConfig;
  const url = typeof config?.url === "string" ? config.url.trim() : "";
  const publishableKey = typeof config?.publishableKey === "string" ? config.publishableKey.trim() : "";
  const turnstileSiteKey = config?.turnstileSiteKey?.trim() || "";
  const hasConfig = Boolean(url && publishableKey);
  const configIsUsable = (() => {
    if (!hasConfig) return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  })();

  const scoreFormatter = new Intl.NumberFormat("ru-RU");
  const dateFormatter = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });
  const timeFormatter = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });

  function emptyBoard(roomId = null) {
    return { roomId, members: [], scores: new Map(), loading: false, error: "", status: "" };
  }

  const state = {
    client: null,
    session: null,
    rooms: [],
    roomsError: "",
    activeRoomId: null,
    mode: "solo",
    board: emptyBoard(),
    boardToken: 0,
    invite: "",
    hasInviteParam: false,
    inviteLink: "",
    inviteError: "",
    inviteLoading: false,
    inviteToken: 0,
    copyNotice: "",
    copyTone: "",
    nickname: "",
    notice: null,
    authError: "",
    busy: { auth: false, create: false, join: false },
    scoreQueue: Promise.resolve(),
  };

  let els = null;
  let inviteScrolled = false;
  let runRoomId = null;

  const skeleton = `
    <div id="rooms-loading" class="rooms-loading" role="status">Подключаем комнаты…</div>
    <div id="rooms-bar" class="rooms-bar" hidden>
      <p class="rooms-identity">Вы в рейде как <strong id="rooms-nickname">игрок</strong></p>
      <div class="rooms-mode" role="group" aria-label="Куда отправлять результаты заездов">
        <button type="button" id="rooms-mode-solo" aria-pressed="true">Одиночный</button>
        <button type="button" id="rooms-mode-room" aria-pressed="false">В комнате</button>
      </div>
    </div>
    <p id="rooms-notice" class="rooms-notice" role="status" hidden></p>
    <div id="rooms-unavailable" class="rooms-unavailable" hidden>
      <p class="eyebrow">Без комнат</p>
      <h3 id="rooms-unavailable-title">Комнаты пока выключены</h3>
      <p id="rooms-unavailable-copy"></p>
    </div>
    <div id="rooms-guest" class="rooms-guest" hidden>
      <div class="rooms-guest-copy">
        <p class="eyebrow">Анонимный вход</p>
        <h3 id="rooms-guest-title">Соберите свой рейд</h3>
        <p id="rooms-guest-copy">Создавайте комнаты, зовите друзей и сравнивайте лучшие заезды.</p>
        <ol class="rooms-steps">
          <li><span>01</span><span>Создайте комнату или откройте ссылку приглашения</span></li>
          <li><span>02</span><span>Позовите своих: ссылку выдаёт только организатор</span></li>
          <li><span>03</span><span>Сыграйте заезд и сравните результат в таблице</span></li>
        </ol>
      </div>
      <form id="rooms-signin-form" class="rooms-form rooms-signin" novalidate>
        <div class="rooms-field">
          <label for="rooms-signin-nick">Ник в рейде</label>
          <input id="rooms-signin-nick" name="nickname" type="text" maxlength="32" autocomplete="nickname" required placeholder="Например, Штурман">
        </div>
        <button id="rooms-signin-submit" class="primary" type="submit">Войти анонимно</button>
        <div id="rooms-captcha" hidden></div>
        <p id="rooms-signin-error" class="rooms-form-note" role="alert" hidden></p>
        <p class="rooms-hint">Без почты и пароля. Сессия живёт в этом браузере – при очистке данных доступ к комнатам пропадёт.</p>
      </form>
    </div>
    <div id="rooms-lobby" hidden>
      <div class="rooms-layout">
        <div class="rooms-column">
          <article id="rooms-active" class="rooms-active" data-mode="solo">
            <div class="rooms-active-head">
              <div class="rooms-active-copy">
                <p class="eyebrow" id="rooms-active-kicker">Режим</p>
                <h3 id="rooms-active-title" tabindex="-1">Одиночный рейд</h3>
                <p id="rooms-active-meta" class="rooms-meta">Результаты остаются в этом браузере. Комната не выбрана.</p>
              </div>
              <p id="rooms-active-badge" class="rooms-badge" hidden></p>
            </div>
            <div id="rooms-invite-owner" class="rooms-invite" hidden>
              <div class="rooms-invite-head">
                <label id="rooms-invite-label" for="rooms-invite-link">Ссылка-приглашение</label>
                <button id="rooms-invite-retry" class="text-btn" type="button" hidden>Получить ещё раз</button>
              </div>
              <div class="rooms-invite-row">
                <input id="rooms-invite-link" type="text" readonly value="" placeholder="Готовим ссылку…" aria-describedby="rooms-copy-status">
                <button id="rooms-copy" class="primary" type="button">Скопировать</button>
              </div>
              <p id="rooms-copy-status" class="rooms-hint" role="status"></p>
            </div>
            <p id="rooms-guest-invite-note" class="rooms-hint" hidden>Ссылку приглашения выдаёт организатор комнаты.</p>
            <p id="rooms-score-status" class="rooms-score-status" role="status"></p>
          </article>

          <div class="rooms-forms">
            <section class="rooms-panel" aria-labelledby="rooms-create-title">
              <p class="eyebrow">Новая</p>
              <h3 id="rooms-create-title">Создать комнату</h3>
              <form id="rooms-create-form" class="rooms-form" novalidate>
                <div class="rooms-field">
                  <label for="rooms-title-input">Название</label>
                  <input id="rooms-title-input" name="title" type="text" maxlength="60" required placeholder='Например, "Штрудель-рейд на даче"' autocomplete="off">
                </div>
                <div class="rooms-field">
                  <label for="rooms-create-nick">Ваш ник</label>
                  <input id="rooms-create-nick" name="nickname" type="text" maxlength="32" autocomplete="nickname" required placeholder="Штурман">
                </div>
                <button id="rooms-create-submit" class="primary" type="submit">Создать комнату</button>
                <p id="rooms-create-error" class="rooms-form-note" role="alert" hidden></p>
              </form>
            </section>
            <section class="rooms-panel" aria-labelledby="rooms-join-title">
              <p class="eyebrow">По ссылке</p>
              <h3 id="rooms-join-title">Вступить в комнату</h3>
              <form id="rooms-join-form" class="rooms-form" novalidate>
                <div class="rooms-field">
                  <label for="rooms-invite-input">Ссылка или UUID</label>
                  <input id="rooms-invite-input" name="invite" type="text" maxlength="2048" required placeholder="https://…/?invite=…" autocomplete="off" spellcheck="false">
                </div>
                <div class="rooms-field">
                  <label for="rooms-join-nick">Ваш ник</label>
                  <input id="rooms-join-nick" name="nickname" type="text" maxlength="32" autocomplete="nickname" required placeholder="Штурман">
                </div>
                <button id="rooms-join-submit" class="primary" type="submit">Вступить</button>
                <p id="rooms-join-error" class="rooms-form-note" role="alert" hidden></p>
              </form>
            </section>
          </div>

          <section class="rooms-list-wrap" aria-labelledby="rooms-list-title">
            <div class="rooms-list-head">
              <h3 id="rooms-list-title">Мои комнаты</h3>
              <button id="rooms-refresh-rooms" class="text-btn" type="button">Обновить</button>
            </div>
            <p id="rooms-list-empty" class="rooms-empty" hidden></p>
            <ul id="rooms-list" class="rooms-list"></ul>
          </section>
        </div>

        <aside id="rooms-board" class="rooms-board" aria-labelledby="rooms-board-title" aria-busy="false">
          <div class="rooms-board-head">
            <div>
              <p class="eyebrow">Таблица рейда</p>
              <h3 id="rooms-board-title">Лучшие заезды</h3>
            </div>
            <button id="rooms-board-refresh" class="rooms-refresh" type="button">Обновить</button>
          </div>
          <p id="rooms-board-room" class="rooms-board-room"></p>
          <div id="rooms-table-wrap" class="rooms-table-wrap">
            <table class="rooms-table">
              <caption class="sr-only">Лучшие результаты участников активной комнаты</caption>
              <thead>
                <tr><th scope="col">#</th><th scope="col">Игрок</th><th scope="col">Лучший</th></tr>
              </thead>
              <tbody id="rooms-board-body"></tbody>
            </table>
          </div>
          <p id="rooms-board-empty" class="rooms-board-empty" hidden></p>
          <p id="rooms-board-status" class="rooms-board-status" role="status"></p>
          <p class="rooms-board-foot">В зачёт идёт лучший заезд. Максимум – 10 000.</p>
        </aside>
      </div>
    </div>
  `;

  shell.innerHTML = skeleton;
  cacheElements();
  bindEvents();
  if (runner) {
    runner.addEventListener("rally:started", () => {
      runRoomId = state.mode === "room" ? getActiveRoom()?.id ?? null : null;
    });
    runner.addEventListener("rally:finished", onRallyFinished);
  }
  void init();

  function cacheElements() {
    const byId = (id) => document.getElementById(id);
    els = {
      loading: byId("rooms-loading"),
      bar: byId("rooms-bar"),
      nickname: byId("rooms-nickname"),
      modeSolo: byId("rooms-mode-solo"),
      modeRoom: byId("rooms-mode-room"),
      notice: byId("rooms-notice"),
      unavailable: byId("rooms-unavailable"),
      unavailableTitle: byId("rooms-unavailable-title"),
      unavailableCopy: byId("rooms-unavailable-copy"),
      guest: byId("rooms-guest"),
      guestTitle: byId("rooms-guest-title"),
      guestCopy: byId("rooms-guest-copy"),
      signinForm: byId("rooms-signin-form"),
      signinNick: byId("rooms-signin-nick"),
      signinSubmit: byId("rooms-signin-submit"),
      signinError: byId("rooms-signin-error"),
      captcha: byId("rooms-captcha"),
      lobby: byId("rooms-lobby"),
      active: byId("rooms-active"),
      activeKicker: byId("rooms-active-kicker"),
      activeTitle: byId("rooms-active-title"),
      activeMeta: byId("rooms-active-meta"),
      activeBadge: byId("rooms-active-badge"),
      inviteOwner: byId("rooms-invite-owner"),
      inviteRetry: byId("rooms-invite-retry"),
      inviteLink: byId("rooms-invite-link"),
      copy: byId("rooms-copy"),
      copyStatus: byId("rooms-copy-status"),
      guestInviteNote: byId("rooms-guest-invite-note"),
      scoreStatus: byId("rooms-score-status"),
      createForm: byId("rooms-create-form"),
      createTitle: byId("rooms-title-input"),
      createNick: byId("rooms-create-nick"),
      createSubmit: byId("rooms-create-submit"),
      createError: byId("rooms-create-error"),
      joinForm: byId("rooms-join-form"),
      joinInvite: byId("rooms-invite-input"),
      joinNick: byId("rooms-join-nick"),
      joinSubmit: byId("rooms-join-submit"),
      joinError: byId("rooms-join-error"),
      refreshRooms: byId("rooms-refresh-rooms"),
      listEmpty: byId("rooms-list-empty"),
      list: byId("rooms-list"),
      board: byId("rooms-board"),
      boardRefresh: byId("rooms-board-refresh"),
      boardRoom: byId("rooms-board-room"),
      tableWrap: byId("rooms-table-wrap"),
      boardBody: byId("rooms-board-body"),
      boardEmpty: byId("rooms-board-empty"),
      boardStatus: byId("rooms-board-status"),
    };
  }

  function bindEvents() {
    els.signinForm.addEventListener("submit", handleSignIn);
    els.createForm.addEventListener("submit", handleCreate);
    els.joinForm.addEventListener("submit", handleJoin);
    els.modeSolo.addEventListener("click", () => setMode("solo"));
    els.modeRoom.addEventListener("click", () => setMode("room"));
    els.refreshRooms.addEventListener("click", () => { void refreshFromButton(); });
    els.boardRefresh.addEventListener("click", () => {
      if (!state.activeRoomId || state.board.loading) return;
      void withButton(els.boardRefresh, "Обновляем…", () => loadBoard(state.activeRoomId));
    });
    els.copy.addEventListener("click", () => { void copyInvite(); });
    els.inviteRetry.addEventListener("click", () => {
      if (state.activeRoomId) void loadOwnerInvite(state.activeRoomId);
    });
    els.list.addEventListener("click", onRoomListClick);
    els.inviteLink.addEventListener("focus", () => els.inviteLink.select());
    els.inviteLink.addEventListener("click", () => els.inviteLink.select());
    for (const [form, error] of [
      [els.signinForm, els.signinError],
      [els.createForm, els.createError],
      [els.joinForm, els.joinError],
    ]) {
      form.addEventListener("input", () => clearFormError(error));
    }
  }

  async function init() {
    state.nickname = readStore(NICK_KEY).trim().slice(0, 32);
    readInviteFromLocation();
    fillNickInputs();
    if (stateLabel) stateLabel.textContent = "Подключаем…";

    if (!configIsUsable) {
      showUnavailable("config");
      return;
    }
    if (typeof globalThis.supabase?.createClient !== "function") {
      showUnavailable("client");
      return;
    }

    try {
      state.client = globalThis.supabase.createClient(url, publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      });
    } catch (error) {
      console.warn("[rooms] client", error);
      showUnavailable("client");
      return;
    }

    try {
      const { data, error } = await state.client.auth.getSession();
      if (error) {
        const message = String(error.message || "").toLowerCase();
        if (!message.includes("session missing") && !message.includes("auth session missing")) throw error;
      }
      state.session = data?.session ?? null;
      if (state.session) state.authError = "";
    } catch (error) {
      console.warn("[rooms] session", error);
      state.authError = friendly(error, "Не удалось проверить сессию комнат.");
    }

    if (state.session) {
      await enterLobby({ restore: !state.invite });
      if (state.invite && !state.notice) {
        state.notice = {
          text: "Ссылка приглашения распознана. Введите ник и вступите в комнату.",
          tone: "info",
        };
        renderNotice();
      }
      maybeScrollToInvite();
    } else {
      renderGuest();
    }

    shell.setAttribute("aria-busy", "false");
  }

  function readInviteFromLocation() {
    let raw;
    try {
      raw = new URLSearchParams(location.search).get("invite");
    } catch {
      raw = null;
    }
    if (raw === null) return;
    state.hasInviteParam = true;
    const value = raw.trim();
    if (UUID_RE.test(value)) {
      state.invite = value.toLowerCase();
      return;
    }
    state.invite = "";
    state.notice = {
      text: "Ссылка приглашения выглядит неполной. Попросите организатора скопировать её ещё раз.",
      tone: "error",
    };
  }

  function showUnavailable(reason) {
    els.loading.hidden = true;
    els.unavailable.hidden = false;
    els.guest.hidden = true;
    els.lobby.hidden = true;
    els.bar.hidden = true;
    els.unavailableTitle.textContent = reason === "client"
      ? "Не удалось загрузить комнаты"
      : "Комнаты пока выключены";
    let copy = reason === "client"
      ? "Сетевой клиент не загрузился. Одиночный рейд работает как обычно, результат остаётся в браузере."
      : "Для комнат нужен подключённый Supabase. Одиночный рейд работает как обычно, результат остаётся в браузере.";
    if (state.hasInviteParam) copy += " Ссылка приглашения сейчас не откроется.";
    els.unavailableCopy.textContent = copy;
    if (stateLabel) stateLabel.textContent = "Одиночный режим";
    renderNotice();
    shell.setAttribute("aria-busy", "false");
    maybeScrollToInvite();
  }

  function renderGuest() {
    const invited = Boolean(state.invite);
    els.loading.hidden = true;
    els.unavailable.hidden = true;
    els.lobby.hidden = true;
    els.guest.hidden = false;
    els.bar.hidden = true;
    els.guestTitle.textContent = invited ? "Вас пригласили в рейд" : "Соберите свой рейд";
    els.guestCopy.textContent = invited
      ? "Введите ник, войдите анонимно и присоединитесь к комнате. Почта и пароль не нужны."
      : "Создавайте комнаты, зовите друзей и сравнивайте лучшие заезды. Вход анонимный: без почты и пароля.";
    els.signinSubmit.textContent = invited ? "Войти и вступить" : "Войти анонимно";
    if (stateLabel) stateLabel.textContent = invited ? "Вход по приглашению" : "Анонимный вход";
    fillNickInputs();
    if (state.authError) setFormError(els.signinError, state.authError);
    renderNotice();
    shell.setAttribute("aria-busy", "false");
    maybeScrollToInvite();
  }

  async function enterLobby({ restore = true } = {}) {
    els.loading.hidden = true;
    els.unavailable.hidden = true;
    els.guest.hidden = true;
    els.lobby.hidden = false;
    els.bar.hidden = false;
    renderIdentity();
    fillNickInputs();
    fillInviteInput();

    if (!restore) {
      clearActiveRoom({ render: false });
    }

    const ok = await refreshRooms();
    if (!ok && state.roomsError) {
      state.notice = { text: state.roomsError, tone: "error" };
    }

    if (restore) restoreStoredRoom();

    if (state.activeRoomId && !getRoom(state.activeRoomId)) {
      if (ok) {
        clearActiveRoom({ render: false });
      } else {
        state.activeRoomId = null;
        state.mode = "solo";
      }
    }
    if (state.activeRoomId && getRoom(state.activeRoomId)) {
      state.mode = "room";
    } else {
      state.mode = "solo";
    }

    renderLobby();
    if (state.activeRoomId) {
      state.board = { ...emptyBoard(state.activeRoomId), loading: true, status: "Обновляем…" };
      if (isOwner(getRoom(state.activeRoomId))) state.inviteLoading = true;
      renderLobby();
      void loadBoard(state.activeRoomId);
      void loadOwnerInvite(state.activeRoomId);
    }
    shell.setAttribute("aria-busy", "false");
    maybeScrollToInvite();
  }

  function renderLobby() {
    renderIdentity();
    renderMode();
    renderActive();
    renderRoomsList();
    renderBoard();
    renderNotice();
    fillNickInputs();
    fillInviteInput();
  }

  function renderIdentity() {
    if (!els) return;
    els.nickname.textContent = state.nickname || "игрок";
  }

  function renderMode() {
    const inRoom = Boolean(getActiveRoom());
    els.modeSolo.setAttribute("aria-pressed", String(!inRoom));
    els.modeRoom.setAttribute("aria-pressed", String(inRoom));
    if (stateLabel) stateLabel.textContent = inRoom ? "В комнате" : "Одиночный режим";
  }

  function renderActive() {
    const room = getActiveRoom();
    if (!room) {
      els.active.dataset.mode = "solo";
      els.activeKicker.textContent = "Режим";
      els.activeTitle.textContent = "Одиночный рейд";
      els.activeMeta.textContent = "Результаты остаются в этом браузере. Выберите комнату ниже, чтобы попасть в таблицу.";
      els.activeBadge.hidden = true;
      els.inviteOwner.hidden = true;
      els.guestInviteNote.hidden = true;
      els.inviteLink.value = "";
      els.copyStatus.textContent = "";
      els.copyStatus.removeAttribute("data-tone");
      els.copy.disabled = true;
      return;
    }

    const owner = isOwner(room);
    const created = formatDate(room.created_at);
    els.active.dataset.mode = "room";
    els.activeKicker.textContent = "Активная комната";
    els.activeTitle.textContent = room.title;
    els.activeBadge.hidden = !owner;
    els.activeBadge.textContent = owner ? "организатор" : "";
    els.activeMeta.textContent = `${owner ? "" : "Вы участник. "}${created ? `Комната создана ${created}. ` : ""}Результаты заездов идут в таблицу комнаты.`;

    if (!owner) {
      els.inviteOwner.hidden = true;
      els.guestInviteNote.hidden = false;
      els.inviteLink.value = "";
      els.copy.disabled = true;
      return;
    }

    els.guestInviteNote.hidden = true;
    els.inviteOwner.hidden = false;
    renderOwnerInvite();
  }

  function renderOwnerInvite() {
    const error = state.inviteError;
    const loading = state.inviteLoading;
    const link = state.inviteLink;
    els.inviteLink.value = link;
    els.inviteLink.placeholder = loading
      ? "Готовим ссылку…"
      : error
        ? "Ссылка недоступна"
        : "Ссылка появится здесь";
    els.copy.disabled = !link;
    els.inviteRetry.hidden = !error;
    const hint = error
      || (loading
        ? "Готовим ссылку…"
        : state.copyNotice || (link ? "Передайте ссылку друзьям – они вступят под своим ником." : ""));
    els.copyStatus.textContent = hint;
    if (error) els.copyStatus.dataset.tone = "error";
    else if (state.copyTone) els.copyStatus.dataset.tone = state.copyTone;
    else els.copyStatus.removeAttribute("data-tone");
  }

  function renderRoomsList() {
    if (!els) return;
    const list = els.list;
    list.replaceChildren();
    if (!state.rooms.length) {
      els.listEmpty.hidden = false;
      els.listEmpty.textContent = state.roomsError || "Пока пусто. Создайте комнату или вступите по ссылке – она появится здесь.";
      return;
    }
    els.listEmpty.hidden = true;
    const fragment = document.createDocumentFragment();
    for (const room of state.rooms) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "rooms-room";
      button.dataset.roomId = room.id;
      const active = state.mode === "room" && room.id === state.activeRoomId;
      if (active) button.setAttribute("aria-current", "true");

      const title = document.createElement("span");
      title.className = "rooms-room-title";
      title.textContent = room.title;

      const meta = document.createElement("span");
      meta.className = "rooms-room-meta";
      const created = formatDate(room.created_at);
      meta.textContent = [isOwner(room) ? "вы организатор" : "участник", created].filter(Boolean).join(" · ");

      const action = document.createElement("span");
      action.className = "rooms-room-action";
      action.textContent = active ? "Активна" : "Играть";

      button.append(title, meta, action);
      item.append(button);
      fragment.append(item);
    }
    list.append(fragment);
  }

  function renderBoard() {
    if (!els) return;
    const room = getActiveRoom();
    const board = state.board;
    const current = Boolean(room && board.roomId === room.id);
    const members = current ? board.members : [];
    const scores = current ? board.scores : new Map();
    const loading = current && board.loading;

    els.board.setAttribute("aria-busy", String(loading));
    els.boardRefresh.disabled = !room || loading;
    els.boardRoom.textContent = room
      ? `"${room.title}" · ${loading ? "загружаем участников…" : `участников: ${members.length}`}`
      : "Комната не выбрана";

    const fragment = document.createDocumentFragment();
    const me = String(state.session?.user?.id || "");
    if (current) {
      const rows = members.map((member) => {
        const score = scores.get(member.user_id);
        return {
          ...member,
          best_score: score?.best_score ?? null,
          updated_at: score?.updated_at ?? "",
        };
      });
      rows.sort(comparePlayers);
      rows.forEach((row, index) => {
        const tr = document.createElement("tr");
        if (row.user_id === me) tr.className = "is-you";

        const rank = document.createElement("th");
        rank.scope = "row";
        rank.textContent = String(index + 1);

        const player = document.createElement("td");
        const name = document.createElement("span");
        name.className = "rooms-player";
        name.textContent = row.nickname;
        player.append(name);
        if (row.user_id === me) {
          const you = document.createElement("span");
          you.className = "rooms-you";
          you.textContent = "вы";
          player.append(you);
        }

        const best = document.createElement("td");
        best.className = "rooms-best";
        best.textContent = row.best_score === null ? "–" : formatScore(row.best_score);
        if (row.updated_at) {
          const updated = new Date(row.updated_at);
          if (!Number.isNaN(updated.getTime())) best.title = `Обновлено ${timeFormatter.format(updated)}`;
        }

        tr.append(rank, player, best);
        fragment.append(tr);
      });
    }
    els.boardBody.replaceChildren(fragment);
    els.tableWrap.hidden = members.length === 0;
    els.boardEmpty.hidden = members.length > 0;
    if (!members.length) {
      if (!room) {
        els.boardEmpty.textContent = "Таблица появится, когда вы выберете комнату.";
      } else if (loading) {
        els.boardEmpty.textContent = "Загружаем участников…";
      } else if (board.error) {
        els.boardEmpty.textContent = "Таблица не загрузилась.";
      } else {
        els.boardEmpty.textContent = "В комнате пока нет участников.";
      }
    }

    els.boardStatus.textContent = current ? board.status : "";
    if (current && board.error) {
      els.boardStatus.dataset.tone = "error";
    } else {
      els.boardStatus.removeAttribute("data-tone");
    }
  }

  function comparePlayers(a, b) {
    const aScore = a.best_score ?? -1;
    const bScore = b.best_score ?? -1;
    if (bScore !== aScore) return bScore - aScore;
    const aJoined = Date.parse(a.joined_at) || 0;
    const bJoined = Date.parse(b.joined_at) || 0;
    if (aJoined !== bJoined) return aJoined - bJoined;
    return a.nickname.localeCompare(b.nickname, "ru");
  }

  function renderNotice() {
    if (!els) return;
    if (!state.notice) {
      els.notice.hidden = true;
      els.notice.textContent = "";
      els.notice.removeAttribute("data-tone");
      return;
    }
    els.notice.hidden = false;
    if (els.notice.textContent !== state.notice.text) {
      els.notice.textContent = state.notice.text;
    }
    els.notice.dataset.tone = state.notice.tone;
  }

  function setMode(mode) {
    if (mode === "solo") {
      clearActiveRoom({ render: false });
      renderLobby();
      showNotice("Одиночный режим: результаты заездов не отправляются в комнату.", "info");
      return;
    }
    if (!state.rooms.length) {
      showNotice("Сначала создайте комнату или вступите по ссылке.", "info");
      els.createTitle.focus();
      return;
    }
    if (getActiveRoom()) {
      renderLobby();
      return;
    }
    activateRoom(state.rooms[0].id, { focus: true });
  }

  function activateRoom(roomId, { focus = false, announce = true } = {}) {
    const room = getRoom(roomId);
    if (!room) {
      showNotice("Не удалось открыть комнату. Обновите список и попробуйте ещё раз.", "error");
      return false;
    }
    state.activeRoomId = roomId;
    state.mode = "room";
    writeStore(ROOM_KEY, roomId);
    state.boardToken += 1;
    state.board = { ...emptyBoard(roomId), loading: true, status: "Обновляем…" };
    resetOwnerInvite();
    if (isOwner(room)) state.inviteLoading = true;
    setScoreStatus("");
    renderLobby();
    void loadBoard(roomId);
    void loadOwnerInvite(roomId);
    if (announce) {
      showNotice(`Активная комната: "${room.title}". Следующий заезд пойдёт в её зачёт.`, "info");
    }
    if (focus) {
      els.activeTitle.focus({ preventScroll: true });
      els.activeTitle.scrollIntoView({ block: "nearest" });
    }
    return true;
  }

  function clearActiveRoom({ render = true } = {}) {
    state.activeRoomId = null;
    state.mode = "solo";
    writeStore(ROOM_KEY, "");
    state.boardToken += 1;
    state.board = emptyBoard();
    resetOwnerInvite();
    setScoreStatus("");
    if (render) renderLobby();
  }

  function resetOwnerInvite() {
    state.inviteToken += 1;
    state.inviteLink = "";
    state.inviteError = "";
    state.inviteLoading = false;
    state.copyNotice = "";
    state.copyTone = "";
  }

  function restoreStoredRoom() {
    if (state.activeRoomId) return;
    const stored = readStore(ROOM_KEY);
    if (!stored) return;
    if (getRoom(stored)) {
      state.activeRoomId = stored;
      state.mode = "room";
    } else if (!state.roomsError) {
      writeStore(ROOM_KEY, "");
    }
  }

  async function refreshRooms() {
    if (!state.client || !state.session) return false;
    try {
      const { data, error } = await state.client
        .from("rally_rooms")
        .select("id,title,owner_id,created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      state.rooms = (Array.isArray(data) ? data : []).map(normalizeRoom).filter(Boolean);
      state.roomsError = "";
      sortRooms();
      return true;
    } catch (error) {
      console.warn("[rooms] list", error);
      state.roomsError = friendly(error, "Не удалось загрузить список комнат.");
      return false;
    } finally {
      renderRoomsList();
      if (state.activeRoomId) renderActive();
    }
  }

  async function refreshFromButton() {
    const hadActive = Boolean(state.activeRoomId);
    const ok = await withButton(els.refreshRooms, "Обновляем…", () => refreshRooms());
    if (!ok) {
      showNotice(state.roomsError, "error");
      return;
    }
    restoreStoredRoom();
    if (state.activeRoomId && !getRoom(state.activeRoomId)) {
      clearActiveRoom({ render: false });
    }
    if (!state.activeRoomId) state.mode = "solo";
    renderLobby();
    if (state.activeRoomId) {
      void loadBoard(state.activeRoomId);
      void loadOwnerInvite(state.activeRoomId);
    }
    if (hadActive && !state.activeRoomId) {
      showNotice("Активная комната больше недоступна. Вы в одиночном режиме.", "error");
    } else {
      showNotice("Список комнат обновлён.", "success");
    }
  }

  async function loadBoard(roomId) {
    const room = getRoom(roomId);
    if (!room || !state.client || state.mode !== "room" || state.activeRoomId !== roomId) return false;
    const token = ++state.boardToken;
    const previous = state.board.roomId === roomId ? state.board : emptyBoard(roomId);
    state.board = { ...previous, roomId, loading: true, error: "", status: "Обновляем…" };
    renderBoard();

    try {
      const [membersResult, scoresResult] = await Promise.all([
        state.client
          .from("rally_room_members")
          .select("user_id,nickname,joined_at")
          .eq("room_id", roomId)
          .order("joined_at", { ascending: true }),
        state.client
          .from("rally_room_scores")
          .select("user_id,best_score,updated_at")
          .eq("room_id", roomId),
      ]);
      if (token !== state.boardToken || state.activeRoomId !== roomId) return false;
      if (membersResult.error) throw membersResult.error;
      if (scoresResult.error) throw scoresResult.error;

      const members = (Array.isArray(membersResult.data) ? membersResult.data : [])
        .map(normalizeMember)
        .filter(Boolean);
      const scores = new Map();
      for (const row of Array.isArray(scoresResult.data) ? scoresResult.data : []) {
        const score = normalizeScoreRow(row);
        if (score) scores.set(score.user_id, score);
      }
      state.board = {
        roomId,
        members,
        scores,
        loading: false,
        error: "",
        status: "Обновлено.",
      };
      adoptNickname(members);
      renderBoard();
      return true;
    } catch (error) {
      if (token !== state.boardToken || state.activeRoomId !== roomId) return false;
      console.warn("[rooms] board", error);
      const message = friendly(error, "Не удалось загрузить результаты.");
      state.board = { ...previous, roomId, loading: false, error: message, status: message };
      renderBoard();
      return false;
    }
  }

  async function loadOwnerInvite(roomId) {
    resetOwnerInvite();
    const room = getRoom(roomId);
    if (!room || !state.client || state.mode !== "room" || state.activeRoomId !== roomId || !isOwner(room)) {
      renderActive();
      return;
    }
    const token = state.inviteToken;
    state.inviteLoading = true;
    renderActive();

    try {
      const { data, error } = await state.client.rpc("rally_room_invite", { p_room_id: roomId });
      if (error) throw error;
      if (token !== state.inviteToken || state.activeRoomId !== roomId) return;
      const invite = readUuid(data);
      if (!invite) throw new Error("Invite response is empty.");
      state.inviteLink = buildInviteLink(invite);
      state.inviteLoading = false;
      renderActive();
    } catch (error) {
      if (token !== state.inviteToken || state.activeRoomId !== roomId) return;
      console.warn("[rooms] invite", error);
      state.inviteLoading = false;
      state.inviteError = friendly(error, "Не удалось получить ссылку приглашения. Попробуйте ещё раз.");
      renderActive();
    }
  }

  async function copyInvite() {
    const link = state.inviteLink;
    if (!link) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
        copied = true;
      }
    } catch (error) {
      console.warn("[rooms] clipboard", error);
    }
    if (!copied) {
      try {
        els.inviteLink.focus();
        els.inviteLink.select();
        els.inviteLink.setSelectionRange(0, link.length);
        copied = Boolean(document.execCommand?.("copy"));
      } catch (error) {
        console.warn("[rooms] copy fallback", error);
      }
    }
    if (copied) {
      state.copyNotice = "Ссылка скопирована.";
      state.copyTone = "success";
    } else {
      state.copyNotice = "Скопировать автоматически не вышло. Ссылка выделена – нажмите ⌘C или Ctrl+C.";
      state.copyTone = "error";
      try {
        els.inviteLink.focus();
        els.inviteLink.select();
        els.inviteLink.setSelectionRange(0, link.length);
      } catch {
        // The link stays visible in the read-only field.
      }
    }
    renderOwnerInvite();
  }

  function loadTurnstile() {
    if (globalThis.turnstile) return Promise.resolve(globalThis.turnstile);
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      const fail = () => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error("Проверка Cloudflare не загрузилась. Попробуйте ещё раз."));
      };
      const timeout = setTimeout(fail, 15000);
      script.onerror = fail;
      script.onload = () => {
        if (!globalThis.turnstile) return fail();
        globalThis.turnstile.ready(() => {
          clearTimeout(timeout);
          resolve(globalThis.turnstile);
        });
      };
      document.head.append(script);
    });
  }

  async function verifyGuest() {
    const turnstile = await loadTurnstile();
    let widgetId;
    let timeout;
    els.captcha.hidden = false;
    try {
      return await new Promise((resolve, reject) => {
        const fail = () => reject(new Error("Не удалось пройти проверку Cloudflare. Попробуйте ещё раз."));
        timeout = setTimeout(fail, 120000);
        widgetId = turnstile.render(els.captcha, {
          sitekey: turnstileSiteKey,
          appearance: "interaction-only",
          size: "flexible",
          retry: "never",
          callback: resolve,
          "error-callback": fail,
          "expired-callback": fail,
          "timeout-callback": fail,
          "unsupported-callback": fail,
        });
      });
    } finally {
      clearTimeout(timeout);
      if (widgetId) turnstile.remove(widgetId);
      els.captcha.hidden = true;
    }
  }

  async function handleSignIn(event) {
    event.preventDefault();
    if (state.busy.auth || !state.client) return;
    clearFormError(els.signinError);
    const nickname = els.signinNick.value.trim().slice(0, 32);
    if (!nickname) {
      setFormError(els.signinError, "Введите ник, под которым будете в рейде.");
      els.signinNick.focus();
      return;
    }

    state.authError = "";
    state.busy.auth = true;
    const label = els.signinSubmit.textContent;
    els.signinSubmit.disabled = true;
    els.signinSubmit.textContent = "Входим…";

    try {
      let credentials;
      if (turnstileSiteKey) {
        els.signinSubmit.textContent = "Проверяем…";
        const captchaToken = await verifyGuest();
        credentials = { options: { captchaToken } };
        els.signinSubmit.textContent = "Входим…";
      }
      const { data, error } = await state.client.auth.signInAnonymously(credentials);
      if (error) throw error;
      const session = data?.session;
      if (!session) throw new Error("Anonymous sign-in returned no session.");
      state.session = session;
      setNickname(nickname);

      const pendingInvite = state.invite;
      await enterLobby({ restore: !pendingInvite });

      if (pendingInvite) {
        state.busy.join = true;
        try {
          const roomId = await requestJoin(pendingInvite, nickname);
          await finishJoin(roomId, nickname, { clearInvite: true });
          showNotice("Вы в комнате. Можно играть.", "success");
        } catch (error) {
          console.warn("[rooms] join after sign-in", error);
          showNotice(friendly(error, "Вход выполнен, но вступить в комнату не удалось. Проверьте ссылку и попробуйте ещё раз."), "error");
        } finally {
          state.busy.join = false;
        }
      } else if (state.roomsError) {
        showNotice(state.roomsError, "error");
      } else {
        showNotice("Вы вошли анонимно. Комнаты готовы.", "success");
      }
    } catch (error) {
      console.warn("[rooms] sign-in", error);
      if (state.session) {
        renderLobby();
        showNotice(friendly(error, "Вход выполнен, но комнаты не загрузились."), "error");
      } else {
        setFormError(els.signinError, friendly(error, "Не удалось войти анонимно. Попробуйте ещё раз."));
      }
    } finally {
      state.busy.auth = false;
      els.signinSubmit.disabled = false;
      els.signinSubmit.textContent = state.invite ? "Войти и вступить" : label;
    }
  }

  async function handleCreate(event) {
    event.preventDefault();
    if (state.busy.create || !state.client || !state.session) return;
    clearFormError(els.createError);
    const title = els.createTitle.value.trim().slice(0, 60);
    const nickname = els.createNick.value.trim().slice(0, 32);
    if (!title) {
      setFormError(els.createError, "Дайте комнате название.");
      els.createTitle.focus();
      return;
    }
    if (!nickname) {
      setFormError(els.createError, "Введите ник, под которым будете в рейде.");
      els.createNick.focus();
      return;
    }

    state.busy.create = true;
    const label = els.createSubmit.textContent;
    els.createSubmit.disabled = true;
    els.createSubmit.textContent = "Создаём…";

    try {
      const { data, error } = await state.client.rpc("rally_create_room", {
        p_title: title,
        p_nickname: nickname,
      });
      if (error) throw error;
      const roomId = readUuid(data);
      if (!roomId) throw new Error("Create room returned no id.");
      setNickname(nickname);
      els.createTitle.value = "";
      await refreshRooms();
      if (!getRoom(roomId)) {
        const fetched = await fetchRoomSummary(roomId);
        upsertRoom(fetched || {
          id: roomId,
          title,
          owner_id: String(state.session.user.id),
          created_at: new Date().toISOString(),
        });
      }
      activateRoom(roomId, { focus: true, announce: false });
      showNotice("Комната создана. Ссылка-приглашение ниже – только для организатора.", "success");
    } catch (error) {
      console.warn("[rooms] create", error);
      setFormError(els.createError, friendly(error, "Не получилось создать комнату. Попробуйте ещё раз."));
    } finally {
      state.busy.create = false;
      els.createSubmit.disabled = false;
      els.createSubmit.textContent = label;
    }
  }

  async function handleJoin(event) {
    event.preventDefault();
    if (state.busy.join || !state.client || !state.session) return;
    clearFormError(els.joinError);
    const nickname = els.joinNick.value.trim().slice(0, 32);
    const invite = extractInvite(els.joinInvite.value);
    if (!invite) {
      setFormError(els.joinError, "Вставьте ссылку приглашения целиком или UUID комнаты.");
      els.joinInvite.focus();
      return;
    }
    if (!nickname) {
      setFormError(els.joinError, "Введите ник, под которым будете в рейде.");
      els.joinNick.focus();
      return;
    }

    state.busy.join = true;
    const label = els.joinSubmit.textContent;
    els.joinSubmit.disabled = true;
    els.joinSubmit.textContent = "Вступаем…";

    try {
      const roomId = await requestJoin(invite, nickname);
      await finishJoin(roomId, nickname, { clearInvite: true });
      const room = getRoom(roomId);
      showNotice(room ? `Вы в комнате "${room.title}".` : "Вы вступили в комнату.", "success");
    } catch (error) {
      console.warn("[rooms] join", error);
      setFormError(els.joinError, friendly(error, "Не удалось вступить в комнату. Проверьте ссылку и попробуйте ещё раз."));
    } finally {
      state.busy.join = false;
      els.joinSubmit.disabled = false;
      els.joinSubmit.textContent = label;
    }
  }

  async function requestJoin(invite, nickname) {
    const { data, error } = await state.client.rpc("rally_join_room", {
      p_invite: invite,
      p_nickname: nickname,
    });
    if (error) throw error;
    const roomId = readUuid(data);
    if (!roomId) throw new Error("Join room returned no id.");
    return roomId;
  }

  async function finishJoin(roomId, nickname, { clearInvite = false } = {}) {
    setNickname(nickname);
    if (clearInvite) {
      state.invite = "";
      state.hasInviteParam = false;
      forgetInviteInUrl();
      els.joinInvite.value = "";
    }
    await refreshRooms();
    if (!getRoom(roomId)) {
      const fetched = await fetchRoomSummary(roomId);
      upsertRoom(fetched || {
        id: roomId,
        title: "Ваша комната",
        owner_id: "",
        created_at: "",
      });
    }
    activateRoom(roomId, { focus: true, announce: false });
  }

  async function fetchRoomSummary(roomId) {
    try {
      const { data, error } = await state.client
        .from("rally_rooms")
        .select("id,title,owner_id,created_at")
        .eq("id", roomId)
        .maybeSingle();
      if (error) throw error;
      return data ? normalizeRoom(data) : null;
    } catch (error) {
      console.warn("[rooms] room summary", error);
      return null;
    }
  }

  function onRallyFinished(event) {
    const roomId = runRoomId;
    runRoomId = null;
    if (!roomId || !state.client || !state.session) return;
    const raw = event?.detail?.score;
    if (raw === null || raw === undefined || raw === "") return;
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return;
    const score = Math.max(0, Math.min(MAX_SCORE, Math.round(numeric)));
    state.scoreQueue = state.scoreQueue
      .then(() => submitScore(roomId, score))
      .catch(() => {});
  }

  async function submitScore(roomId, score) {
    if (!state.client || !state.session) return;
    if (state.activeRoomId === roomId) {
      setScoreStatus(`Отправляем результат: ${formatScore(score)}…`);
    }
    try {
      const { data, error } = await state.client.rpc("rally_submit_score", {
        p_room_id: roomId,
        p_score: score,
      });
      if (error) throw error;
      const best = readScore(data);
      if (state.activeRoomId === roomId) {
        if (best === null) {
          setScoreStatus(`Результат ${formatScore(score)} принят.`, "success");
        } else {
          setScoreStatus(`Принято. Ваш лучший заезд: ${formatScore(best)}.`, "success");
          updateLocalScore(roomId, best);
        }
      }
      if (state.activeRoomId === roomId) void loadBoard(roomId);
    } catch (error) {
      console.warn("[rooms] score", error);
      if (state.activeRoomId === roomId) {
        setScoreStatus(friendly(error, "Не удалось отправить результат. Сыграйте ещё раз или обновите таблицу."), "error");
      }
    }
  }

  function updateLocalScore(roomId, best) {
    if (state.board.roomId !== roomId) return;
    const userId = String(state.session?.user?.id || "");
    if (!userId) return;
    const previous = state.board.scores.get(userId)?.best_score ?? 0;
    state.board.scores.set(userId, {
      user_id: userId,
      best_score: Math.max(previous, best),
      updated_at: new Date().toISOString(),
    });
    renderBoard();
  }

  function setScoreStatus(message, tone = "") {
    if (!els?.scoreStatus) return;
    els.scoreStatus.textContent = message;
    if (tone) {
      els.scoreStatus.dataset.tone = tone;
    } else {
      els.scoreStatus.removeAttribute("data-tone");
    }
  }

  function adoptNickname(members) {
    const me = String(state.session?.user?.id || "");
    if (!me) return;
    const mine = members.find((member) => member.user_id === me);
    if (!mine || mine.nickname === state.nickname) return;
    state.nickname = mine.nickname;
    writeStore(NICK_KEY, mine.nickname);
    fillNickInputs();
    renderIdentity();
  }

  function fillNickInputs() {
    if (!els || !state.nickname) return;
    for (const input of [els.signinNick, els.createNick, els.joinNick]) {
      if (input && !input.value) input.value = state.nickname;
    }
  }

  function fillInviteInput() {
    if (!els) return;
    if (state.invite && !els.joinInvite.value) els.joinInvite.value = state.invite;
  }

  function setNickname(value) {
    const nickname = String(value || "").trim().slice(0, 32);
    state.nickname = nickname;
    if (nickname) writeStore(NICK_KEY, nickname);
    fillNickInputs();
    if (els) renderIdentity();
  }

  function setFormError(element, message) {
    if (!element) return;
    element.textContent = String(message || "");
    element.hidden = !message;
  }

  function clearFormError(element) {
    if (!element) return;
    element.textContent = "";
    element.hidden = true;
  }

  function showNotice(text, tone = "info") {
    const message = String(text || "").trim();
    state.notice = message ? { text: message, tone } : null;
    renderNotice();
  }

  function extractInvite(raw) {
    const value = String(raw || "").trim();
    if (!value) return "";
    if (UUID_RE.test(value)) return value.toLowerCase();
    try {
      const parsed = new URL(value, location.href);
      const candidate = parsed.searchParams.get("invite");
      if (candidate && UUID_RE.test(candidate.trim())) return candidate.trim().toLowerCase();
    } catch {
      // The raw value is checked below by the caller.
    }
    return "";
  }

  function forgetInviteInUrl() {
    try {
      const parsed = new URL(location.href);
      if (!parsed.searchParams.has("invite")) return;
      parsed.searchParams.delete("invite");
      const search = parsed.searchParams.toString();
      history.replaceState(null, "", parsed.pathname + (search ? `?${search}` : "") + parsed.hash);
    } catch {
      // The URL is already gone from view, and the invite is not stored.
    }
  }

  function maybeScrollToInvite() {
    if (!state.hasInviteParam || inviteScrolled || !roomsSection) return;
    inviteScrolled = true;
    requestAnimationFrame(() => roomsSection.scrollIntoView({ block: "start" }));
  }

  function readStore(key) {
    try {
      return localStorage.getItem(key) || "";
    } catch {
      return "";
    }
  }

  function writeStore(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {
      // The current tab still works without persistent state.
    }
  }

  function friendly(error, fallback) {
    const message = String(error?.message || error || "").toLowerCase();
    const code = String(error?.code || "");
    if (message.includes("captcha") || message.includes("cloudflare")) {
      return "Не удалось пройти проверку Cloudflare. Попробуйте ещё раз.";
    }
    if (message.includes("anonymous") && (message.includes("disabled") || message.includes("not enabled") || message.includes("provider"))) {
      return "Анонимный вход в комнаты сейчас выключен. Одиночный рейд работает как обычно.";
    }
    if (message.includes("failed to fetch") || message.includes("networkerror") || message.includes("load failed") || message.includes("network request failed") || message.includes("timeout")) {
      return "Нет связи с сервером комнат. Проверьте интернет и попробуйте ещё раз.";
    }
    if (message.includes("jwt") || message.includes("session missing") || message.includes("not authenticated") || message.includes("auth session") || message.includes("sign in required")) {
      return "Сессия комнат закончилась. Обновите страницу и войдите заново.";
    }
    if (message.includes("membership") || message.includes("room membership")) {
      return "Вы больше не участник этой комнаты.";
    }
    if (code === "42501" || message.includes("permission denied") || message.includes("row-level security") || message.includes("not authorized")) {
      return "Нет доступа к этой комнате.";
    }
    if (code === "42P01" || code === "PGRST202" || message.includes("could not find the function") || message.includes("does not exist") || message.includes("schema cache")) {
      return "Комнаты ещё не настроены на сервере.";
    }
    if (code === "22P02" || message.includes("invalid input syntax for type uuid")) {
      return "Ссылка приглашения повреждена. Проверьте её целиком.";
    }
    if (code === "22001") {
      return "Слишком длинное название или ник. Сократите и попробуйте ещё раз.";
    }
    if (code === "22023") {
      if (message.includes("invitation")) return "Приглашение не найдено или устарело. Попросите новую ссылку.";
      if (message.includes("score")) return "Результат должен быть целым числом от 0 до 10 000.";
      if (message.includes("nickname")) return "Ник должен быть от 1 до 32 символов.";
      if (message.includes("title")) return "Название комнаты должно быть от 1 до 60 символов.";
      return "Проверьте данные: ник до 32 символов, название до 60.";
    }
    if (code === "23503") {
      return "Комната или игрок не найдены. Обновите список и попробуйте ещё раз.";
    }
    return fallback;
  }

  function readUuid(value) {
    let candidate = value;
    if (Array.isArray(candidate)) candidate = candidate[0];
    if (candidate && typeof candidate === "object") {
      for (const key of ["rally_create_room", "rally_join_room", "rally_room_invite", "uuid", "id"]) {
        if (typeof candidate[key] === "string" && UUID_RE.test(candidate[key].trim())) {
          return candidate[key].trim().toLowerCase();
        }
      }
      for (const item of Object.values(candidate)) {
        if (typeof item === "string" && UUID_RE.test(item.trim())) return item.trim().toLowerCase();
      }
      return "";
    }
    if (typeof candidate === "string" && UUID_RE.test(candidate.trim())) {
      return candidate.trim().toLowerCase();
    }
    return "";
  }

  function readScore(value) {
    let candidate = value;
    if (Array.isArray(candidate)) candidate = candidate[0];
    if (candidate && typeof candidate === "object") {
      for (const key of ["rally_submit_score", "best_score", "score"]) {
        if (Object.prototype.hasOwnProperty.call(candidate, key)) {
          candidate = candidate[key];
          break;
        }
      }
    }
    if (candidate === null || candidate === undefined || candidate === "") return null;
    const numeric = Number(candidate);
    if (!Number.isFinite(numeric)) return null;
    return Math.max(0, Math.min(MAX_SCORE, Math.round(numeric)));
  }

  function normalizeRoom(row) {
    if (!row || row.id === null || row.id === undefined) return null;
    return {
      id: String(row.id),
      title: typeof row.title === "string" && row.title.trim() ? row.title : "Без названия",
      owner_id: row.owner_id === null || row.owner_id === undefined ? "" : String(row.owner_id),
      created_at: typeof row.created_at === "string" ? row.created_at : "",
    };
  }

  function normalizeMember(row) {
    const userId = String(row?.user_id ?? "");
    if (!userId) return null;
    return {
      user_id: userId,
      nickname: typeof row.nickname === "string" && row.nickname.trim() ? row.nickname : "Игрок",
      joined_at: typeof row.joined_at === "string" ? row.joined_at : "",
    };
  }

  function normalizeScoreRow(row) {
    const userId = String(row?.user_id ?? "");
    if (row?.best_score === null || row?.best_score === undefined) return null;
    const numeric = Number(row.best_score);
    if (!userId || !Number.isFinite(numeric)) return null;
    return {
      user_id: userId,
      best_score: Math.max(0, Math.min(MAX_SCORE, Math.round(numeric))),
      updated_at: typeof row.updated_at === "string" ? row.updated_at : "",
    };
  }

  function sortRooms() {
    state.rooms.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  }

  function upsertRoom(room) {
    if (!room?.id) return;
    const index = state.rooms.findIndex((item) => item.id === room.id);
    if (index >= 0) state.rooms[index] = { ...state.rooms[index], ...room };
    else state.rooms.push(room);
    sortRooms();
  }

  function getRoom(roomId) {
    return state.rooms.find((room) => room.id === roomId) || null;
  }

  function getActiveRoom() {
    if (state.mode !== "room" || !state.activeRoomId) return null;
    return getRoom(state.activeRoomId);
  }

  function isOwner(room) {
    const owner = String(room?.owner_id || "").toLowerCase();
    const userId = String(state.session?.user?.id || "").toLowerCase();
    return Boolean(owner && userId && owner === userId);
  }

  function formatScore(value) {
    return scoreFormatter.format(value);
  }

  function formatDate(value) {
    if (!value) return "";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? "" : dateFormatter.format(parsed);
  }

  function buildInviteLink(invite) {
    try {
      const link = new URL(location.href);
      link.search = "";
      link.hash = "";
      link.searchParams.set("invite", invite);
      return link.toString();
    } catch {
      return `?invite=${encodeURIComponent(invite)}`;
    }
  }

  function onRoomListClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest("button[data-room-id]");
    if (!button || !els.list.contains(button)) return;
    const roomId = button.dataset.roomId;
    if (roomId) activateRoom(roomId, { focus: true });
  }

  async function withButton(button, label, task) {
    if (!button) return task();
    const original = button.textContent;
    button.disabled = true;
    button.textContent = label;
    try {
      return await task();
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }
})();
