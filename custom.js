// 小釉文游骨架 · 作者：小釉 · 首发：2026-12-11
// 使用约定：可免费使用、修改、分享，须署名「基于小釉文游骨架」，不可商用（见 LICENSE.txt）
// 作品指纹：XYK-20261211-9bbc8376（请勿删除。拿这串字去搜，就能认出是不是由这套骨架改出来的）
// ============================================================
// custom.js —— 自定义故事
// ------------------------------------------------------------
// 玩家在游戏里自己填：故事名、世界、自己是谁、开场白、数值、地点、人物。
// 填好以后存在本机浏览器里，变成一个 id 为 custom 的故事，玩法和自带的故事一样。
// 自定义的人物没有写好的台词，主要靠 AI 来演；不连 AI 也能走动、闲聊几句。
// ============================================================
(function () {
  'use strict';

  const Kit = window.XiaoyouKit;
  const esc = Kit.esc;
  const KEY = 'xiaoyou-kit-custom';
  const MAX_PLACES = 6, MAX_PEOPLE = 6, MAX_STATS = 3;
  const $ = s => document.querySelector(s);

  // ---------- 读写玩家填的设定 ----------
  function loadCfg() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); }
    catch (e) { console.error('读不到自定义故事', e); return null; }
  }
  function saveCfg(c) {
    try { localStorage.setItem(KEY, JSON.stringify(c)); return true; }
    catch (e) { console.error('存不下自定义故事', e); return false; }
  }

  // 一份空白的设定，第一次打开时用
  function blank() {
    return {
      name: '', subtitle: '', world: '', identity: '', opening: '',
      slots: '清晨 上午 午后 傍晚 夜里',
      stats: [{ name: '', init: 0 }],
      places: [{ name: '', desc: '' }, { name: '', desc: '' }],
      people: [{ name: '', role: '', persona: '', at: 0 }]
    };
  }

  // ---------- 把玩家填的设定变成一个故事 ----------
  function toTheme(c) {
    const places = c.places.filter(p => p.name.trim());
    const n = places.length;
    const out = {
      id: 'custom',
      name: c.name.trim() || '我的故事',
      subtitle: c.subtitle.trim() || '自己写的故事。',
      timeSlots: c.slots.split(/[\s,，、]+/).filter(Boolean),
      stats: c.stats.filter(s => s.name.trim()).map((s, i) => ({ id: 's' + i, name: s.name.trim(), init: Number(s.init) || 0 })),
      player: { identity: c.identity.trim() || '你是这个故事的主角。' },
      world: c.world.trim() || '一个由玩家自己设定的世界。',
      opening: (c.opening.trim() || '故事开始了。').split(/\n+/),
      start: 'p0',
      // 地点自动围成一圈摆，相邻的连起来，首尾也连上，走哪儿都能绕回来
      places: places.map((p, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(n, 1);
        const links = n > 1 ? ['p' + ((i + 1) % n)] : [];
        return {
          id: 'p' + i, name: p.name.trim(), links,
          x: n === 1 ? 50 : Math.round(50 + 42 * Math.cos(a)),
          y: n === 1 ? 50 : Math.round(50 + 44 * Math.sin(a)),
          desc: p.desc.trim() || ('到了' + p.name.trim() + '。')
        };
      }),
      people: c.people.filter(p => p.name.trim()).map((p, i) => {
        const nm = p.name.trim();
        return {
          id: 'c' + i, name: nm, role: p.role.trim() || '故事里的人', favor: 0,
          where: { default: 'p' + Math.min(Number(p.at) || 0, Math.max(n - 1, 0)) },
          persona: p.persona.trim() || '性格由你自己揣摩。',
          // 没有现成台词，给几句不出错的；连上 AI 以后就不靠这些了
          lines: {
            greet: [nm + '看见你，停下了手里的事。', nm + '抬起头：「是你啊。」'],
            chat: ['「今天倒是清静。」', '「你来得正好，我正闷着。」', '「有话就说吧。」']
          }
        };
      })
    };
    if (!out.timeSlots.length) out.timeSlots = ['白天', '夜里'];
    return out;
  }

  // 填得够不够开局：至少要有一个地点
  function problem(c) {
    if (!c.places.some(p => p.name.trim())) return '至少写一个地点。';
    return '';
  }

  // 启动时，如果玩家之前写过，就把它登记成故事
  const stored = loadCfg();
  if (stored && !problem(stored)) Kit.registerTheme(toTheme(stored));

  // ---------- 首页上那一块 ----------
  function homeHtml() {
    const c = loadCfg();
    const ok = c && !problem(c);
    return '<div class="home-item custom-item">' +
      '<div class="home-name">自定义' + (ok ? '：' + esc(c.name || '我的故事') : '') + '<span class="tag">自己写故事</span></div>' +
      '<div class="home-sub">' + (ok ? esc(c.subtitle || '自己写的故事。') : '自己写世界、身份、地点和人物，写完就能玩。接上 AI 以后，人物会照你写的性格说话。') + '</div>' +
      '<div class="home-btns">' +
        (ok && Kit.hasSave('custom') ? '<button data-act="c-continue">接着玩</button>' : '') +
        (ok ? '<button data-act="c-new">' + (Kit.hasSave('custom') ? '重新开始' : '开始') + '</button>' : '') +
        '<button data-act="c-edit">' + (c ? '改设定' : '开始写') + '</button>' +
      '</div></div>';
  }

  // ---------- 编辑页 ----------
  let draft = null;   // 正在编辑的那份

  function field(label, key, value, big, ph) {
    return '<label>' + label +
      (big ? '<textarea data-k="' + key + '" rows="4" placeholder="' + esc(ph || '') + '">' + esc(value) + '</textarea>'
           : '<input data-k="' + key + '" value="' + esc(value) + '" placeholder="' + esc(ph || '') + '">') +
      '</label>';
  }

  function renderEditor(msg) {
    const d = draft;
    const placeNames = d.places.map((p, i) => p.name.trim() || ('地点' + (i + 1)));
    const stats = d.stats.map((s, i) =>
      '<div class="ed-row">' +
        '<input data-k="stats.' + i + '.name" value="' + esc(s.name) + '" placeholder="比如 名声">' +
        '<input data-k="stats.' + i + '.init" value="' + esc(s.init) + '" inputmode="numeric" class="ed-num" placeholder="开局">' +
        '<button data-act="c-del" data-list="stats" data-i="' + i + '">删</button>' +
      '</div>').join('');
    const places = d.places.map((p, i) =>
      '<div class="ed-card">' +
        '<div class="ed-row"><input data-k="places.' + i + '.name" value="' + esc(p.name) + '" placeholder="地点名，比如 书房">' +
        '<button data-act="c-del" data-list="places" data-i="' + i + '">删</button></div>' +
        '<textarea data-k="places.' + i + '.desc" rows="2" placeholder="走到这里时看到什么">' + esc(p.desc) + '</textarea>' +
      '</div>').join('');
    // 人物在哪：用一排小按钮选，不用浏览器自带的下拉框
    const people = d.people.map((p, i) =>
      '<div class="ed-card">' +
        '<div class="ed-row"><input data-k="people.' + i + '.name" value="' + esc(p.name) + '" placeholder="名字">' +
        '<input data-k="people.' + i + '.role" value="' + esc(p.role) + '" placeholder="身份，比如 管家">' +
        '<button data-act="c-del" data-list="people" data-i="' + i + '">删</button></div>' +
        '<textarea data-k="people.' + i + '.persona" rows="3" placeholder="性格、来历、说话方式、对你的态度。写得越细，AI 演得越像">' + esc(p.persona) + '</textarea>' +
        '<div class="ed-at">平时在：' + placeNames.map((nm, j) =>
          '<button data-act="c-at" data-i="' + i + '" data-j="' + j + '" class="' + (Number(p.at) === j ? 'on' : '') + '">' + esc(nm) + '</button>').join('') + '</div>' +
      '</div>').join('');

    $('#app').innerHTML =
      '<div class="home editor">' +
        '<h1>写一个故事</h1>' +
        '<p class="home-intro">只有地点是必填的，其余能空着。人物主要靠 AI 来演，所以性格写得越细越好。</p>' +
        field('故事名', 'name', d.name, false, '比如 侯府庶女') +
        field('一句话简介', 'subtitle', d.subtitle, false, '显示在首页') +
        field('世界是什么样的', 'world', d.world, true, '时代、地方、规矩、人和人之间的关系') +
        field('你是谁', 'identity', d.identity, true, '你的身份、处境、想要什么') +
        field('开场白', 'opening', d.opening, true, '故事开头的几句话，换行就是分段') +
        field('一天分几个时辰（空格隔开）', 'slots', d.slots, false, '清晨 上午 午后 傍晚 夜里') +
        '<h3>数值</h3>' + stats +
        (d.stats.length < MAX_STATS ? '<button data-act="c-add" data-list="stats">加一项数值</button>' : '') +
        '<h3>地点</h3><p class="hint">地点会自动围成一圈，挨着的能走过去。</p>' + places +
        (d.places.length < MAX_PLACES ? '<button data-act="c-add" data-list="places">加一个地点</button>' : '') +
        '<h3>人物</h3>' + people +
        (d.people.length < MAX_PEOPLE ? '<button data-act="c-add" data-list="people">加一个人物</button>' : '') +
        '<p class="hint ed-msg">' + esc(msg || '') + '</p>' +
        '<div class="btns ed-end"><button data-act="c-save">存下并开始</button><button data-act="c-back">回首页</button></div>' +
      '</div>';
  }

  // 每次重画前，先把输入框里写的收回 draft，不然点「加一个」会把刚打的字冲掉
  function collect() {
    document.querySelectorAll('.editor [data-k]').forEach(el => {
      const path = el.dataset.k.split('.');
      let obj = draft;
      for (let i = 0; i < path.length - 1; i++) obj = obj[path[i]];
      obj[path[path.length - 1]] = el.value;
    });
  }

  // 重画时记住滚到哪了，免得一点按钮就跳回最上面
  function rerender(msg) {
    const box = $('.editor');
    const top = box ? box.scrollTop : 0;
    renderEditor(msg);
    const nb = $('.editor');
    if (nb) nb.scrollTop = top;
  }

  function handle(act, b) {
    switch (act) {
      case 'c-edit': draft = loadCfg() || blank(); renderEditor(); break;
      case 'c-continue': Kit.start('custom', false); break;
      case 'c-new':
        if (Kit.hasSave('custom') && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '再点一次，存档会清掉'; return; }
        Kit.start('custom', true); break;
      case 'c-add': {
        collect();
        const list = b.dataset.list;
        draft[list].push(list === 'stats' ? { name: '', init: 0 } : list === 'places' ? { name: '', desc: '' } : { name: '', role: '', persona: '', at: 0 });
        rerender(); break;
      }
      case 'c-del': {
        collect();
        const list = b.dataset.list, i = Number(b.dataset.i);
        draft[list].splice(i, 1);
        // 删了地点，人物的「平时在」跟着往前挪，挪不动的回到第一个
        if (list === 'places') draft.people.forEach(p => { const at = Number(p.at) || 0; if (at === i) p.at = 0; else if (at > i) p.at = at - 1; });
        if (list === 'places' && !draft.places.length) draft.places.push({ name: '', desc: '' });
        rerender(); break;
      }
      case 'c-at': collect(); draft.people[Number(b.dataset.i)].at = Number(b.dataset.j); rerender(); break;
      case 'c-save': {
        collect();
        const why = problem(draft);
        if (why) { rerender(why); return; }
        if (!saveCfg(draft)) { rerender('这个浏览器存不下，换个浏览器试试。'); return; }
        Kit.registerTheme(toTheme(draft));
        // 改过设定后，旧存档能接着玩就接着玩；没有存档就新开
        Kit.start('custom', !Kit.hasSave('custom'));
        break;
      }
      case 'c-back': {
        // 回首页前先把写了一半的存下来，下回点「改设定」还在
        collect(); saveCfg(draft);
        if (!problem(draft)) Kit.registerTheme(toTheme(draft));
        Kit.home(); break;
      }
    }
  }

  Kit.Custom = { homeHtml, handle };
})();
