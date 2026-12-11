// 小釉文游骨架 · 作者：小釉 · 首发：2026-12-11
// 使用约定：可免费使用、修改、分享，须署名「基于小釉文游骨架」，不可商用（见 LICENSE.txt）
// 作品指纹：XYK-20261211-9bbc8376（请勿删除。拿这串字去搜，就能认出是不是由这套骨架改出来的）
// ============================================================
// engine.js —— 小釉文游骨架 · 游戏本体
// ------------------------------------------------------------
// 有这几块，从上往下读：
//   一、主题登记        各主题文件把自己交给引擎
//   二、存档            自动存在浏览器里，每个主题一份
//   三、时辰            一天分几个时段，走路、做事会花时辰
//   四、地图            地点之间连着线，只能走到相邻的地方
//   五、地点里的事      每个地点可以挂几件能做的事，改动数值
//   六、对话            人物会按时辰待在不同地方；能闲聊，接了 AI 能自由说话
//   七、画界面          竖版：顶栏 / 主区 / 叙述框 / 底部页签
//   八、点按钮          所有按钮统一在这里处理
//
// 数据都在主题文件里，这个文件不写任何具体剧情。
// ============================================================
(function () {
  'use strict';

  const Kit = window.XiaoyouKit = {};
  // 出处。改了游戏内容也请留着它：设置页和浏览器控制台都会显示
  Kit.ORIGIN = Object.freeze({ name: '小釉文游骨架', author: '小釉', license: '署名-非商业', since: '2026-12-11', fingerprint: 'XYK-20261211-9bbc8376' });
  try { console.info('%c' + Kit.ORIGIN.name + ' · 作者 ' + Kit.ORIGIN.author + ' · ' + Kit.ORIGIN.fingerprint, 'color:#3e7451'); } catch (e) { /* 没有控制台就算了 */ }
  const AI = window.XiaoyouAI;

  // ---------- 小工具 ----------
  const $ = sel => document.querySelector(sel);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const CN = '〇一二三四五六七八九';
  // 数字转中文：1→一，12→十二，30→三十。主题里写日子会用到
  Kit.cn = function (n) {
    n = Math.floor(n);
    if (n < 10) return CN[n];
    if (n < 20) return '十' + (n % 10 ? CN[n % 10] : '');
    if (n < 100) return CN[Math.floor(n / 10)] + '十' + (n % 10 ? CN[n % 10] : '');
    return String(n);
  };

  // ============================================================
  // 一、主题登记
  // ============================================================
  const themes = {};
  let T = null;   // 当前主题
  let S = null;   // 当前存档状态

  // 主题文件调用这个把自己登记进来。这里顺手把地点连线补成双向的：
  // 主题里写了 A 连着 B，就不用再在 B 那里写一遍 A。
  Kit.registerTheme = function (theme) {
    const byId = {};
    theme.places.forEach(p => { byId[p.id] = p; p.links = p.links || []; });
    theme.places.forEach(p => p.links.forEach(id => {
      const other = byId[id];
      if (!other) { console.error('主题「' + theme.name + '」里，' + p.name + '连向不存在的地点：' + id); return; }
      if (!other.links.includes(p.id)) other.links.push(p.id);
    }));
    theme.dayLabel = theme.dayLabel || (d => '第' + Kit.cn(d) + '日');
    themes[theme.id] = theme;
  };

  // 换主题时，把主题里的配色写进 CSS 变量，整个界面跟着变
  function applyPalette(theme) {
    const root = document.documentElement;
    const pal = theme ? theme.palette : {};
    ['bg', 'paper', 'ink', 'muted', 'accent', 'line'].forEach(k => {
      if (pal && pal[k]) root.style.setProperty('--' + k, pal[k]); else root.style.removeProperty('--' + k);
    });
    if (theme && theme.font) root.style.setProperty('--font', theme.font); else root.style.removeProperty('--font');
  }

  // ============================================================
  // 二、存档
  // ============================================================
  // 存在浏览器的 localStorage 里，每个主题一格，自动存。
  // 想做多存档位：把键名改成 SAVE + 主题 + 格子号即可。
  const SAVE = 'xiaoyou-kit-save-';
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { console.error('读不到存档', e); return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { console.error('存不下存档', e); } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { console.error('删不掉存档', e); } }

  function save() { if (T && S) lsSet(SAVE + T.id, JSON.stringify(S)); }
  function hasSave(id) { return !!lsGet(SAVE + id); }
  function loadSave(id) {
    const raw = lsGet(SAVE + id);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { console.error('存档坏了', e); return null; }
  }

  // 新开一局的初始状态
  function newState(theme) {
    const s = {
      themeId: theme.id,
      day: 1,                 // 第几天
      slot: 0,                // 这一天的第几个时辰（下标）
      place: theme.start,     // 人在哪
      stats: {},              // 数值，比如 掌家、人气、修为
      rel: {},                // 每个人物：{ favor 好感, met 见过没有 }
      talk: {},               // 每个人物最近几句对话，给 AI 当记忆
      chatDay: {},            // 每个人物今天闲聊过没有（闲聊一天只涨一次好感）
      done: {},               // 地点里每天只能做一次的事，今天做过没有
      log: []                 // 记事
    };
    theme.stats.forEach(x => { s.stats[x.id] = x.init; });
    theme.people.forEach(p => { s.rel[p.id] = { favor: p.favor || 0, met: false }; });
    return s;
  }

  // ============================================================
  // 三、时辰
  // ============================================================
  function timeLabel() { return T.dayLabel(S.day) + ' · ' + T.timeSlots[S.slot]; }

  // 过去 n 个时辰；过了最后一个时辰就到第二天
  function passTime(n) {
    S.slot += (n == null ? 1 : n);
    while (S.slot >= T.timeSlots.length) { S.slot -= T.timeSlots.length; S.day += 1; }
  }

  // 歇下：直接到第二天头一个时辰
  function rest() {
    S.day += 1; S.slot = 0;
    narrate(pick(T.restLines || ['一夜过去。']) + '\n\n' + timeLabel() + '。');
    addLog(timeLabel() + '，新的一天。');
    save(); refresh();
  }

  // ============================================================
  // 四、地图
  // ============================================================
  const placeOf = id => T.places.find(p => p.id === id);
  // 只能走到和当前地点连着的地方
  const canGo = id => { const cur = placeOf(S.place); return !!cur && cur.links.includes(id); };

  function go(id) {
    if (id === S.place) { narrate(placeOf(id).desc + hereLine()); return; }
    if (!canGo(id)) { narrate('从这儿过不去，得先到相邻的地方。'); return; }
    const pl = placeOf(id);
    passTime(pl.cost == null ? 1 : pl.cost);   // 地点可以写 cost，走过去花几个时辰，不写就是一个
    S.place = id;
    talkWith = null;
    narrate(pl.desc + hereLine());
    addLog(timeLabel() + '，到了' + pl.name + '。');
    save(); refresh();
  }

  // ============================================================
  // 五、地点里的事
  // ============================================================
  // 主题里每个地点可以写 actions：[{ name, time, daily, need, effect, text }]
  //   time   花几个时辰（不写就是 1）
  //   daily  true 表示一天只能做一次
  //   need   { 数值id: 至少要多少 }，不够就做不了（比如要花钱）
  //   effect { 数值id: 加减多少 }
  //   text   做完后的描写，可以是一句，也可以是几句里随机挑一句
  function doAction(i) {
    const pl = placeOf(S.place);
    const a = (pl.actions || [])[i];
    if (!a) return;
    const key = pl.id + ':' + i;
    if (a.daily && S.done[key] === S.day) { narrate('今天已经做过了。'); return; }
    for (const id in (a.need || {})) {
      if ((S.stats[id] || 0) < a.need[id]) { narrate(statName(id) + '不够。'); return; }
    }
    passTime(a.time == null ? 1 : a.time);
    S.done[key] = S.day;
    for (const id in (a.effect || {})) S.stats[id] = (S.stats[id] || 0) + a.effect[id];
    narrate(pick([].concat(a.text)) + effectText(a.effect));
    addLog(timeLabel() + '，' + a.name + '。');
    save(); refresh();
  }

  const statName = id => { const s = T.stats.find(x => x.id === id); return s ? s.name : id; };
  // 把 {manage:2, silver:-5} 写成「（掌家 +2，私银 -5）」
  function effectText(eff) {
    const parts = Object.keys(eff || {}).filter(k => eff[k]).map(k => statName(k) + ' ' + (eff[k] > 0 ? '+' : '') + eff[k]);
    return parts.length ? '\n\n（' + parts.join('，') + '）' : '';
  }

  // ============================================================
  // 六、对话
  // ============================================================
  // 人物写 where: { default: 平时在哪, byTime: { 时辰下标: 那个时辰在哪 } }
  // default 写 null 表示平时不在府里/不在场，只在 byTime 写的时辰出现
  const personOf = id => T.people.find(p => p.id === id);
  function whereIs(p) {
    const w = p.where || {};
    if (w.byTime && Object.prototype.hasOwnProperty.call(w.byTime, S.slot)) return w.byTime[S.slot];
    return w.default;
  }
  const peopleHere = () => T.people.filter(p => whereIs(p) === S.place);
  function hereLine() {
    const ps = peopleHere();
    return ps.length ? '\n\n此处有：' + ps.map(p => p.name).join('、') + '。' : '';
  }

  // 好感对应的说法。主题可以自己写 favorWords 覆盖
  const FAVOR_WORDS = [[80, '倾心'], [50, '信赖'], [20, '亲近'], [-10, '寻常'], [-40, '冷淡'], [-101, '厌恶']];
  function favorWord(n) { const list = T.favorWords || FAVOR_WORDS; for (const [min, w] of list) if (n >= min) return w; return list[list.length - 1][1]; }
  function changeFavor(id, d) { const r = S.rel[id]; r.favor = clamp(r.favor + d, -100, 100); }

  let talkWith = null;   // 正在和谁说话
  let busy = false;      // AI 正在回话时，按钮先不能点

  function openTalk(id) {
    const p = personOf(id);
    if (!p || whereIs(p) !== S.place) return;
    talkWith = id;
    S.rel[id].met = true;
    narrate(p.name + '（' + p.role + '）\n\n' + pick(p.lines.greet));
    save(); refresh();
  }

  // 闲聊：不用 AI，从主题写好的几句里挑一句。一天第一次闲聊好感 +1
  function chat() {
    const p = personOf(talkWith);
    if (!p) return;
    let tail = '';
    if (S.chatDay[p.id] !== S.day) { S.chatDay[p.id] = S.day; changeFavor(p.id, 1); tail = '\n\n（' + p.name + '对你的好感 +1）'; }
    narrate(p.name + '：' + pick(p.lines.chat) + tail);
    save(); refresh();
  }

  // 自由说话：玩家打一句，AI 以这个人物的身份回
  async function say(text) {
    const p = personOf(talkWith);
    text = String(text || '').trim();
    if (!p || !text || busy) return;
    if (!AI.ready()) { narrate('还没连上 AI。到底下「设置」里填好接口，就能和人物随意说话；不连也能闲聊。'); return; }

    busy = true; refreshBar();
    const head = '你：' + text + '\n\n' + p.name + '：';
    narrate(head, true);
    const memory = S.talk[p.id] || (S.talk[p.id] = []);
    try {
      const full = await AI.talk({ theme: T, person: p, state: S, memory, text, onDelta: shown => narrate(head + shown, true) });
      const { reply, delta } = AI.parseReply(full);
      if (delta) changeFavor(p.id, delta);
      narrate(head + reply + (delta ? '\n\n（' + p.name + '对你的好感 ' + (delta > 0 ? '+' : '') + delta + '）' : ''), true);
      // 记住最近六来回，下次说话 AI 知道前面聊过什么。想记更多就把 12 改大，但会更费钱
      memory.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
      while (memory.length > 12) memory.shift();
      addLog(timeLabel() + '，和' + p.name + '说了会儿话。');
    } catch (e) {
      console.error('AI 回话失败', e);
      narrate(head + '……\n\n（AI 没回上来：' + e.message + '）', true);
    }
    busy = false;
    save(); refresh();
  }

  function addLog(line) { S.log.push(line); if (S.log.length > 200) S.log.shift(); }

  // ============================================================
  // 七、画界面
  // ============================================================
  let tab = 'map';   // 底部页签：map 地图 / people 人物 / log 记事 / settings 设置

  // 叙述框：所有描写、对白都显示在这里（不做聊天窗口）
  // stick=true 时滚到最底，给流式回话用；否则从头显示
  function narrate(text, stick) {
    const el = $('#narr');
    if (!el) return;
    el.innerHTML = String(text).split(/\n+/).map(p => '<p>' + esc(p) + '</p>').join('');
    el.scrollTop = stick ? el.scrollHeight : 0;
  }

  // 首页：选主题
  function renderHome() {
    T = null; S = null; talkWith = null;
    applyPalette(null);
    // 自定义故事单独画在最后（custom.js 负责），这里只列现成的故事
    const list = Object.values(themes).filter(t => t.id !== 'custom').map(t =>
      '<div class="home-item">' +
        '<div class="home-name">' + esc(t.name) + '</div>' +
        '<div class="home-sub">' + esc(t.subtitle) + '</div>' +
        '<div class="home-btns">' +
          (hasSave(t.id) ? '<button data-act="continue" data-id="' + esc(t.id) + '">接着玩</button>' : '') +
          '<button data-act="new" data-id="' + esc(t.id) + '">' + (hasSave(t.id) ? '重新开始' : '开始') + '</button>' +
        '</div>' +
      '</div>').join('');
    $('#app').innerHTML =
      '<div class="home">' +
        '<h1>小釉文游骨架</h1>' +
        '<p class="home-intro">一个能自己改的小文游。地图、对话、时辰、存档都有了，换上你自己的故事就能玩。</p>' +
        (Kit.Custom ? Kit.Custom.homeHtml() : '') +   // 自定义放最前面
        list +
        '<p class="home-foot">可以免费使用和修改，请署名小釉，不可商用。</p>' +
      '</div>';
  }

  // 进入一局：先搭好框，再分块填
  function renderShell() {
    $('#app').innerHTML =
      '<header id="top"></header>' +
      '<section id="view"></section>' +
      '<section id="narr-box"><div id="narr"></div><div id="bar"></div></section>' +
      '<nav id="tabs">' +
        [['map', '地图'], ['people', '人物'], ['log', '记事'], ['settings', '设置']]
          .map(([id, name]) => '<button data-act="tab" data-id="' + id + '">' + name + '</button>').join('') +
      '</nav>';
  }

  // 顶栏：标题、时辰、数值
  function refreshTop() {
    const stats = T.stats.map(x => '<span>' + esc(x.name) + ' <b>' + (S.stats[x.id] || 0) + '</b></span>').join('');
    $('#top').innerHTML =
      '<div class="top-row"><span class="top-title">' + esc(T.name) + '</span><span class="top-time">' + esc(timeLabel()) + '</span></div>' +
      '<div class="top-stats">' + stats + '</div>';
  }

  // 主区：跟着页签换内容
  function refreshView() {
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.id === tab));
    const v = $('#view');
    if (tab === 'map') v.innerHTML = mapHtml();
    else if (tab === 'people') v.innerHTML = peopleHtml();
    else if (tab === 'log') v.innerHTML = logHtml();
    else v.innerHTML = settingsHtml();
  }

  // 地图：地点按主题里写的 x、y（百分比）摆，连线用 SVG 画
  function mapHtml() {
    const cur = placeOf(S.place);
    let lines = '';
    T.places.forEach(a => a.links.forEach(id => {
      if (a.id > id) return;   // 每条线只画一次
      const b = placeOf(id);
      lines += '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
    }));
    const spots = T.places.map(p => {
      const cls = p.id === S.place ? 'here' : (cur.links.includes(p.id) ? 'near' : 'far');
      return '<button class="spot ' + cls + '" style="left:' + p.x + '%;top:' + p.y + '%" data-act="go" data-id="' + esc(p.id) + '">' + esc(p.name) + '</button>';
    }).join('');
    return '<div class="map"><div class="map-in"><svg viewBox="0 0 100 100" preserveAspectRatio="none">' + lines + '</svg>' + spots + '</div></div>';
  }

  function peopleHtml() {
    const met = T.people.filter(p => S.rel[p.id].met);
    if (!met.length) return '<div class="list"><p class="empty">还没同谁说过话。</p></div>';
    return '<div class="list">' + met.map(p => {
      const f = S.rel[p.id].favor;
      return '<div class="row"><div class="row-main">' + esc(p.name) + '<small>' + esc(p.role) + '</small></div>' +
        '<div class="row-side">' + favorWord(f) + ' ' + f + '</div></div>';
    }).join('') + '</div>';
  }

  function logHtml() {
    if (!S.log.length) return '<div class="list"><p class="empty">还没有记下什么。</p></div>';
    return '<div class="list">' + S.log.slice().reverse().map(l => '<p class="log-line">' + esc(l) + '</p>').join('') + '</div>';
  }

  function settingsHtml() {
    const c = AI.cfg();
    const presets = AI.PRESETS.map((p, i) => '<button data-act="preset" data-i="' + i + '">' + esc(p.name) + '</button>').join('');
    return '<div class="list settings">' +
      '<h3>连接 AI</h3>' +
      '<p class="hint">填好以后，就能和人物随意说话。Key 只存在你这台设备的浏览器里，不进存档，也不发给作者。费用由你选的服务商按它的规矩收。</p>' +
      '<div class="presets">' + presets + '</div>' +
      '<label>接口地址<input id="ai-base" value="' + esc(c.base || '') + '" placeholder="https://api.deepseek.com"></label>' +
      '<label>Key<input id="ai-key" type="password" value="' + esc(c.key || '') + '" placeholder="sk-..."></label>' +
      '<label>模型名<input id="ai-model" value="' + esc(c.model || '') + '" placeholder="deepseek-chat"></label>' +
      '<div class="btns"><button data-act="save-ai">存下</button><button data-act="test-ai">测试连接</button></div>' +
      '<p id="ai-msg" class="hint"></p>' +
      '<h3>存档</h3>' +
      '<p class="hint">每做一件事都会自动存档。</p>' +
      '<div class="btns"><button data-act="home">回到首页</button><button data-act="restart">这个故事重新开始</button></div>' +
      '<p class="hint origin">基于' + Kit.ORIGIN.name + '，作者' + Kit.ORIGIN.author + '。可免费使用和修改，请署名，不可商用。</p>' +
    '</div>';
  }

  // 叙述框下面的一排按钮：平时是「找人、做事、歇下」，说话时是「闲聊、自己说、告辞」
  function refreshBar() {
    const bar = $('#bar');
    if (talkWith) {
      const p = personOf(talkWith);
      bar.innerHTML =
        '<div class="btns">' +
          '<button data-act="chat"' + (busy ? ' disabled' : '') + '>闲聊</button>' +
          '<button data-act="leave"' + (busy ? ' disabled' : '') + '>告辞</button>' +
        '</div>' +
        '<div class="say">' +
          '<input id="say-input" placeholder="' + (AI.ready() ? '对' + esc(p.name) + '说……' : '连上 AI 后可以随意说话') + '"' + (busy ? ' disabled' : '') + '>' +
          '<button data-act="say"' + (busy ? ' disabled' : '') + '>' + (busy ? '……' : '说') + '</button>' +
        '</div>';
      return;
    }
    const pl = placeOf(S.place);
    const people = peopleHere().map(p => '<button data-act="talk" data-id="' + esc(p.id) + '">找' + esc(p.name) + '</button>').join('');
    const acts = (pl.actions || []).map((a, i) => {
      const doneToday = a.daily && S.done[pl.id + ':' + i] === S.day;
      return '<button data-act="do" data-i="' + i + '"' + (doneToday ? ' class="dim"' : '') + '>' + esc(a.name) + '</button>';
    }).join('');
    bar.innerHTML = '<div class="btns">' + people + acts + '<button data-act="rest">歇下</button></div>';
  }

  function refresh() { refreshTop(); refreshView(); refreshBar(); }

  function startGame(id, fresh) {
    T = themes[id];
    S = (!fresh && loadSave(id)) || newState(T);
    // 故事改过设定（比如自定义里删了地点、加了人物）以后，旧存档也要对得上
    if (!placeOf(S.place)) S.place = T.start;
    T.people.forEach(p => { if (!S.rel[p.id]) S.rel[p.id] = { favor: p.favor || 0, met: false }; });
    T.stats.forEach(x => { if (S.stats[x.id] == null) S.stats[x.id] = x.init; });
    if (S.slot >= T.timeSlots.length) S.slot = 0;
    if (fresh) lsSet(SAVE + id, JSON.stringify(S));
    applyPalette(T);
    tab = 'map'; talkWith = null; busy = false;
    renderShell(); refresh();
    if (fresh) { narrate(T.opening.join('\n') + '\n\n' + placeOf(S.place).desc + hereLine()); addLog(timeLabel() + '，故事开始。'); save(); }
    else narrate('接着上回。\n\n' + timeLabel() + '，在' + placeOf(S.place).name + '。' + hereLine());
  }

  // ============================================================
  // 八、点按钮
  // ============================================================
  // 所有按钮都带 data-act，统一在这里分派，不在 HTML 里写 onclick
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const id = b.dataset.id;
    // 会抹掉存档的按钮，先点一次变成「再点一次确认」，免得手滑。不用浏览器自带的确认框：
    // 有些 App 里的网页弹那种框会带网址，甚至点完把页面关掉。
    if ((b.dataset.act === 'restart' || (b.dataset.act === 'new' && hasSave(id))) && !b.dataset.sure) {
      b.dataset.sure = '1';
      b.textContent = '再点一次，存档会清掉';
      return;
    }
    switch (b.dataset.act) {
      case 'new': startGame(id, true); break;
      case 'continue': startGame(id, false); break;
      case 'tab': tab = id; refreshView(); break;
      case 'go': go(id); break;
      case 'talk': openTalk(id); break;
      case 'chat': chat(); break;
      case 'say': { const input = $('#say-input'); say(input && input.value); break; }
      case 'leave': talkWith = null; narrate(placeOf(S.place).desc + hereLine()); refreshBar(); break;
      case 'do': doAction(Number(b.dataset.i)); break;
      case 'rest': rest(); break;
      case 'preset': {
        const p = AI.PRESETS[Number(b.dataset.i)];
        $('#ai-base').value = p.base; $('#ai-model').value = p.model;
        $('#ai-msg').textContent = p.base ? '已填好地址和模型名，再填上你自己的 Key。' : '自己填接口地址和模型名。';
        break;
      }
      case 'save-ai': {
        const ok = AI.setCfg({ base: $('#ai-base').value.trim(), key: $('#ai-key').value.trim(), model: $('#ai-model').value.trim() });
        $('#ai-msg').textContent = ok ? (AI.ready() ? '存好了。' : '存好了，不过三样还没填全。') : '这个浏览器存不下设置。';
        break;
      }
      case 'test-ai': {
        AI.setCfg({ base: $('#ai-base').value.trim(), key: $('#ai-key').value.trim(), model: $('#ai-model').value.trim() });
        const msg = $('#ai-msg');
        msg.textContent = '正在连……';
        AI.test().then(r => { msg.textContent = '连上了。AI 回了：' + r; })
                 .catch(err => { msg.textContent = '没连上：' + err.message; });
        break;
      }
      case 'home': save(); renderHome(); break;
      case 'restart': startGame(T.id, true); break;
      default: if (Kit.Custom) Kit.Custom.handle(b.dataset.act, b);   // 自定义故事的按钮交给 custom.js
    }
  });

  // 在输入框里按回车也能说
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target && e.target.id === 'say-input') { e.preventDefault(); say(e.target.value); }
  });

  // 给 custom.js 用的几个入口
  Kit.boot = renderHome;
  Kit.home = renderHome;
  Kit.start = startGame;
  Kit.hasSave = hasSave;
  Kit.clearSave = id => lsDel(SAVE + id);
  Kit.esc = esc;
})();
