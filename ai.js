// 小釉文游骨架 · 作者：小釉 · 首发：2026-12-11
// 使用约定：可免费使用、修改、分享，须署名「基于小釉文游骨架」，不可商用（见 LICENSE.txt）
// 作品指纹：XYK-20261211-9bbc8376（请勿删除。拿这串字去搜，就能认出是不是由这套骨架改出来的）
// ============================================================
// ai.js —— 怎么把游戏接上 AI
// ------------------------------------------------------------
// 这个文件只做三件事：
//   1. 记住玩家填的接口地址、Key、模型名（只存在玩家自己的浏览器里）
//   2. 把「人物设定 + 此刻情形 + 前几句对话 + 玩家这句话」拼成提示词
//   3. 发给 AI，一个字一个字地收回来（流式），交给游戏显示
//
// 能用的接口：凡是「OpenAI 兼容」的都行，比如 DeepSeek、硅基流动，
// 以及大多数国内外中转。它们的共同点是都有 /chat/completions 这个地址。
// ============================================================
(function () {
  'use strict';

  // 玩家的接口设置存在这个键下面。只在本机浏览器，不进存档，也不会发给作者。
  const KEY = 'xiaoyou-kit-ai';

  // 设置页上的几个快捷填法。模型名各家会改，以服务商自己的页面为准。
  const PRESETS = [
    { name: 'DeepSeek', base: 'https://api.deepseek.com', model: 'deepseek-chat' },
    { name: '硅基流动', base: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
    { name: '自己填', base: '', model: '' }
  ];

  // ---------- 读、写设置 ----------
  // localStorage 在隐私模式、某些 App 内页面里可能用不了，所以都包一层 try。
  function cfg() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); }
    catch (e) { console.error('读不到 AI 设置', e); return {}; }
  }
  function setCfg(c) {
    try { localStorage.setItem(KEY, JSON.stringify(c)); return true; }
    catch (e) { console.error('存不下 AI 设置', e); return false; }
  }
  // 三样都填了才算能用
  function ready() { const c = cfg(); return !!(c.base && c.key && c.model); }

  // 接口地址：玩家填到 /v1 为止也好，不带 /v1 也好，这里统一补上 /chat/completions
  function endpoint(c) { return c.base.trim().replace(/\/+$/, '') + '/chat/completions'; }

  // ---------- 发请求，流式收回 ----------
  // messages：标准的对话数组 [{role:'system'|'user'|'assistant', content:'...'}]
  // onDelta(全文)：每收到一小段就回调一次，参数是「到目前为止的全文」
  // 返回：完整的回复文字
  async function stream(messages, onDelta) {
    const c = cfg();
    if (!ready()) throw new Error('还没填好 AI 接口');

    const res = await fetch(endpoint(c), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + c.key.trim()
      },
      body: JSON.stringify({
        model: c.model.trim(),
        messages,
        stream: true,        // 流式：字是一段一段回来的，玩家不用干等
        temperature: 0.9     // 越高越有变化，越低越稳；对白类 0.8～1.0 比较合适
      })
    });

    // 接口报错（Key 不对、余额不足、模型名写错……）：把对方的原话截一段给玩家看
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.text()).slice(0, 160); } catch (e) { /* 读不到就算了 */ }
      throw new Error('接口返回 ' + res.status + (detail ? '：' + detail : ''));
    }

    // 流式返回的格式是一行一行的「data: {...}」，最后一行是「data: [DONE]」
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut;
      while ((cut = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, cut).trim();
        buffer = buffer.slice(cut + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const json = JSON.parse(data);
          // 只取正文。有的模型还会回「思考过程」（reasoning_content），这里不显示
          const piece = json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content;
          if (piece) { full += piece; if (onDelta) onDelta(full); }
        } catch (e) {
          console.warn('有一段返回解析不了，跳过', data);
        }
      }
    }
    return full;
  }

  // ---------- 拼提示词 ----------
  // 想让人物说话更像样，主要改的就是这里。
  // theme：当前主题；person：说话的人物；state：存档里的状态；memory：和这人最近几句对话；text：玩家这句
  function buildMessages({ theme, person, state, memory, text }) {
    const place = theme.places.find(p => p.id === state.place);
    const favor = state.rel[person.id] ? state.rel[person.id].favor : 0;
    const when = theme.dayLabel(state.day) + '，' + theme.timeSlots[state.slot];

    const system = [
      '你在为一部文字游戏写人物的言行。',
      '【世界】' + theme.world,
      '【你演的人】' + person.name + '，' + person.role + '。' + person.persona,
      '【玩家是谁】' + theme.player.identity,
      '【此刻】' + when + '，在' + (place ? place.name : '某处') + '。' +
        person.name + '对玩家的好感是 ' + favor + '（从 -100 到 100）。',
      '【怎么写】只写' + person.name + '这一回的反应：先一两句神态动作，再写说的话，一共 60 到 150 字。' +
        '不要替玩家说话，不要写玩家心里想什么。说话要合身份、合这个世界。好感低就冷淡，好感高才亲近，不要一上来就热络。',
      // 好感怎么变，由 AI 自己判断后标出来，游戏只读这个标记，不去猜它写了什么
      '【最后一行】正文写完后另起一行，写出这番对话后' + person.name + '对玩家好感的变化，' +
        '格式固定为：【好感:+2】。范围 -5 到 +5，没变化就写【好感:0】。这一行玩家看不到。'
    ].join('\n');

    return [{ role: 'system', content: system }, ...memory, { role: 'user', content: text }];
  }

  // 从 AI 回复的最后一行取出好感变化，并把那一行从正文里去掉
  function parseReply(full) {
    const m = full.match(/【好感[:：]\s*([+-]?\d+)\s*】\s*$/);
    let delta = m ? parseInt(m[1], 10) : 0;
    delta = Math.max(-5, Math.min(5, delta || 0));   // 防 AI 写出离谱的数
    const reply = full.replace(/\n?【好感[:：][^】]*】?\s*$/, '').trim();
    return { reply, delta };
  }

  // 流式显示时，结尾那行标记还没写完，先藏起来，免得玩家看到半截「【好感」
  function visible(partial) {
    return partial.replace(/\n?【好感[:：]?[^】]*】?\s*$/, '').replace(/\n?【$/, '');
  }

  // 游戏里调用的入口：和某个人说一句话
  function talk(opts) {
    return stream(buildMessages(opts), full => opts.onDelta && opts.onDelta(visible(full)));
  }

  // 设置页的「测试连接」：随便问一句，能回来就算通
  async function test() {
    const out = await stream([{ role: 'user', content: '只回复两个字：连上了' }]);
    return out.trim();
  }

  window.XiaoyouAI = { PRESETS, cfg, setCfg, ready, stream, buildMessages, parseReply, visible, talk, test };
})();
