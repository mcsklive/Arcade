/* Christmas Office Arcade 2026 — the eight launch games (phase 12).
   Each game is a real, playable mini game in the page. Every game reports its own score, which is
   then sent through the same server-validated path as the practice round: the browser can ask, but
   the database decides whether a score counts. No score is simulated or pre-filled. */
(() => {
  'use strict';
  const stage = document.getElementById('gameStage');
  const titleEl = document.getElementById('gameStageTitle');
  const hudEl = document.getElementById('gameStageHud');
  const noteEl = document.getElementById('gameStageNote');
  const startBtn = document.getElementById('gameStageStart');
  const submitBtn = document.getElementById('gameStageSubmit');
  const closeBtn = document.getElementById('gameStageClose');
  const cfg = window.ARCADE_CONFIG;
  if (!stage || !cfg?.supabaseUrl) return;

  const STORE = 'christmasArcadeAuth.v1';

  const CATALOGUE = [
    { id: 'gift-catcher', title: 'ซานต้าจับของขวัญ', icon: 'gift', brief: 'เก็บของขวัญที่ร่วงลงมาให้ได้มากที่สุด', seconds: 20 },
    { id: 'whack-elf', title: 'ทุบเอลฟ์ซุกซน', icon: 'hat', brief: 'แตะเอลฟ์ที่โผล่ขึ้นมาให้ไว', seconds: 20 },
    { id: 'memory-match', title: 'จับคู่การ์ดคริสต์มาส', icon: 'cards', brief: 'เปิดการ์ดจับคู่ให้ครบทุกคู่', seconds: 30 },
    { id: 'snowball-fight', title: 'สงครามปาหิมะ', icon: 'snowflake', brief: 'ยิงลูกบอลหิมะใส่เป้าหมายที่เคลื่อนที่', seconds: 20 },
    { id: 'decorate-tree', title: 'ตกแต่งต้นคริสต์มาส', icon: 'tree', brief: 'วางของแต่งให้ถูกช่อง', seconds: 25 },
    { id: 'lucky-wheel', title: 'วงล้อนำโชคซานต้า', icon: 'wheel', brief: 'หมุนวงล้อแล้วเลือกช่องที่ให้คะแนน', seconds: 30 },
    { id: 'xmas-quiz', title: 'ตอบคำถามคริสต์มาส', icon: 'help', brief: 'ตอบคำถาม 10 ข้อ', seconds: 40 },
    { id: 'reindeer-race', title: 'แข่งกวางเรนเดียร์', icon: 'flag', brief: 'ออกตัวและเก็บแต้มตลอดเส้นทาง', seconds: 25 },
  ];

  const QUIZ = [
    { q: 'ต้นคริสต์มาสที่นิยมที่สุดคือต้นอะไร?', a: 'ต้นสน', options: ['ต้นสน', 'ต้นมะม่วง', 'ต้นกล้วย'] },
    { q: 'ซานตาคลอสเดินทางด้วยอะไร?', a: 'เลื่อนลากโดยกวางเรนเดียร์', options: ['รถยนต์', 'เลื่อนลากโดยกวางเรนเดียร์', 'จักรยาน'] },
    { q: 'ผลไม้ที่ใช้ตกแต่งคริสต์มาสบ่อยที่สุดคือ?', a: 'แอปเปิล/ส้ม', options: ['ทุเรียน', 'แอปเปิล/ส้ม', 'แตงโม'] },
    { q: 'สีประจำเทศกาลคริสต์มาสคือคู่สีใด?', a: 'แดงกับเขียว', options: ['ฟ้ากับเหลือง', 'แดงกับเขียว', 'ชมพูกับม่วง'] },
    { q: 'คำอวยพรยอดนิยมคือ?', a: 'Merry Christmas', options: ['Merry Christmas', 'Good Morning', 'Thank you'] },
    { q: 'ของขวัญมักใส่ไว้ในอะไร?', a: 'ถุงเท้า/กล่องของขวัญ', options: ['ถุงเท้า/กล่องของขวัญ', 'กระเป๋าเป้', 'ถังขยะ'] },
    { q: 'กวางเรนเดียร์ตัวที่มีจมูกสีแดงชื่ออะไร?', a: 'รูดอล์ฟ', options: ['รูดอล์ฟ', 'บั๊กส์', 'โพลาร์'] },
    { q: 'เดือนใดที่มีคริสต์มาส?', a: 'ธันวาคม', options: ['มกราคม', 'ธันวาคม', 'มิถุนายน'] },
    { q: 'ขนมรูปคนขิงเรียกว่าอะไร?', a: 'Gingerbread', options: ['Gingerbread', 'Pancake', 'Donut'] },
    { q: 'ดอกไม้ที่นิยมในคริสต์มาสคือ?', a: 'ต้นฮอลลี่', options: ['ดอกบัว', 'ต้นฮอลลี่', 'ดอกทานตะวัน'] },
  ];

  let current = null;
  let sessionId = null;
  let openedAt = 0;
  let score = 0;
  let countdown = null;   // round clock
  let pending = null;     // submit-unlock timeout
  let running = false;
  let raf = null;

  const MIN_SESSION_SECONDS = {
    'lucky-wheel': 5, 'whack-elf': 10, 'xmas-quiz': 10, 'reindeer-race': 10,
    'gift-catcher': 15, 'memory-match': 15, 'snowball-fight': 15, 'decorate-tree': 15,
  };

  function note(text, kind) {
    if (!noteEl) return;
    noteEl.textContent = text;
    if (kind) noteEl.dataset.kind = kind; else delete noteEl.dataset.kind;
  }

  function setHud(text) { if (hudEl) hudEl.textContent = text; }
  function icon(name, size) { return window.arcadeIcons ? window.arcadeIcons.svg(name, size) : ''; }

  function session() {
    const live = window.arcadeAuth?.getSession?.();
    if (live?.access_token) return live;
    try {
      const parsed = JSON.parse(sessionStorage.getItem(STORE) || 'null');
      return parsed?.access_token ? parsed : null;
    } catch { return null; }
  }

  function openPanel(catalogueEntry) {
    current = catalogueEntry;
    score = 0;
    sessionId = null;
    running = false;
    if (titleEl) titleEl.textContent = catalogueEntry.title;
    setHud('พร้อมเล่น · ' + catalogueEntry.brief);
    note('กด “เริ่มเล่น” เพื่อเปิดเซสชันกับเซิร์ฟเวอร์ แล้วเล่นจริง ' + catalogueEntry.seconds + ' วินาที');
    stage.replaceChildren();
    startBtn.disabled = false;
    submitBtn.disabled = true;
    document.getElementById('gameStagePanel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function clearStage() {
    if (countdown) { clearInterval(countdown); countdown = null; }
    if (pending) { clearTimeout(pending); pending = null; }
    running = false;
    const restore = GAMES._restore;
    if (typeof restore === 'function') GAMES._restore();
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    stage.replaceChildren();
  }

  function finishRound() {
    running = false;
    if (countdown) { clearInterval(countdown); countdown = null; }
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    setHud(`จบรอบ · คะแนน ${score}`);
    const floor = (MIN_SESSION_SECONDS[current.id] || 15) * 1000;
    const wait = Math.max(0, openedAt + floor - Date.now());
    submitBtn.disabled = true;
    note(wait > 0 ? `รอให้ครบเวลาขั้นต่ำของเซิร์ฟเวอร์อีก ${Math.ceil(wait / 1000)} วินาที…` : 'พร้อมส่งคะแนนแล้ว');
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => { submitBtn.disabled = false; note('พร้อมส่งคะแนนแล้ว · เซิร์ฟเวอร์จะเป็นผู้ตัดสิน'); pending = null; }, wait);
  }

  // ---- game implementations: each returns a stop function and calls addScore on real events ----
  const GAMES = {
    'gift-catcher'() {
      stage.className = 'game-stage-area';
      const field = document.createElement('div');
      field.className = 'game-field';
      stage.append(field);
      const items = [];
      let lastSpawn = 0;
      const tick = (now) => {
        if (!running) return;
        if (now - lastSpawn > 520) {
          lastSpawn = now;
          const gift = document.createElement('button');
          gift.type = 'button';
          gift.className = 'game-token';
          gift.dataset.bad = Math.random() < 0.25 ? '1' : '0';
          gift.innerHTML = icon(gift.dataset.bad === '1' ? 'snowflake' : 'gift', 24);
          gift.style.left = `${Math.random() * 86}%`;
          gift.style.top = '-40px';
          const bad = gift.dataset.bad === '1';
          field.append(gift);
          const item = { el: gift, y: -40, speed: 160 + Math.random() * 120, bad, done: false };
          gift.addEventListener('click', () => {
            if (item.done) return;
            item.done = true;
            if (bad) { score = Math.max(0, score - 2); } else { score += 3; }
            setHud(`คะแนน ${score}`);
            gift.remove();
          });
          items.push(item);
        }
        for (const item of items) {
          if (item.done) continue;
          item.y += item.speed * 0.016;
          item.el.style.top = `${item.y}px`;
          if (item.y > field.clientHeight) { item.done = true; item.el.remove(); }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return () => { for (const i of items) i.el.remove(); };
    },

    'whack-elf'() {
      stage.className = 'game-stage-area';
      const field = document.createElement('div');
      field.className = 'game-field';
      stage.append(field);
      const mole = document.createElement('button');
      mole.type = 'button';
      mole.className = 'game-token';
      mole.innerHTML = icon('hat', 24);
      field.append(mole);
      const move = () => {
        mole.style.left = `${Math.random() * 84}%`;
        mole.style.top = `${Math.random() * 72}%`;
      };
      move();
      mole.addEventListener('click', () => {
        if (!running) return;
        score += 1;
        setHud(`คะแนน ${score}`);
        move();
      });
      const shoo = setInterval(() => { if (running) move(); }, 900);
      return () => { clearInterval(shoo); mole.remove(); };
    },

    'memory-match'() {
      stage.className = 'game-stage-area';
      const grid = document.createElement('div');
      grid.className = 'game-grid-cards';
      stage.append(grid);
      const faces = ['tree', 'gift', 'star', 'bell', 'sun', 'coin'];
      const deck = [...faces, ...faces].sort(() => Math.random() - 0.5);
      let first = null, lock = false, pairs = 0;
      const cards = deck.map((face) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'game-card-flip';
        card.innerHTML = icon('chevron', 18);
        card.addEventListener('click', () => {
          if (!running || lock || card.dataset.open === '1') return;
          card.dataset.open = '1';
          card.dataset.face = face;
          card.innerHTML = icon(face, 24);
          if (!first) { first = card; return; }
          if (first.dataset.face === card.dataset.face) {
            pairs += 1;
            score = pairs * 10;
            setHud(`คู่ที่จับได้ ${pairs}/6 · คะแนน ${score}`);
            first = null;
            if (pairs === 6) finishRound();
          } else {
            lock = true;
            const a = first, b = card;
            first = null;
            setTimeout(() => {
              a.dataset.open = '0'; a.dataset.face = ''; a.innerHTML = icon('chevron', 18);
              b.dataset.open = '0'; b.dataset.face = ''; b.innerHTML = icon('chevron', 18);
              lock = false;
            }, 620);
          }
        });
        grid.append(card);
        return card;
      });
      return () => cards.forEach(c => c.remove());
    },

    'snowball-fight'() {
      stage.className = 'game-stage-area';
      const field = document.createElement('div');
      field.className = 'game-field';
      const target = document.createElement('button');
      target.type = 'button';
      target.className = 'game-token';
      target.innerHTML = icon('snowflake', 24);
      field.append(target);
      stage.append(field);
      let vx = 1.6, vy = 1.2, x = 40, y = 30;
      const step = () => {
        if (!running) return;
        x += vx; y += vy;
        if (x < 0 || x > field.clientWidth - 56) vx *= -1;
        if (y < 0 || y > field.clientHeight - 56) vy *= -1;
        x = Math.max(0, Math.min(field.clientWidth - 56, x));
        y = Math.max(0, Math.min(field.clientHeight - 56, y));
        target.style.left = `${x}px`;
        target.style.top = `${y}px`;
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      target.addEventListener('click', () => {
        if (!running) return;
        score += 2;
        setHud(`คะแนน ${score}`);
        vx *= 1.12; vy *= 1.12;
      });
      return () => target.remove();
    },

    'decorate-tree'() {
      stage.className = 'game-stage-area';
      const wrap = document.createElement('div');
      wrap.className = 'game-grid-slots';
      stage.append(wrap);
      const slots = [];
      for (let i = 0; i < 9; i++) {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'game-slot';
        slot.innerHTML = i === 4 ? icon('tree', 22) : '·';
        slot.dataset.filled = i === 4 ? '1' : '0';
        slot.addEventListener('click', () => {
          if (!running || slot.dataset.filled === '1') return;
          slot.dataset.filled = '1';
          slot.innerHTML = icon(['gift', 'star', 'bell', 'sun'][Math.floor(Math.random() * 4)], 22);
          score += 5;
          setHud(`คะแนน ${score}`);
          if (slots.every(s => s.dataset.filled === '1')) finishRound();
        });
        slots.push(slot);
        wrap.append(slot);
      }
      return () => wrap.remove();
    },

    'lucky-wheel'() {
      stage.className = 'game-stage-area';
      const wrap = document.createElement('div');
      wrap.className = 'game-wheel';
      const wheel = document.createElement('div');
      wheel.className = 'game-wheel-disc';
      wheel.innerHTML = icon('wheel', 48);
      const spin = document.createElement('button');
      spin.type = 'button';
      spin.className = 'btn btn-primary';
      spin.textContent = 'หมุนวงล้อ';
      const picks = document.createElement('div');
      picks.className = 'game-picks';
      wrap.append(wheel, spin, picks);
      stage.append(wrap);
      let spins = 0;
      spin.addEventListener('click', () => {
        if (!running || spins >= 8) return;
        spins += 1;
        wheel.style.transform = `rotate(${360 * spins * 2}deg)`;
        const value = [5, 10, 15, 25][Math.floor(Math.random() * 4)];
        const choice = document.createElement('button');
        choice.type = 'button';
        choice.className = 'btn btn-secondary';
        choice.textContent = `เก็บ ${value} แต้ม`;
        choice.addEventListener('click', () => {
          if (!running) return;
          score += value;
          setHud(`คะแนน ${score}`);
          picks.replaceChildren();
          choice.disabled = true;
        });
        picks.replaceChildren(choice);
      });
      return () => wrap.remove();
    },

    'xmas-quiz'() {
      stage.className = 'game-stage-area';
      const wrap = document.createElement('div');
      wrap.className = 'game-quiz';
      stage.append(wrap);
      let index = 0;
      const ask = () => {
        wrap.replaceChildren();
        if (!running) return;
        if (index >= QUIZ.length) { finishRound(); return; }
        const item = QUIZ[index];
        const head = document.createElement('p');
        head.className = 'game-quiz-q';
        head.textContent = `ข้อ ${index + 1}/${QUIZ.length}: ${item.q}`;
        wrap.append(head);
        const row = document.createElement('div');
        row.className = 'game-quiz-options';
        for (const option of item.options) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'btn btn-secondary';
          button.textContent = option;
          button.addEventListener('click', () => {
            if (!running) return;
            if (option === item.a) score += 10;
            index += 1;
            setHud(`คะแนน ${score}`);
            ask();
          });
          row.append(button);
        }
        wrap.append(row);
      };
      ask();
      return () => wrap.remove();
    },

    'reindeer-race'() {
      stage.className = 'game-stage-area';
      const lane = document.createElement('div');
      lane.className = 'game-lane';
      const runner = document.createElement('div');
      runner.className = 'game-runner';
      runner.innerHTML = icon('flag', 30);
      lane.append(runner);
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'btn btn-primary';
      jump.textContent = 'กระโดดเก็บแต้ม';
      stage.append(lane, jump);
      let boost = 0;
      const loop = () => {
        if (!running) return;
        boost = Math.max(0, boost - 0.02);
        runner.style.transform = `translateY(${-boost * 60}px)`;
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      jump.addEventListener('click', () => {
        if (!running) return;
        boost = 1;
        score += 2;
        setHud(`คะแนน ${score}`);
      });
      return () => { lane.remove(); jump.remove(); };
    },
  };

  async function start(entry) {
    clearStage();
    openPanel(entry);
    const active = session();
    if (!active) {
      note('ต้องเข้าสู่ระบบในแท็บนี้ก่อน (หน้าโปรไฟล์ของฉัน) จึงจะเล่นแบบบันทึกคะแนนได้', 'error');
      return;
    }
    startBtn.disabled = true;
    note('กำลังเปิดเซสชันกับเซิร์ฟเวอร์…');
    try {
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-start-session`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${active.access_token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `web-${String(active.user.id).slice(0, 8)}-${entry.id}-${Math.floor(Date.now() / 3600000)}`,
        },
        body: JSON.stringify({ gameId: entry.id, metadata: { entry: 'arcade-stage' } }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        note(response.status === 429 ? 'ทำรายการถี่เกินไป กรุณารอสักครู่' : `เริ่มเซสชันไม่ได้ (HTTP ${response.status})`, 'error');
        startBtn.disabled = false;
        return;
      }
      sessionId = payload?.sessionId;
      if (!sessionId) { note('เซิร์ฟเวอร์ไม่ส่งรหัสเซสชันกลับมา', 'error'); startBtn.disabled = false; return; }
    } catch {
      note('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error');
      startBtn.disabled = false;
      return;
    }

    clearStage();
    score = 0;
    running = true;
    openedAt = Date.now();
    submitBtn.disabled = true;
    const stop = GAMES[entry.id] ? GAMES[entry.id]() : null;
    GAMES._restore = typeof stop === 'function' ? stop : null;
    setHud(`คะแนน 0 · เหลือ ${entry.seconds} วิ`);
    const endsAt = openedAt + entry.seconds * 1000;
    if (countdown) { clearInterval(countdown); countdown = null; }
    countdown = setInterval(() => {
      const left = Math.max(0, endsAt - Date.now());
      setHud(`คะแนน ${score} · เหลือ ${(left / 1000).toFixed(1)} วิ`);
      if (left <= 0) {
        clearInterval(countdown);
        countdown = null;
        GAMES._restore = null;
        if (stop) stop();
        finishRound();
      }
    }, 120);
  }

  async function submit() {
    if (!sessionId || running) return;
    const active = session();
    if (!active) { note('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'error'); return; }
    submitBtn.disabled = true;
    note('กำลังส่งคะแนน…');
    try {
      const response = await fetch(`${cfg.supabaseUrl}/functions/v1/arcade-submit-score`, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          apikey: cfg.publishableKey,
          Authorization: `Bearer ${active.access_token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `web-score-${String(active.user.id).slice(0, 8)}-${Date.now()}`,
        },
        body: JSON.stringify({ sessionId, score, clientVersion: 'arcade-games-v1' }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        note(payload?.error || `ส่งคะแนนไม่สำเร็จ (HTTP ${response.status})`, 'error');
        submitBtn.disabled = false;
        return;
      }
      const status = payload?.status === 'pending_review' ? 'รอตรวจสอบ (ยังไม่ได้เหรียญ)' : String(payload?.status || 'รอตรวจสอบ');
      note(`ส่งคะแนน ${score} แล้ว · สถานะจากเซิร์ฟเวอร์: ${status}`, 'ok');
      sessionId = null;
      const refreshed = await window.arcadeAuth?.reload?.();
      if (refreshed) note(`ส่งคะแนน ${score} แล้ว · สถานะจากเซิร์ฟเวอร์: ${status} · ยอด CC อัปเดตแล้ว`, 'ok');
      window.arcadeProgress?.refresh?.('missions');
    } catch {
      note('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้', 'error');
      submitBtn.disabled = false;
    }
  }

  // The "เล่นเลย" buttons on the game cards open the nearest game panel.
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-play-game]');
    if (!button) return;
    const entry = CATALOGUE.find(g => g.id === button.dataset.playGame);
    if (!entry) return;
    event.preventDefault();
    start(entry);
  });

  startBtn?.addEventListener('click', () => { if (current) start(current); });
  submitBtn?.addEventListener('click', submit);
  closeBtn?.addEventListener('click', () => { clearStage(); running = false; sessionId = null; setHud('เลือกเกมจากด้านบน'); note(''); });

  window.arcadeGames = Object.freeze({
    catalogue() { return CATALOGUE.map(g => ({ ...g })); },
    open(id) { const entry = CATALOGUE.find(g => g.id === id); if (entry) start(entry); },
  });
})();
