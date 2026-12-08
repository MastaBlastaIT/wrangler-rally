"use strict";

{
  const runner = document.getElementById("runner");
  const standalone = runner.hasAttribute("data-standalone");
  const heading = standalone ? "h1" : "h2";
  const icons = {
    play: '<path d="m8 5 12 7-12 7z"/>',
    jump: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
    pause: '<path d="M9 5v14m6-14v14"/>',
    replay: '<path d="M5 11a7 7 0 1 1 2 6m-2-6V6m0 5h5"/>',
    sound: '<path d="M4 10v4h4l4 4V6l-4 4zm12-1.5a5 5 0 0 1 0 7m2.5-9a8 8 0 0 1 0 11"/>',
    mute: '<path d="M4 10v4h4l4 4V6l-4 4zm12 0 4 4m0-4-4 4"/>',
    thermos: '<path d="M9 8V5h6v3m-7 0h8v12H8zM8 11h8m-8 6h8"/>',
    horn: '<path d="M4 13v-2l10-4v10zm3 1 1 4h3m6-9 3-2m-3 5h4m-4 3 3 2"/>',
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
  runner.innerHTML = `
      <div class="section-heading">
        <${heading} id="runner-title">Рейд за штруделями</${heading}>
        <p id="runner-score" class="progress">Штруделей: 0</p>
      </div>
      <p id="runner-help">Перепрыгивай лужи и забирай штрудели. <kbd>Пробел</kbd>, <kbd>↑</kbd> или нажатие в любом месте трассы.</p>
      <div class="runner-stage runner-stage--intro">
        <canvas id="runner-track" width="720" height="245" tabindex="0" aria-label="Трасса джипа" aria-describedby="runner-help"></canvas>
        <img id="runner-intro" src="./assets/runner-intro.webp" width="1100" height="871" loading="${standalone ? "eager" : "lazy"}" alt="">
        <p id="runner-reaction" class="runner-reaction" aria-hidden="true">Когда обэд?</p>
        <p id="runner-pickup-hint" class="runner-pickup-hint" hidden></p>
        <a id="runner-geo" class="runner-geo" hidden target="_blank" rel="noopener"></a>
        <div id="runner-photo" class="runner-photo" hidden aria-hidden="true"></div>
        <span id="runner-render-state" class="runner-render-state" role="status" hidden></span>
      </div>
      <div class="runner-controls">
        <button id="runner-action" class="runner-control primary" type="button">${icon("play")}<span>Поехали!</span></button>
        <button id="runner-pause" class="runner-control tool" type="button" hidden>${icon("pause")}<span>Пауза</span></button>
        <button id="runner-sound" class="runner-control tool" type="button" aria-pressed="false" hidden>${icon("mute")}<span>Звук</span></button>
        <button id="runner-horn" class="runner-control tool" type="button" hidden>${icon("horn")}<span>Посигналить</span></button>
        <button id="runner-thermos" class="runner-control tool" type="button" aria-keyshortcuts="T" hidden>${icon("thermos")}<span>Термос · T</span></button>
        <span id="runner-gear" class="runner-gear" hidden></span>
        <span id="runner-lives" class="runner-trunk" hidden></span>
        <span id="runner-trunk" class="runner-trunk" hidden></span>
        ${standalone ? "" : '<a class="runner-permalink" href="./game.html">Открыть игру отдельно ↗</a>'}
        <p id="runner-status" role="status"></p>
      </div>
  `;
  let canvas = document.getElementById("runner-track");
  const ctx = canvas.getContext("2d");
  const action = document.getElementById("runner-action");
  const stage = runner.querySelector(".runner-stage");
  const intro = document.getElementById("runner-intro");
  const pause = document.getElementById("runner-pause");
  const status = document.getElementById("runner-status");
  const score = document.getElementById("runner-score");
  const reaction = document.getElementById("runner-reaction");
  const renderState = document.getElementById("runner-render-state");
  const sound = document.getElementById("runner-sound");
  const horn = document.getElementById("runner-horn");
  const thermosButton = document.getElementById("runner-thermos");
  const gear = document.getElementById("runner-gear");
  const trunk = document.getElementById("runner-trunk");
  const livesChip = document.getElementById("runner-lives");
  const pickupHint = document.getElementById("runner-pickup-hint");
  const geo = document.getElementById("runner-geo");
  const photoFlash = document.getElementById("runner-photo");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const jeep = new Image();
  const ground = 190;
  const jeepX = 94;
  const width = canvas.width;
  const height = canvas.height;
  const bestKey = "strudel-atlas:runner-best";
  const departures = phraseBank([
    "Обед в двенадцать. Кто не успевает, может поехать поездом.",
    "Можно в Кондуки. Давно про них говорю.",
    "В Казань надо дней пять. Два из них дорога.",
    "Я повезу хоть в Крым. За руль никого не пущу.",
    "Если застрянем, достану лебёдку.",
    "В Серебряный бор можно. Только на пару часов.",
    "В Ростове можно переночевать. Хостел нашёл, 450 рублей.",
    "Задолбали со своими КиШ, ДДТ и Sabaton.",
    "В шесть выезд. Позавтракать можно в пять сорок.",
    "В Архангельское можно. Музей машин небольшой, успеем к обеду.",
    "В Никола-Ленивец можно. Сколько там ходить?",
    "Я вас подвезу. По дороге поедим. В смысле, остановимся и поедим.",
    "Брать другую машину? У нас уже есть машина.",
    "Кто сказал, что на месте решим? Давайте решим сейчас.",
  ]);
  const jumps = phraseBank([
    "Без резких движений.",
    "За ручку держитесь. За руль не надо.",
    "Термос придержи.",
    "Вот тут я бы пешком не пошёл.",
    "Объезд был бы дольше.",
    "Стакан держите вертикально.",
  ]);
  const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
  const pickups = (filling) => pickOne(filling.fiftyFifty ? [
    `${filling.name}. Кому-то шедевр, кому-то просто комки. Это рулетка.`,
    `${filling.name}. Делим 50/50: пополам радость и разочарование.`,
    `${filling.name}. Начинка это загадка. До первого кусочка.`,
    `${filling.name}. Согласен с оценкой 50/50. Ставлю на свои.`,
  ] : filling.gross ? [
    `${filling.name}. Ну и аппетит у вас.`,
    `${filling.name}. Я такое не ем, а вы решайте сами.`,
    `${filling.name}. Серьёзно? Ладно, я не прокурор.`,
    `${filling.name}. Давайте так: вы его, но в багажнике.`,
  ] : [
    "В машине есть нельзя.",
    "Вы ещё потолок умудрились испачкать.",
    "Я взял на двоих. Оба мне.",
    "Один на обэд, второй на всякий случай.",
    "Кто сказал, что ему кусочек? Надо было брать целый.",
    "Салфетку подложи. И ещё одну сверху.",
    "В багажник ставь ровно. Там уклон.",
    "Сфоткал? Теперь отдавай.",
    "Если горячий, можно и вне графика.",
    "Ещё один. Чтобы после обеда за ним не ехать.",
    "Упакуйте отдельно. Я потом всё равно съем.",
    "Крошки на коврике. Как они туда вообще попали?",
    "Воппер это не еда. Это позиция жизни.",
    "Если вам плохо, попробуйте воппер. Не помогло? Попробуйте два.",
    "Кто скажет, что воппер это просто бургер, тот поедет на крыше.",
  ]);
  const foulQuitLines = [
    "Хватит мерзкого. Машина забастовала.",
    "Всё. Я не повезу вас дальше. Выходите.",
    "Я честно терпел. Но всему есть предел.",
  ];
  const slipLines = [
    "Лужа поймала. Опять.",
    "Машина снова купается. Я протестую молча.",
    "Это не промах. Это разведка грунта.",
    "Мокро, грязно, но жить можно. Пока.",
  ];
  const spitLines = (filling) => pickOne([
    "Фу! Оно кусается!",
    `${filling.name}? Ну и химия.`,
    "Я такое не ем. Машина тоже.",
    "Машина плюнулась. И я с ней.",
    "Жизнь одна, а тут такое ловишь.",
  ]);
  const lifeLines = [
    "Попытка восполнена. Ешьте нормальную еду.",
    "Ещё одна жизнь. Потратьте её с умом.",
    "Серия чистых штруделей! Жизнь добавлена.",
  ];
  const renegadeShoutLines = [
    "Как вы посмели дать мне такое дерьмо?!",
    "Какой ужас! Увозите это немедленно!",
    "Я такое не перевожу! На обочину!",
  ];
  const photoLines = {
    start: [
      "Киношник: Ой, а давайте сфоткаем закат!",
      "Киношник: Ой, тут поле! Тут точно будет красиво!",
    ],
    end: [
      "Фотки есть. Кофе бахнули. Поехали.",
      "Едем, пока закат не взял билет.",
    ],
  };
  const stuckLines = phraseBank([
    "Вы должны мне за химчистку.",
    "Так. Достаю лебёдку.",
    "Я просил без резких движений.",
    "Трос в багажнике. Под штруделями, аккуратно.",
    "До обеда ещё восемь минут. Если не стоять и не смотреть.",
    "Штрудели сухие? Вот это я и спрашивал.",
    "Опять потолок. Вы как до него достаёте?",
    "Всё, толкать идём. Кто без сменной обуви?",
  ]);
  const fillings = [
    { name: "Яблочный штрудель", fillingColor: "#dfad62", textureTint: "#ffffff" },
    { name: "Вишнёвый штрудель", fillingColor: "#b3314d", textureTint: "#e8588a" },
    { name: "Штрудель с маком", fillingColor: "#514664", textureTint: "#9380bf" },
    { name: "Сдобная особа с маком", fillingColor: "#6a5b7d", textureTint: "#b2a1c9", fiftyFifty: true },
    { name: "Сдобная особа с лимоном", fillingColor: "#e0c24f", textureTint: "#f4e69b", gross: true },
    { name: "Штрудель с селёдкой", fillingColor: "#7d8b94", textureTint: "#bcc9d1", gross: true },
    { name: "Штрудель с чесноком", fillingColor: "#e6dfc3", textureTint: "#f2ecd6", gross: true },
    { name: "Штрудель с тушёнкой", fillingColor: "#8a5a3b", textureTint: "#b08258", gross: true },
    { name: "Штрудель с говном", fillingColor: "#64472c", textureTint: "#8a6238", gross: true },
  ];
  // Debug seam for deterministic QA: globalThis.RALLY_DEBUG = { filling: index, renegade: boolean }.
  const debugOverrides = () => globalThis.RALLY_DEBUG || {};
  let lastFilling = -1;
  function pickFilling() {
    const forced = debugOverrides().filling;
    if (Number.isInteger(forced) && fillings[forced]) return fillings[forced];
    let index;
    do {
      index = Math.floor(Math.random() * fillings.length);
    } while (index === lastFilling);
    lastFilling = index;
    return fillings[index];
  }
  const quicheLines = phraseBank([
    "Киш? Я думал, вы опять про музыку.",
    "КиШ, ДДТ, Sabaton. Можно хоть до обеда без плейлиста?",
    "Би-2, «Компромисс»! Возраст Христа! На 33-летие такое заказывать, красиво.",
    "Киш возьмём. Но в таблицу запишите, что это пирог.",
  ]);
  const winchRecoveryLines = phraseBank([
    "Ну вот. А говорили, зачем мне лебёдка.",
    "Помните Селигер? Тоже из болота тянули. Лебёдка справится.",
    "Селигер не Селигер, а вытаскиваемся по-прежнему красиво.",
    "На Селигере вы вместе тянули. Тут я с лебёдкой один справлюсь.",
  ]);
  const route = [
    { loot: "strudel" },
    { loot: "thermos", roadside: "Кондуки. Видите бирюзовое озеро? Сюда я вас и звал." },
    { loot: "choice" },
    { loot: "strudel", roadside: "О, чёрный Jeep Renegade. Свой продал давно. Эх, скучаю по Ренегату." },
    { loot: "strudel" },
    { loot: "quiche", roadside: "Поле увидели. Всё, тормози, срочно надо пофоткаться!" },
    { loot: "choice" },
    { loot: "strudel", roadside: "Чайхана у Бауманки. Там серьёзные люди из ректората обедают." },
    { loot: "thermos" },
    { loot: "strudel" },
  ];
  const pickupHints = {
    thermos: "Термос · запас замедления",
    choice: "Низкий прыжок: штрудель · высокий: лебёдка",
    quiche: "Редкая находка – киш – это пирог, а не то говно из ваших плейлистов",
  };
  const hornLines = [
    "Сигнал работает. Проверили.",
    "Одного раза было достаточно.",
    "Ты офигел? Выруби своё говно.",
  ];
  const trunkMilestoneLines = {
    10: [
      "Десять. Влезло десять. Я же говорил, влезет вообще что угодно.",
      "Десять штук. Багажник не пикнул. Я был прав.",
    ],
    25: [
      "Двадцать пять. Влезло уже двадцать пять. Я был прав.",
      "Двадцать пять. Я же говорил, что влезет. Влезло.",
    ],
    50: [
      "Пятьдесят. Полсотни в багажнике, а подвеска даже не спросила.",
      "Пятьдесят. Багажник больше машины. Так и задумано.",
    ],
    100: [
      "Сто. Багажник официально больше машины. Я не удивлён.",
      "Сто штук. Влезет и следующая партия. Я проверял.",
    ],
  };
  const trunkMilestone = (count) => {
    if (!(count === 10 || count === 25 || count === 50 || (count >= 100 && count % 50 === 0))) return "";
    const lines = trunkMilestoneLines[count] || [
      `${count}. Влезло. Я же говорил, влезет вообще что угодно.`,
      `${count}. Багажник жив, подвеска молчит. Я был прав.`,
    ];
    return pickOne(lines);
  };
  const weatherTypes = ["clear", "rain", "fog", "snow"];
  const dayTimes = ["morning", "day", "evening", "night"];
  const skyTones = {
    morning: { sky: "#e9dcc2", orb: "#e3bc72", hill: "#99a083", ground: "#6b5b48", groundLine: "#b19767", label: "#3c2c1e", labelEdge: "#7a5b30" },
    day: { sky: "#ece2c7", orb: "#d1a35c", hill: "#a0a388", ground: "#6c5a48", groundLine: "#b39968", label: "#3c2c1e", labelEdge: "#7a5b30" },
    evening: { sky: "#d8a377", orb: "#d97f43", hill: "#8b8570", ground: "#5e4e40", groundLine: "#9f8055", label: "#33231a", labelEdge: "#8a4b2b" },
    night: { sky: "#232838", orb: "#d9d6c6", hill: "#49503f", ground: "#39352e", groundLine: "#565147", label: "#e9e4d1", labelEdge: "#9a916d" },
  };
  const weatherLines = {
    clear: [
      "Ясно. Небо вырядилось, а мне всё равно ехать.",
      "Погода отличная. Я её не вижу за рулём, но похвалы приму.",
      "Ясно! Стекло ещё чистое, успейте на него посмотреть.",
    ],
    rain: [
      "Дождь. Дворники выходят в смену, без них никак.",
      "Льёт. Штрудели намокнут, шутки останутся сухими.",
      "Дождь опять. Я его не боюсь, я его терплю.",
    ],
    fog: [
      "Туман. Едем на ощупь, на фарах и на вашем честном слове.",
      "Туман. Если видите меня, я уже в трёх метрах.",
      "Туман, нормально. Никто не видит, как вы жуёте.",
    ],
    snow: [
      "Снег. Джип превратился в санки, а я в оленя.",
      "Снег. Дорога белая, дворники безработные.",
      "Снег. Скрип шин, моя подпись.",
    ],
  };

  let state = "ready";
  let loadingScene = Boolean(ctx);
  let startQueued = false;
  let departure = 0;
  let best = 0;
  let collected = 0;
  let trunkCount = 0;
  let jumpHeight = 0;
  let velocity = 0;
  let puddleX = width - 95;
  let lootTaken = false;
  let segmentIndex = 0;
  let hasWinch = false;
  let hasThermos = false;
  let slowRemaining = 0;
  let recoveryRemaining = 0;
  let filling = pickFilling();
  let lives = 3;
  let streak = 0;
  let grossSeen = 0;
  let strudelKicked = false;
  let photoT = 0;
  let splashed = 0;
  let photoDone = false;
  let boostRemaining = 0;
  let travel = 0;
  let scene;
  let weather = { type: "clear", time: "day" };
  let weatherLineTimer;
  let runnerVisible = false;
  let idleBlink = false;
  let blinkTimer;
  let audio;
  let soundOn = false;
  let hornCount = 0;
  let nextManualHonk = 0;
  let pickupTravel = -Infinity;
  let reactionAnimation;
  let frameId;
  let lastTime;

  try {
    best = Number(localStorage.getItem(bestKey)) || 0;
  } catch {
    // The current run does not depend on storage.
  }

  function phraseBank(lines) {
    let remaining = [];
    let previous;
    return () => {
      if (!remaining.length) remaining = [...lines];
      const available = remaining.length === lines.length && previous ? remaining.length - 1 : remaining.length;
      if (available < remaining.length) {
        const lastIndex = remaining.indexOf(previous);
        [remaining[lastIndex], remaining[available]] = [remaining[available], remaining[lastIndex]];
      }
      [previous] = remaining.splice(Math.floor(Math.random() * available), 1);
      return previous;
    };
  }

  function box(color, x, y, w, h) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }

  function buildWeather() {
    return {
      type: pickOne(weatherTypes),
      time: pickOne(dayTimes),
    };
  }

  function scheduleWeatherLine() {
    clearTimeout(weatherLineTimer);
    const line = pickOne(weatherLines[weather.type]);
    weatherLineTimer = setTimeout(() => {
      weatherLineTimer = undefined;
      if (state === "playing") speak(line, [262, 330]);
    }, 3200);
  }

  function drawHeadlights2D() {
    const nose = jeepX + 48;
    const farX = nose + 180;
    const gradient = ctx.createLinearGradient(nose, 0, farX, 0);
    gradient.addColorStop(0, "rgba(255, 216, 110, 0.5)");
    gradient.addColorStop(1, "rgba(255, 216, 110, 0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(nose, ground - 26 - jumpHeight);
    ctx.lineTo(farX, ground - 58 - jumpHeight);
    ctx.lineTo(farX, ground + 14);
    ctx.closePath();
    ctx.fill();
  }

  function drawWeather2D() {
    if (weather.type === "rain") {
      ctx.strokeStyle = "rgba(125, 145, 165, 0.55)";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const fall = travel * 1.9;
      for (let i = 0; i < 44; i++) {
        const x = (i * 167 + 11) % width;
        const y = ((i * 211 + fall * (0.85 + (i % 3) * 0.2)) % (height + 40)) - 20;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 2.5, y + 10);
      }
      ctx.stroke();
    } else if (weather.type === "snow") {
      ctx.fillStyle = weather.time === "night" ? "rgba(240, 244, 250, 0.9)" : "rgba(255, 255, 255, 0.92)";
      for (let i = 0; i < 36; i++) {
        const speed = 0.45 + (i % 4) * 0.16;
        const drift = Math.sin(travel * 0.012 + i * 1.7) * 9;
        const x = (((i * 227 + 17 + drift) % width) + width) % width;
        const y = ((i * 151 + travel * speed) % (height + 30)) - 15;
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + (i % 3) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (weather.type === "fog") {
      ctx.fillStyle = weather.time === "night" ? "rgba(154, 164, 184, 0.12)" : "rgba(233, 235, 228, 0.16)";
      ctx.fillRect(0, 78, width, 26);
      ctx.fillRect(0, 124, width, 34);
      ctx.fillRect(0, 168, width, 22);
    }
  }

  function currentLoot() {
    const { loot } = route[segmentIndex];
    if ((loot === "thermos" && hasThermos) || (loot === "choice" && hasWinch)) return "strudel";
    return loot;
  }

  function updateLives() {
    livesChip.textContent = `Жизни: ${"♥".repeat(Math.max(0, lives)) || "пусто"}`;
    livesChip.hidden = state === "ready";
  }

  function updatePickupHint() {
    const loot = currentLoot();
    const hidden = lootTaken || strudelKicked;
    const hint = hidden ? "" : loot === "strudel" && filling.gross
      ? `${filling.name} · низко пролети мимо`
      : pickupHints[loot];
    pickupHint.textContent = hint || (loot === "strudel" && !hidden ? filling.name : "");
    pickupHint.hidden = !pickupHint.textContent;
    const chip = globalThis.RALLY_ATLAS?.chips?.find((c) => c.routeIndex === segmentIndex);
    if (chip && !lootTaken && state === "playing") {
      geo.textContent = `${chip.place} · карта`;
      geo.href = chip.mapUrl;
      geo.title = chip.line || "";
      geo.hidden = false;
    } else {
      geo.hidden = true;
    }
  }

  function updateEquipment() {
    thermosButton.hidden = !hasThermos;
    thermosButton.disabled = state !== "playing" || slowRemaining > 0;
    gear.textContent = [
      hasWinch && "Лебёдка готова",
      slowRemaining > 0 && "Термос открыт",
      boostRemaining > 0 && "Ускорение",
    ].filter(Boolean).join(" · ");
    gear.hidden = !gear.textContent;
  }

  function updateTrunk() {
    trunk.textContent = `Влезло: ${trunkCount}`;
    trunk.hidden = trunkCount === 0;
  }

  function addToTrunk() {
    trunkCount++;
    updateTrunk();
    const line = trunkMilestone(trunkCount);
    if (line) speak(line, [349, 440, 523]);
  }

  function paint() {
    const loot = currentLoot();
    const recovering = recoveryRemaining > 0;
    const flavor = filling;
    if (scene) {
      const mood = state === "finished" || splashed > 0 ? "soggy" : travel - pickupTravel < 170 ? "snack" : "ready";
      scene.draw({
        jeepX, obstacleX: puddleX, jumpHeight, velocity, travel, pastryTaken: lootTaken,
        mood, pickupTravel, idleBlink, flavor, loot, recovering, trunkCount, weather,
      });
      return;
    }
    const tone = skyTones[weather.time] || skyTones.day;
    box(tone.sky, 0, 0, width, height);
    ctx.fillStyle = tone.orb;
    ctx.beginPath();
    ctx.arc(592, 56, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = tone.hill;
    ctx.beginPath();
    ctx.moveTo(0, ground);
    ctx.lineTo(0, 134);
    ctx.bezierCurveTo(100, 46, 175, 163, 280, 132);
    ctx.bezierCurveTo(404, 66, 500, 94, 720, 155);
    ctx.lineTo(720, ground);
    ctx.fill();
    box(tone.ground, 0, ground, width, height - ground);
    box(tone.groundLine, 0, ground, width, 3);

    ctx.fillStyle = "#354d50";
    ctx.beginPath();
    ctx.ellipse(puddleX + 24, ground + 8, 29, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    box("#a9c7bc", puddleX + 8, ground + 7, 27, 2);

    if (recovering) {
      ctx.strokeStyle = "#e4bb70";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(jeepX + 40, ground - 20);
      ctx.lineTo(jeepX + 148, ground + 4);
      ctx.stroke();
    }

    if (!lootTaken && (loot === "strudel" || loot === "choice")) {
      box("#b06b2d", puddleX + 11, ground - 95, 29, 19);
      box("#e7ad63", puddleX + 11, ground - 96, 29, 5);
      box("#fff5db", puddleX + 15, ground - 97, 7, 2);
      box("#fff5db", puddleX + 27, ground - 97, 8, 2);
      box(flavor.fillingColor, puddleX + 15, ground - 86, 21, 4);
      if (loot === "strudel") {
        const label = flavor.gross ? `⚠ ${flavor.name}` : flavor.name;
        const bob = Math.sin(travel / 42) * 2;
        ctx.font = "600 12px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = tone.label;
        ctx.fillText(label, puddleX + 25, ground - 112 + bob);
        ctx.fillStyle = flavor.gross ? "#a33a26" : tone.labelEdge;
        ctx.fillText(label, puddleX + 25, ground - 113 + bob);
        ctx.textAlign = "start";
      }
    }

    if (!lootTaken && loot === "choice") {
      box("#3d453b", puddleX + 9, ground - 143, 31, 16);
      box("#dfa944", puddleX + 16, ground - 149, 16, 5);
      box("#dfa944", puddleX + 13, ground - 138, 23, 4);
    }
    if (!lootTaken && loot === "thermos") {
      box("#863b36", puddleX + 16, ground - 102, 14, 33);
      box("#e9d4ad", puddleX + 15, ground - 108, 16, 7);
      box("#e9d4ad", puddleX + 16, ground - 89, 14, 5);
    }
    if (!lootTaken && loot === "quiche") {
      ctx.fillStyle = "#aa692e";
      ctx.beginPath();
      ctx.ellipse(puddleX + 24, ground - 83, 18, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f2cd72";
      ctx.beginPath();
      ctx.ellipse(puddleX + 24, ground - 87, 15, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 3; i++) box("#68784b", puddleX + 15 + i * 7, ground - 88 + i % 2, 3, 2);
    }

    if (jeep.complete && jeep.naturalWidth) {
      const spriteWidth = 111;
      const spriteHeight = spriteWidth * jeep.naturalHeight / jeep.naturalWidth;
      ctx.drawImage(jeep, jeepX - 56, ground - spriteHeight - jumpHeight, spriteWidth, spriteHeight);
    } else {
      box("#39473f", jeepX - 48, ground - 32 - jumpHeight, 92, 26);
      box("#536158", jeepX - 39, ground - 44 - jumpHeight, 51, 15);
      box("#242923", jeepX - 34, ground - 12 - jumpHeight, 14, 12);
      box("#242923", jeepX + 20, ground - 12 - jumpHeight, 14, 12);
    }
    const jeepHeight = jeep.complete && jeep.naturalWidth ? 111 * jeep.naturalHeight / jeep.naturalWidth : 44;
    paintTrunkLoad(jeepX - 36, ground - jumpHeight - jeepHeight + 7);
    if (weather.time === "night") drawHeadlights2D();
    drawWeather2D();
  }

  function paintTrunkLoad(x, baseY) {
    if (!trunkCount) return;
    const palette = ["#b06b2d", "#e7ad63", "#863b36", "#3d453b", "#dfa944", "#6a5b7d", "#7d8b94", "#e6dfc3"];
    const visible = Math.min(trunkCount, 8);
    for (let i = 0; i < visible; i++) {
      const row = Math.floor(i / 2);
      const column = i % 2;
      const w = 11 - row;
      const h = 7;
      const bx = x + column * (w - 1) - row * 2;
      const by = baseY - (row + 1) * (h - 1) - (column ? 1 : 0);
      box(palette[i % palette.length], bx, by, w, h);
      box("#fff5db", bx + 1, by + 1, w - 2, 1);
    }
    if (trunkCount > 8) box("#354d50", x - 2, baseY - 26, 21, 2);
  }

  function updateScore() {
    score.textContent = `Штруделей: ${collected}${best ? " · рекорд: " + best : ""}`;
  }

  async function wakeAudio() {
    audio ??= new AudioContext();
    if (audio.state !== "running") await audio.resume();
    return audio.state === "running";
  }

  function honk(notes, startsAt = audio?.currentTime) {
    if (audio?.state !== "running") return;
    notes.forEach((frequency, index) => {
      const start = startsAt + index * .085;
      const oscillator = audio.createOscillator();
      const envelope = audio.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.setValueAtTime(frequency, start);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * .8, start + .09);
      envelope.gain.setValueAtTime(.001, start);
      envelope.gain.exponentialRampToValueAtTime(.061, start + .014);
      envelope.gain.exponentialRampToValueAtTime(.001, start + .12);
      oscillator.connect(envelope).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + .13);
    });
  }

  function speak(line, notes = []) {
    reaction.textContent = line;
    reactionAnimation?.cancel();
    if (!reducedMotion.matches) {
      reactionAnimation = reaction.animate([
        { transform: "scale(.84) rotate(-5deg)" },
        { transform: "scale(1.09) rotate(2deg)", offset: .62 },
        { transform: "scale(1) rotate(0)" },
      ], { duration: 235, easing: "ease-out" });
    }
    if (soundOn && notes.length) honk(notes);
  }

  function setAction(label, name) {
    action.innerHTML = `${icon(name)}<span>${label}</span>`;
  }

  function endRun(statusLine, line) {
    state = "finished";
    pause.hidden = true;
    updateEquipment();
    updateLives();
    if (collected > best) {
      best = collected;
      try {
        localStorage.setItem(bestKey, String(best));
      } catch {
        // The record is still available in this tab.
      }
    }
    updateScore();
    status.textContent = statusLine || (collected ? `Увязли, но штрудели спасены: ${collected}.` : "Увязли! И ни одного штруделя. Закрыть лужу!");
    speak(line || stuckLines(), [246, 147]);
    setAction("Ещё рейд", "replay");
    runner.dispatchEvent(new CustomEvent("rally:finished", { detail: { score: collected } }));
  }

  function collectLoot() {
    const loot = currentLoot();
    if (loot === "choice" && jumpHeight >= 72) {
      hasWinch = true;
      status.textContent = "Лебёдка взята. Сама вытянет из одной лужи.";
      speak("Трос взял. Не просили, но потом спасибо скажете.", [330, 440]);
      addToTrunk();
    } else if (loot === "thermos") {
      hasThermos = true;
      status.textContent = "Термос взят. Нажми T или кнопку перед прыжком.";
      speak("Термос мой. Крышку не потеряйте.", [330, 440]);
      addToTrunk();
    } else if (loot === "quiche") {
      pickupTravel = travel;
      status.textContent = "Пасхалка найдена · киш";
      speak(quicheLines(), [392, 523, 659]);
    } else if (filling.gross && !strudelKicked) {
      if (jumpHeight >= 72) {
        pickupTravel = travel;
        lives = Math.max(0, lives - 1);
        streak = 0;
        updateLives();
        status.textContent = `Выплюнуто · ${filling.name}`;
        speak(spitLines(filling), [246, 147]);
        if (lives === 0) {
          endRun("Машина остановилась. Хватит мерзкого.", pickOne(foulQuitLines));
          return;
        }
      }
    } else if (filling.gross) {
      // Ренегат уже выбил этот штрудель: награда была ускорением.
    } else {
      pickupTravel = travel;
      collected++;
      streak++;
      const bonusLife = streak % 3 === 0 && lives < 5;
      if (bonusLife) {
        lives += 1;
      }
      updateScore();
      updateLives();
      status.textContent = bonusLife ? `+1 · ${filling.name} · жизнь +1` : `+1 · ${filling.name}`;
      speak(bonusLife ? pickOne(lifeLines) : collected === 7 ? "Сикс-севен? Я просил просто посчитать." : pickups(filling), [392, 523, 659]);
      addToTrunk();
    }
    updateEquipment();
  }

  function useThermos() {
    if (state !== "playing" || !hasThermos || slowRemaining > 0) return;
    hasThermos = false;
    slowRemaining = 3;
    updateEquipment();
    status.textContent = "Трасса замедлена на 3 секунды.";
    speak("Горячий. Не торопимся.", [330, 262]);
  }

  function startPhotoStop() {
    photoDone = true;
    photoT = 4;
    jumpHeight = 0;
    velocity = 0;
    status.textContent = "Остановка на поле: фото.";
    setTimeout(() => {
      if (state === "playing") speak(pickOne(photoLines.start), [330, 392]);
    }, 900);
  }

  function finishPhotoStop() {
    boostRemaining = 4;
    updateEquipment();
    status.textContent = "Выезжаем с поля · ускорение";
    speak(pickOne(photoLines.end), [262, 330]);
  }

  function drawFrame(now) {
    if (state !== "playing") return;
    const dt = lastTime === undefined ? 0 : Math.min((now - lastTime) / 1000, 0.035);
    lastTime = now;
    if (photoT > 0) {
      photoT = Math.max(0, photoT - dt);
      stage.classList.add("runner-stage--photo");
      photoFlash.hidden = false;
      photoFlash.style.opacity = Math.floor((4 - photoT) / .55) % 2 ? "0.82" : "0";
      if (photoT === 0) {
        stage.classList.remove("runner-stage--photo");
        photoFlash.hidden = true;
        photoFlash.style.opacity = "0";
        finishPhotoStop();
      }
      paint();
      frameId = requestAnimationFrame(drawFrame);
      return;
    }
    const slowed = slowRemaining > 0;
    const step = dt * (slowed ? .55 : 1) * (recoveryRemaining > 0 ? .66 : 1);
    slowRemaining = Math.max(0, slowRemaining - dt);
    splashed = Math.max(0, splashed - dt);
    recoveryRemaining = Math.max(0, recoveryRemaining - dt);
    boostRemaining = Math.max(0, boostRemaining - dt);
    if (slowed && slowRemaining === 0) {
      updateEquipment();
      if (status.textContent === "Трасса замедлена на 3 секунды.") status.textContent = "Обычная скорость.";
    }
    const speed = (355 + Math.min(collected * 22, 240)) * (boostRemaining > 0 ? 1.35 : 1);
    const previousX = puddleX;
    travel += speed * step;
    puddleX -= speed * step;
    if (step > 0) {
      jumpHeight = Math.max(0, jumpHeight + velocity * step);
      velocity = jumpHeight > 0 ? velocity - 1350 * step : 0;
    }

    const crossedPuddle = previousX + 24 >= jeepX && puddleX + 24 < jeepX;
    if (crossedPuddle) {
      lootTaken = true;
      updatePickupHint();
      if (jumpHeight >= 34) {
        collectLoot();
      } else if (hasWinch) {
        hasWinch = false;
        recoveryRemaining = .8;
        updateEquipment();
        status.textContent = "Лебёдка вытянула джип. Едем дальше!";
        speak(winchRecoveryLines(), [246, 330, 440]);
      } else {
        lives = Math.max(0, lives - 1);
        streak = 0;
        updateLives();
        if (lives === 0) {
          endRun(
            collected ? `Увязли, попытки кончились, но штрудели спасены: ${collected}.` : "Увязли! И ни одной попытки в запасе. Закрыть лужу!",
            pickOne(slipLines),
          );
          paint();
          return;
        }
        recoveryRemaining = .8;
        splashed = 2.2;
        status.textContent = `Лужа! Жизнь минус. Осталось: ${lives}.`;
        speak(pickOne(slipLines), [246, 330, 440]);
      }
    }
    if (puddleX < -55) {
      puddleX = width + 15;
      lootTaken = false;
      filling = pickFilling();
      segmentIndex = (segmentIndex + 1) % route.length;
      const road = route[segmentIndex];
      const forcedKick = debugOverrides().renegade;
      strudelKicked = road.loot === "strudel" && filling.gross
        && (typeof forcedKick === "boolean" ? forcedKick : grossSeen++ % 2 === 0);
      if (strudelKicked) {
        boostRemaining = 4;
        status.textContent = "Ренегат выбил штрудель · ускорение";
      }
      updatePickupHint();
      updateEquipment();
      if (road.roadside) speak(road.roadside);
      if (strudelKicked) speak(pickOne(renegadeShoutLines), [246, 330]);
      if (segmentIndex === 5 && !photoDone) startPhotoStop();
    }
    paint();
    frameId = requestAnimationFrame(drawFrame);
  }

  function resume() {
    state = "playing";
    scheduleIdleBlink();
    lastTime = undefined;
    setAction("Прыгнуть", "jump");
    pause.hidden = false;
    updateEquipment();
    updatePickupHint();
    updateLives();
    status.textContent = "";
    frameId = requestAnimationFrame(drawFrame);
  }

  function activate() {
    if (loadingScene) {
      startQueued = true;
      setAction("Загружаем трассу…", "play");
      return;
    }
    if (state === "playing") {
      if (jumpHeight === 0 && velocity === 0) {
        velocity = 505;
        speak(jumps(), [349, 440]);
      }
      return;
    }
    if (state !== "paused") {
      collected = 0;
      trunkCount = 0;
      jumpHeight = 0;
      velocity = 0;
      puddleX = width - 95;
      lootTaken = false;
      segmentIndex = 0;
      hasWinch = false;
      hasThermos = false;
      slowRemaining = 0;
      recoveryRemaining = 0;
      filling = pickFilling();
      lives = 3;
      streak = 0;
      grossSeen = 0;
      strudelKicked = false;
      photoT = 0;
      photoDone = false;
      splashed = 0;
      stage.classList.remove("runner-stage--photo");
      photoFlash.hidden = true;
      photoFlash.style.opacity = "0";
      boostRemaining = 0;
      weather = buildWeather();
      updatePickupHint();
      updateLives();
      travel = 0;
      pickupTravel = -Infinity;
      hornCount = 0;
      horn.setAttribute("aria-disabled", "false");
      updateScore();
      updateTrunk();
      speak(departures(), [262, 330, 392]);
      scheduleWeatherLine();
      departure++;
      runner.dispatchEvent(new CustomEvent("rally:started"));
    }
    resume();
  }

  function pauseRun() {
    if (state !== "playing") return;
    state = "paused";
    cancelAnimationFrame(frameId);
    setAction("Продолжить", "play");
    status.textContent = "Пауза.";
    pause.hidden = true;
    updateEquipment();
  }

  function finishIntro(threeDimensional) {
    loadingScene = false;
    intro.hidden = true;
    stage.classList.remove("runner-stage--intro");
    renderState.hidden = threeDimensional;
    if (!threeDimensional) renderState.textContent = "Режим 2D · 3D недоступно";
    if (startQueued) {
      startQueued = false;
      const bounds = stage.getBoundingClientRect();
      if (!document.hidden && bounds.bottom > 0 && bounds.top < innerHeight) activate();
      else setAction("Поехали!", "play");
    }
    scheduleIdleBlink();
  }

  function scheduleIdleBlink() {
    clearTimeout(blinkTimer);
    if (idleBlink) {
      idleBlink = false;
      if (runnerVisible && !document.hidden) paint();
    }
    if (!scene || state !== "ready" || !runnerVisible || document.hidden || reducedMotion.matches) return;
    blinkTimer = setTimeout(() => {
      idleBlink = true;
      paint();
      blinkTimer = setTimeout(scheduleIdleBlink, 140);
    }, 3500);
  }

  if (ctx) {
    jeep.onload = paint;
    jeep.src = "./assets/wrangler.webp";
    stage.addEventListener("click", () => {
      canvas.focus({ preventScroll: true });
      activate();
    });
    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const opensThermos = event.code === "KeyT";
      if (!opensThermos && event.key !== "ArrowUp" && event.key !== " ") return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const focusedGame = target === canvas || target === action;
      const track = stage.getBoundingClientRect();
      const onScreen = track.bottom > 0 && track.top < innerHeight;
      if (!focusedGame && (!onScreen || (!standalone && state !== "playing"))) return;
      if (!focusedGame && target.closest("a, button, input, select, textarea, summary, dialog, [contenteditable]")) return;
      if (opensThermos && !hasThermos) return;
      event.preventDefault();
      if (!event.repeat) {
        if (opensThermos) useThermos();
        else activate();
      }
    });
    action.onclick = activate;
    thermosButton.onclick = () => {
      useThermos();
      canvas.focus({ preventScroll: true });
    };
    if (globalThis.AudioContext) {
      sound.hidden = false;
      horn.hidden = false;
      sound.onclick = async () => {
        try {
          soundOn = !soundOn && await wakeAudio();
          sound.setAttribute("aria-pressed", String(soundOn));
          sound.innerHTML = `${icon(soundOn ? "sound" : "mute")}<span>Звук</span>`;
          if (soundOn) speak("Задолбали со своими КиШ, ДДТ и Sabaton.", [330, 440]);
        } catch {
          status.textContent = "Звук недоступен на этом устройстве.";
        }
      };
      horn.onclick = async () => {
        if (hornCount >= hornLines.length) return;
        const line = hornLines[hornCount++];
        speak(line);
        if (hornCount === hornLines.length) {
          horn.setAttribute("aria-disabled", "true");
          status.textContent = "Сигнал заблокирован до нового заезда.";
        }
        try {
          if (await wakeAudio()) {
            const start = Math.max(audio.currentTime, nextManualHonk);
            honk([294], start);
            nextManualHonk = start + .15;
          }
        } catch {
          status.textContent = "Сигнал недоступен на этом устройстве.";
        }
      };
    }
    pause.onclick = () => {
      pauseRun();
      action.focus();
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) pauseRun();
      scheduleIdleBlink();
    });
    new IntersectionObserver(([entry]) => {
      runnerVisible = entry.isIntersecting;
      if (!entry.isIntersecting) pauseRun();
      scheduleIdleBlink();
    }).observe(runner);
    const sceneLoader = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      sceneLoader.disconnect();
      renderState.textContent = "Загружается 3D…";
      renderState.hidden = false;
      const timeout = setTimeout(() => finishIntro(false), 6500);
      try {
        const { createRunnerScene } = await import("./runner-scene.js?v=dash");
        if (!loadingScene) return;
        const nextCanvas = canvas.cloneNode(false);
        const nextScene = createRunnerScene(nextCanvas, paint);
        const focused = document.activeElement === canvas;
        canvas.replaceWith(nextCanvas);
        canvas = nextCanvas;
        scene = nextScene;
        canvas.dataset.renderMode = "3d";
        const fit = () => {
          scene.resize();
          paint();
        };
        new ResizeObserver(fit).observe(canvas);
        fit();
        finishIntro(true);
        if (focused) canvas.focus({ preventScroll: true });
      } catch {
        if (loadingScene) finishIntro(false);
      } finally {
        clearTimeout(timeout);
      }
    }, { rootMargin: "200px" });
    sceneLoader.observe(canvas);
    paint();
    updateScore();
  } else {
    action.disabled = true;
    status.textContent = "Трасса недоступна на этом устройстве.";
  }
}
