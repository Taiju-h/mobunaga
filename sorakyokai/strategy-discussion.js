if (roomId) {
  const panel = $('#discussion');
  const controls = $('#roomControls');
  const joinDialog = $('#joinDialog');
  let joined = false;
  const profileForm = $('#profileForm');
  const pieceForm = $('#pieceForm');
  const chatLog = $('#chatLog');
  const chatNotice = $('#chatNotice');
  const menuRow = $('#menuRow');
  const chatOpen = $('#chatOpen');
  const unreadTabs = new Set();
  let chatMode = 'closed';
  const mobileChat = matchMedia('(max-width:850px)');
  let latestNotice = null;
  const status = $('#roomStatus');
  const endpoint = '../api/strategy-discussion.php?room=' + roomId;
  const roomStoragePrefix = 'strategy-discussion:';
  const storageKey = roomStoragePrefix + roomId;
  const deleteStorageKey = 'strategy-message-keys:' + roomId;
  const adminEndpoint = new URL('/admin/strategy-discussion.php', location.origin);
  adminEndpoint.searchParams.set('room', roomId);
  let adminCsrf = null;
  let deleteKeys = {};
  try { deleteKeys = JSON.parse(localStorage.getItem(deleteStorageKey)) || {}; } catch {}
  function saveDeleteKeys() {
    try { localStorage.setItem(deleteStorageKey, JSON.stringify(deleteKeys)); } catch {}
  }
  async function sendMessage(fields) {
    const id = crypto.randomUUID();
    const deleteKey = (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '');
    deleteKeys[id] = deleteKey;
    saveDeleteKeys();
    return request({action:'message', id, ...profile, ...fields, deleteKey});
  }
  const sharedProfileKey = 'shinsen-strategy-profile-v1';
  const avatars = new Map();
  const legacyIcons = new Set(['⛩️', '🐦‍⬛', '🐯', '🦊', '🌙', '⚑']);
  const avatarGrid = $('#avatarGrid');
  const avatarSelection = $('#avatarSelection');
  const avatarSearch = $('#avatarSearch');
  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}
  function readSharedProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(sharedProfileKey));
      if (saved?.name && saved?.icon) return saved;
      if (preferences.profile?.name && preferences.profile?.icon) return preferences.profile;
      let lastProfile;
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index);
        if (!key?.startsWith(roomStoragePrefix)) continue;
        try {
          const {profile: previous} = JSON.parse(localStorage.getItem(key)) || {};
          if (previous?.name && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(previous.icon || '')) return previous;
          if (!lastProfile && previous?.name) lastProfile = previous;
        } catch {}
      }
      return lastProfile;
    } catch {
      return preferences.profile;
    }
  }

  const savedProfile = readSharedProfile();
  let profile = savedProfile && { ...savedProfile, author: preferences.profile?.author };
  const seen = new Set(preferences.seen || []);
  let data = { revision: -1, pieces: [], messages: [], plans: [], drawings: [] };
  const layerStorageKey = 'strategy-layer:' + roomId;
  const layerId = sessionStorage.getItem(layerStorageKey) || crypto.randomUUID();
  sessionStorage.setItem(layerStorageKey, layerId);
  const planTabs = $('#planTabs');
  const planForm = $('#planForm');
  const planStatus = $('#planStatus');
  const pendingDrawings = new Map();
  let drawingTimer;
  let drawingRequest = Promise.resolve();
  let point = null;
  let selectedAuthor = null;
  let selectionMode = null;
  let currentPiece = null;

  function savePreferences() {
    try { localStorage.setItem(storageKey, JSON.stringify({ profile, seen: [...seen] })); } catch {}
  }

  function saveSharedProfile() {
    try {
      localStorage.setItem(sharedProfileKey, JSON.stringify({name:profile.name, icon:profile.icon}));
    } catch {}
  }

  function displayProfile() {
    controls.hidden = !joined;
    if (profile) {
      $('#chatName').value = profile.name;
      $('#chatIcon').value = avatars.has(profile.icon) ? profile.icon : '';
    }
    if (avatars.size) renderAvatarChoices();
  }

  function positionKey(item) {
    return item.mapId + '/' + Number(item.x).toFixed(2) + '/' + Number(item.y).toFixed(2);
  }

  function pieceFacing(piece, pieces) {
    const enemy = piece.side === 'enemy';
    const candidates = pieces.filter(other => enemy ? other.side === 'ally' : other.side === 'enemy');
    let target = null;
    let distance = Infinity;
    for (const other of candidates) {
      const current = Math.hypot(other.x - piece.x, other.y - piece.y);
      if (current > 0 && current < distance) {
        target = other;
        distance = current;
      }
    }
    return target ? Math.atan2(target.y - piece.y, target.x - piece.x) : enemy ? Math.PI : 0;
  }

  function renderMarkers() {
    const markers = $('#roomMarkers');
    markers.replaceChildren();
    const mapId = displayedMapId();
    function marker(item, css, text, label, onClick) {
      const button = document.createElement('button');
      button.className = 'map-marker ' + css;
      button.style.left = item.x / 12 + '%';
      button.style.top = item.y / 8 + '%';
      button.textContent = text;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.onclick = onClick;
      markers.append(button);
      return button;
    }
    const pieces = data.pieces.filter(item => item.mapId === mapId);
    const sideNames = {ally:'味方',enemy:'敵',friendly:'友軍'};
    const countFormat = new Intl.NumberFormat('ja-JP');
    for (const piece of pieces) {
      const name = piece.label || sideNames[piece.side];
      const count = countFormat.format(piece.count) + '兵';
      const condition = piece.condition === '未評価' ? '' : piece.condition;
      const label = [sideNames[piece.side], piece.label, count, condition].filter(Boolean).join(' ');
      const button = marker(piece, 'piece ' + piece.side, '', label, () => {
        if (profile) editPiece(piece);
      });
      const emblem = document.createElement('span');
      emblem.className = 'piece-emblem';
      emblem.setAttribute('aria-hidden', 'true');
      emblem.style.setProperty('--piece-facing', pieceFacing(piece, pieces) + 'rad');
      emblem.append(document.createElement('span'));
      const caption = document.createElement('span');
      caption.className = 'piece-caption';
      const nameLine = document.createElement('span');
      nameLine.textContent = name;
      const countLine = document.createElement('strong');
      countLine.textContent = count;
      caption.append(nameLine, countLine);
      if (condition) {
        const line = document.createElement('span');
        line.textContent = condition;
        caption.append(line);
      }
      button.append(emblem, caption);
    }
    const threads = new Map();
    for (const message of data.messages.filter(item => item.mapId === mapId)) {
      const key = positionKey(message);
      if (!threads.has(key)) threads.set(key, new Map());
      const authors = threads.get(key);
      if (!authors.has(message.author)) authors.set(message.author, []);
      authors.get(message.author).push(message);
    }
    for (const authors of threads.values()) {
      let offset = 8;
      for (const messages of authors.values()) {
        const last = messages.at(-1);
        const unread = messages.filter(message => !seen.has(message.id) && message.author !== profile?.author).length;
        const selected = point && positionKey(point) === positionKey(last) && selectedAuthor === last.author;
        const label = last.name + ' ' + messages.length + '件 / 未読 ' + unread + '件';
        const button = marker(last, 'thread' + (unread ? ' unread' : '') + (selected ? ' selected' : ''),
          String(messages.length) + (unread ? ' •' : ' ✓'), label, () => openPoint(last, last.author));
        button.style.transform = 'translate(' + offset + 'px,-110%)';
        button.prepend(avatarNode(last.icon));
        offset += button.offsetWidth + 3;
      }
    }
  }

  function displayNotice(message) {
    latestNotice = message;
    menuRow.hidden = Boolean(message);
    chatNotice.hidden = !message;
    if (message) chatNotice.textContent = message.name + '　' + message.text.replace(/\s+/g, ' ');
  }

  function setChatMode(mode) {
    if (!mobileChat.matches && mode === 'closed') mode = 'compact';
    chatMode = mode;
    document.body.classList.toggle('chat-visible', mode !== 'closed');
    const fullscreen = mobileChat.matches && mode === 'expanded';
    document.body.classList.toggle('chat-large', fullscreen);
    document.querySelector('body > header').inert = fullscreen;
    viewport.inert = fullscreen;
    panel.hidden = mode === 'closed';
    panel.classList.toggle('expanded', mode === 'expanded');
    chatOpen.setAttribute('aria-expanded', String(mode !== 'closed'));
    $('#chatExpand').setAttribute('aria-pressed', String(mode === 'expanded'));
    $('#chatExpand').textContent = mode === 'expanded' ? '地図に戻る' : '大きくする';
    if (mode !== 'closed') {
      displayNotice(null);
      $('#mapMenu').open = false;
      renderChat();
      chatLog.scrollTop = chatLog.scrollHeight;
    }
  }

  mobileChat.addEventListener('change', () => {
    if (joined && !mobileChat.matches) setChatMode('compact');
  });

  chatOpen.onclick = () => setChatMode(chatMode === 'closed' ? 'compact' : 'closed');
  $('#chatExpand').onclick = () => setChatMode(chatMode === 'expanded' ? 'compact' : 'expanded');
  $('#chatClose').onclick = () => { setChatMode('closed'); chatOpen.focus(); };
  chatNotice.onclick = () => {
    const message = latestNotice;
    if (!message) return;
    if (message.mapId) openPoint(message, null);
    else {
      point = null;
      selectedAuthor = null;
      setChatMode('compact');
      renderMarkers();
    }
    $('#chatText').focus({preventScroll:true});
  };

  function renderChat() {
    const previousScroll = chatLog.scrollTop;
    const atBottom = chatLog.scrollHeight - chatLog.scrollTop - chatLog.clientHeight < 40;
    const messages = point ? data.messages.filter(message => positionKey(message) === positionKey(point) &&
      (!selectedAuthor || message.author === selectedAuthor)) : data.messages;
    $('#chatScope').textContent = point ? '地点チャット' + (selectedAuthor ? ' ・ ' + (messages.at(-1)?.name || '') : '') : '全体チャット';
    chatLog.replaceChildren();
    $('#allChat').hidden = !point;
    const visible = messages;
    for (const message of visible) {
      const article = document.createElement('article');
      const author = document.createElement('strong');
      author.append(avatarNode(message.icon), document.createTextNode(message.name));
      const body = document.createElement('div');
      body.textContent = message.text;
      article.append(author, body);
      if (message.planId) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = '作戦案のタブを開く';
        button.onclick = () => selectPlan(message.planId);
        article.append(button);
      } else if (message.mapId && !point) {
        const button = document.createElement('button');
        button.textContent = '地図の地点を表示';
        button.onclick = () => openPoint(message, null);
        article.append(button);
      }
      const key = deleteKeys[message.id];
      const ownsMessage = message.author === profile?.author;
      const canRetract = ownsMessage && /^[a-f0-9]{64}$/.test(key || '');
      if (canRetract || adminCsrf) {
        const retract = document.createElement('button');
        retract.type = 'button';
        retract.textContent = '削除する';
        retract.className = 'retract-message';
        retract.onclick = async () => {
          if (!confirm(message.name + 'さんのこの投稿を取り消しますか？')) return;
          retract.disabled = true;
          const removed = canRetract
            ? await request({action:'retract', id:message.id, deleteKey:key})
            : await retractAsAdmin(message.id);
          if (removed) {
            delete deleteKeys[message.id];
            saveDeleteKeys();
          } else {
            retract.disabled = false;
          }
        };
        article.append(retract);
      } else if (ownsMessage) {
        const manage = document.createElement('a');
        manage.href = adminEndpoint.href + '#message-' + message.id;
        manage.target = '_blank';
        manage.rel = 'noopener noreferrer';
        manage.className = 'legacy-manage';
        manage.textContent = '過去の投稿を管理';
        article.append(manage);
      }
      chatLog.append(article);
    }
    chatLog.scrollTop = atBottom ? chatLog.scrollHeight : previousScroll;
  }

  function openPoint(item, author) {
    point = { mapId: item.mapId, x: Number(item.x).toFixed(2), y: Number(item.y).toFixed(2) };
    selectedAuthor = author;
    if (displayedMapId() !== point.mapId) {
      if (!data.plans.some(plan => plan.id === point.mapId)) {
        const target = point;
        if (activePlan) selectPlan('');
        point = target;
        selectedAuthor = author;
        switchMap(target.mapId);
      } else selectPlan(point.mapId);
    }
    for (const message of data.messages) {
      if (positionKey(message) === positionKey(point) && (!author || message.author === author)) seen.add(message.id);
    }
    savePreferences();
    renderChat();
    renderMarkers();
    if (chatMode === 'closed') setChatMode('compact');
  }

  async function checkChatAdmin() {
    try {
      const url = new URL(adminEndpoint);
      url.searchParams.set('session', '1');
      const response = await fetch(url, {cache:'no-store'});
      const result = response.ok ? await response.json() : {};
      adminCsrf = typeof result.csrf === 'string' ? result.csrf : null;
    } catch {
      adminCsrf = null;
    }
    renderChat();
  }

  window.addEventListener('focus', () => { if (joined && !adminCsrf) checkChatAdmin(); });

  async function retractAsAdmin(id) {
    try {
      const response = await fetch(adminEndpoint, {method:'POST',
        body:new URLSearchParams({csrf:adminCsrf, message_id:id})});
      if (!response.ok || new URL(response.url).pathname !== adminEndpoint.pathname) throw new Error('管理画面でログインし直してください。');
      if (!await request() || data.messages.some(message => message.id === id)) throw new Error('取り消しを確認できませんでした。');
      return true;
    } catch (error) {
      status.textContent = error.message;
      return false;
    }
  }

  async function request(change) {
    try {
      const response = await fetch(change ? endpoint : endpoint + '&since=' + data.revision, change ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change)
      } : { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (!selectionMode) status.textContent = '';
      if (result.revision > data.revision) {
        const priorDrawings = JSON.stringify(window.getPlanDrawings(activePlan?.id));
        const next = {...result, plans:result.plans || [], drawings:result.drawings || []};
        if (joined && data.revision >= 0) noteUpdates(next, change);
        data = next;
        renderPlanTabs();
        renderChat();
        renderMarkers();
        if (activePlan && priorDrawings !== JSON.stringify(window.getPlanDrawings(activePlan.id)) &&
            !document.activeElement?.closest('#notes .note')) render();
      }
      return true;
    } catch (error) {
      status.textContent = change ? (error.message || '保存できませんでした') : '接続が切れました。再接続しています。';
      return false;
    }
  }

  function editPiece(piece) {
    currentPiece = piece;
    if (chatMode === 'closed') setChatMode('compact');
    pieceForm.hidden = false;
    $('#pieceLabel').value = piece.label || '';
    $('#pieceCount').value = piece.count ?? '';
    $('#pieceSide').value = piece.side || 'ally';
    $('#pieceCondition').value = piece.condition || '未評価';
    $('#movePiece').hidden = $('#removePiece').hidden = piece.count === undefined;
    $('#pieceLabel').focus();
  }

  function choosePoint(mode, hint) {
    selectionMode = mode;
    status.textContent = hint;
    $('#mapMenu').open = false;
    if (chatMode === 'expanded') setChatMode('compact');
    viewport.scrollIntoView({ block: 'nearest' });
    viewport.setAttribute('aria-label', hint);
    $('#planStatus').textContent = hint;
  }

  window.isPickingDiscussionPoint = () => Boolean(selectionMode && profile);
  window.pickDiscussionPoint = event => {
    if (!joined || !selectionMode || !profile) return false;
    if (!builtInMaps.some(map => map.id === displayedBaseMapId())) {
      status.textContent = '共有には地図ライブラリの地図を使用してください。';
      return true;
    }
    const location = { ...getPoint(event), mapId: displayedMapId() };
    if (selectionMode === 'chat') {
      if (chatMode === 'closed') setChatMode('compact');
      openPoint(location, null);
      $('#chatText').focus();
    } else if (selectionMode === 'move') {
      currentPiece = { ...currentPiece, ...location };
      pieceForm.scrollIntoView({ block: 'nearest' });
    } else {
      editPiece({ id: crypto.randomUUID(), ...location });
    }
    selectionMode = null;
    status.textContent = '';
    $('#planStatus').textContent = '';
    return true;
  };
  window.renderDiscussion = renderMarkers;

  function avatarNode(id, eager = false) {
    const avatar = id === 'site' ? {name:'空の境界線',src:'../assets/crest.svg'} : avatars.get(id);
    const fallback = document.createElement('span');
    fallback.className = 'portrait fallback';
    fallback.textContent = avatar?.name.slice(0, 1) || (legacyIcons.has(id) ? id : '武');
    fallback.setAttribute('aria-hidden','true');
    if (!avatar) return fallback;
    const img = document.createElement('img');
    img.className = 'portrait';
    img.alt = '';
    img.loading = eager ? 'eager' : 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => img.replaceWith(fallback), {once:true});
    img.src = avatar.src;
    return img;
  }

  function renderAvatarChoices() {
    const search = avatarSearch.value.trim().normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0)-96));
    const selected = $('#chatIcon').value;
    const matches = [...avatars].filter(([id, g]) => !search || [g.name, g.kana, id].some(value => value.includes(search)));
    avatarGrid.replaceChildren(...matches.map(([id, general], index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(id === selected));
      button.append(avatarNode(id, index < 12), document.createTextNode(general.name));
      button.onclick = () => {
        $('#chatIcon').value = id;
        avatarGrid.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        updateAvatarSelection(matches.length);
      };
      return button;
    }));
    updateAvatarSelection(matches.length);
  }

  function updateAvatarSelection(count) {
    const picked = avatars.get($('#chatIcon').value);
    avatarSelection.textContent = (picked ? '選択中 ' + picked.name + ' ／ ' : '') +
      (count ? count + '名から選べます。' : '該当する武将がいません。');
    if (picked) avatarSelection.prepend(avatarNode($('#chatIcon').value, true));
    $('#joinSubmit').disabled = !picked;
  }

  // S5の最上位テンプレで使われる武将を優先する。
  // https://www.sanguo-zhi.com/entry/s5-template/
  const featured = new Map([
    ['黒田官兵衛', 0], ['立花誾千代', 1], ['武田信玄', 2], ['真田昌幸', 3],
    ['伊達政宗', 4], ['柿崎景家', 5], ['馬場信春', 6], ['柴田勝家', 7],
    ['山本勘助', 8], ['内藤昌豊', 9], ['北条氏康', 10], ['豊臣秀吉', 11],
    ['上杉謙信', 12], ['宇佐美定満', 13]
  ]);

  function avatarOrder(a, b) {
    const featuredOrder = (featured.get(a.name) ?? featured.size) - (featured.get(b.name) ?? featured.size);
    return featuredOrder || a.tier - b.tier || b.rarity - a.rarity ||
      (a.kana || a.name).localeCompare(b.kana || b.name, 'ja');
  }

  // Compact initial roster derived from assets/database.json and assets/s4-additions.json.
  const initialRoster = [["akechihidemitsu","明智秀満","あけちひでみつ","Tier3",5,"assets/portraits/akechihidemitsu.webp"],["akechimitsuhide","明智光秀","あけちみつひで","Tier1",5,"assets/portraits/akechimitsuhide.webp"],["amagoharuhisa","尼子晴久","あまごはるひさ","Tier3",5,"assets/portraits/amagoharuhisa.webp"],["amakasukagemochi","甘粕景持","あまかすかげもち","Tier4",5,"assets/portraits/amakasukagemochi.webp"],["amakasukagetsugu","甘粕景継","あまかすかげつぐ","Tier3",4,"assets/portraits/amakasukagetsugu.webp"],["amaritorayasu","甘利虎泰","あまりとらやす","Tier3",5,"assets/portraits/amaritorayasu.webp"],["andouchikasue","安東愛季","あんどうちかすえ","Tier4",5,"assets/portraits/andouchikasue.webp"],["andoumorinari","安藤守就","あんどうもりなり","Tier3",4,"assets/portraits/andoumorinari.webp"],["arakimurashige","荒木村重","あらきむらしげ","Tier3",5,"assets/portraits/arakimurashige.webp"],["asakurayoshikage","朝倉義景","あさくらよしかげ","Tier4",5,"assets/portraits/asakurayoshikage.webp"],["atagifuyuyasu","安宅冬康","あたぎふゆやす","Tier2",5,"assets/portraits/atagifuyuyasu.webp"],["azainagamasa","浅井長政","あざいながまさ","Tier2",5,"assets/portraits/azainagamasa.webp"],["babanobuharu","馬場信春","ばばのぶはる","Tier1",5,"assets/portraits/babanobuharu.webp"],["chisakakagechika","千坂景親","ちさかかげちか","Tier4",5,"assets/portraits/chisakakagechika.webp"],["chousokabemotochika","長宗我部元親","ちょうそかべもとちか","Tier2",5,"assets/portraits/chousokabemotochika.webp"],["dateharumune","伊達晴宗","だてはるむね","Tier2",5,"assets/portraits/dateharumune.webp"],["datemasamune","伊達政宗","だてまさむね","Tier0",5,"assets/portraits/datemasamune.webp"],["dateterumune","伊達輝宗","だててるむね","Tier4",5,"assets/portraits/dateterumune.webp"],["endounaotsune","遠藤直経","えんどうなおつね","Tier3",4,"assets/portraits/endounaotsune.webp"],["fujibayashimasayasu","藤林正保","ふじばやしまさやす","Tier4",5,"assets/portraits/fujibayashimasayasu.webp"],["fukudomechikamasa","福留親政","ふくどめちかまさ","Tier3",4,"assets/portraits/fukudomechikamasa.webp"],["fukuharasadatoshi","福原貞俊","ふくはらさだとし","Tier3",4,"assets/portraits/fukuharasadatoshi.webp"],["fukushimamasanori","福島正則","ふくしままさのり","Tier1",5,"assets/portraits/fukushimamasanori.webp"],["hachisukaiemasa","蜂須賀家政","はちすかいえまさ","Tier3",4,"assets/portraits/hachisukaiemasa.webp"],["hachisukakoroku","蜂須賀小六","はちすかころく","Tier4",5,"assets/portraits/hachisukakoroku.webp"],["haratoratane","原虎胤","はらとらたね","Tier4",5,"assets/portraits/haratoratane.webp"],["higuchikanetoyo","樋口兼豊","ひぐちかねとよ","Tier4",5,"assets/portraits/higuchikanetoyo.webp"],["hondamasanobu","本多正信","ほんだまさのぶ","Tier1",5,"assets/portraits/hondamasanobu.webp"],["hondatadakatsu","本多忠勝","ほんだただかつ","Tier1",5,"assets/portraits/hondatadakatsu.webp"],["honganjikennyo","本願寺顕如","ほんがんじけんにょ","Tier1",5,"assets/portraits/honganjikennyo.webp"],["horinaomasa","堀直政","ほりなおまさ","Tier2",5,"assets/portraits/horinaomasa.webp"],["hoshinamasatoshi","保科正俊","ほしなまさとし","Tier3",4,"assets/portraits/hoshinamasatoshi.webp"],["houjoutsunashige","北条綱成","ほうじょうつなしげ","Tier1",5,"assets/portraits/houjoutsunashige.webp"],["houjouujiyasu","北条氏康","ほうじょううじやす","Tier0",5,"assets/portraits/houjouujiyasu.webp"],["ichijounobutatsu","一条信龍","いちじょうのぶたつ","Tier3",5,"assets/portraits/ichijounobutatsu.webp"],["ikedasen","池田せん","いけだせん","Tier3",4,"assets/portraits/ikedasen.webp"],["ikedaterumasa","池田輝政","いけだてるまさ","Tier3",4,"assets/portraits/ikedaterumasa.webp"],["ikedatsuneoki","池田恒興","いけだつねおき","Tier3",4,"assets/portraits/ikedatsuneoki.webp"],["imagawayoshimoto","今川義元","いまがわよしもと","Tier2",5,"assets/portraits/imagawayoshimoto.webp"],["inabaittetsu","稲葉一鉄","いなばいってつ","Tier4",5,"assets/portraits/inabaittetsu.webp"],["isonokazumasa","磯野員昌","いそのかずまさ","Tier3",4,"assets/portraits/isonokazumasa.webp"],["itagakinobukata","板垣信方","いたがきのぶかた","Tier3",5,"assets/portraits/itagakinobukata.webp"],["iwakichikataka","岩城親隆","いわきちかたか","Tier3",4,"assets/portraits/iwakichikataka.webp"],["jukeini","寿桂尼","じゅけいに","Tier3",5,"assets/portraits/jukeini.webp"],["kakizakikageie","柿崎景家","かきざきかげいえ","Tier0",5,"assets/portraits/kakizakikageie.webp"],["kanisaizou","可児才蔵","かにさいぞう","Tier3",5,"assets/portraits/kanisaizou.webp"],["katoukiyomasa","加藤清正","かとうきよまさ","Tier3",5,"assets/portraits/katoukiyomasa.webp"],["katouyoshiakira","加藤嘉明","かとうよしあきら","Tier3",5,"assets/portraits/katouyoshiakira.webp"],["kawadanagachika","河田長親","かわだながちか","Tier4",5,"assets/portraits/kawadanagachika.webp"],["kichou","帰蝶","きちょう","Tier1",5,"assets/portraits/kichou.webp"],["kikkawahiroie","吉川広家","きっかわひろいえ","Tier3",4,"assets/portraits/kikkawahiroie.webp"],["kojimayatarou","小島弥太郎","こじまやたろう","Tier3",5,"assets/portraits/kojimayatarou.webp"],["kourikikiyonaga","高力清長","こうりききよなが","Tier4",5,"assets/portraits/kourikikiyonaga.webp"],["kunishimotosuke","国司元相","くにしもとすけ","Tier3",4,"assets/portraits/kunishimotosuke.webp"],["kunohemasazane","九戸政実","くのへまさざね","Tier3",4,"assets/portraits/kunohemasazane.webp"],["kuriyamazensuke","栗山善助","くりやまぜんすけ","Tier3",4,"assets/portraits/kuriyamazensuke.webp"],["kurodakanbee","黒田官兵衛","くろだかんべえ","Tier1",5,"assets/portraits/kurodakanbee.webp"],["maedakeiji","前田慶次","まえだけいじ","Tier2",5,"assets/portraits/maedakeiji.webp"],["maedatoshiie","前田利家","まえだとしいえ","Tier2",5,"assets/portraits/maedatoshiie.webp"],["magaranaotaka","真柄直隆","まがらなおたか","Tier3",5,"assets/portraits/magaranaotaka.webp"],["matsu","まつ","まつ","Tier2",5,"assets/portraits/matsu.webp"],["matsudairanobuyasu","松平信康","まつだいらのぶやす","Tier3",5,"assets/portraits/matsudairanobuyasu.webp"],["matsunagahisahide","松永久秀","まつながひさひで","Tier2",5,"assets/portraits/matsunagahisahide.webp"],["miyabekeijun","宮部継潤","みやべけいじゅん","Tier3",5,"assets/portraits/miyabekeijun.webp"],["miyoshijikkyuu","三好実休","みよしじっきゅう","Tier1",5,"assets/portraits/miyoshijikkyuu.webp"],["moriyoshinari","森可成","もりよしなり","Tier3",5,"assets/portraits/moriyoshinari.webp"],["mourimotonari","毛利元就","もうりもとなり","Tier1",5,"assets/portraits/mourimotonari.webp"],["mouritakamoto","毛利隆元","もうりたかもと","Tier3",5,"assets/portraits/mouritakamoto.webp"],["mouriterumoto","毛利輝元","もうりてるもと","Tier3",4,"assets/portraits/mouriterumoto.webp"],["naganonarimasa","長野業正","ながのなりまさ","Tier2",5,"assets/portraits/naganonarimasa.webp"],["naitoumasatoyo","内藤昌豊","ないとうまさとよ","Tier2",5,"assets/portraits/naitoumasatoyo.webp"],["nanbuharumasa","南部晴政","なんぶはるまさ","Tier4",5,"assets/portraits/nanbuharumasa.webp"],["naritakai","成田甲斐","なりたかい","Tier2",5,"assets/portraits/naritakai.webp"],["nene","ねね","ねね","Tier1",5,"assets/portraits/nene.webp"],["obatakagenori","小幡景憲","おばたかげのり","Tier3",4,"assets/portraits/obatakagenori.webp"],["obutoramasa","飯富虎昌","おぶとらまさ","Tier2",5,"assets/portraits/obutoramasa.webp"],["odanobunaga","織田信長","おだのぶなが","Tier1",5,"assets/portraits/odanobunaga.webp"],["ogou","お江","おごう","Tier3",5,"assets/portraits/ogou.webp"],["ohatsu","お初","おはつ","Tier1",5,"assets/portraits/ohatsu.webp"],["oichi","お市","おいち","Tier2",5,"assets/portraits/oichi.webp"],["okabemotonobu","岡部元信","おかべもとのぶ","Tier4",5,"assets/portraits/okabemotonobu.webp"],["oniniwasagetsusai","鬼庭左月斎","おににわさげつさい","Tier3",4,"assets/portraits/oniniwasagetsusai.webp"],["oohouritsuru","大祝鶴","おおほうりつる","Tier2",5,"assets/portraits/oohouritsuru.webp"],["ookubonagayasu","大久保長安","おおくぼながやす","Tier4",5,"assets/portraits/ookubonagayasu.webp"],["ookubotadayo","大久保忠世","おおくぼただよ","Tier3",4,"assets/portraits/ookubotadayo.webp"],["ootagyuuichi","太田牛一","おおたぎゅういち","Tier3",4,"assets/portraits/ootagyuuichi.webp"],["ootasukemasa","太田資正","おおたすけまさ","Tier2",5,"assets/portraits/ootasukemasa.webp"],["oouchiyoshitaka","大内義隆","おおうちよしたか","Tier2",5,"assets/portraits/oouchiyoshitaka.webp"],["oyamadanobushige","小山田信茂","おやまだのぶしげ","Tier3",4,"assets/portraits/oyamadanobushige.webp"],["oyamadashigemasa","小山田茂誠","おやまだしげまさ","Tier3",4,"assets/portraits/oyamadashigemasa.webp"],["saegusamasazada","三枝昌貞","さえぐさまさざだ","Tier3",4,"assets/portraits/saegusamasazada.webp"],["saitoutoshimitsu","斎藤利三","さいとうとしみつ","Tier3",4,"assets/portraits/saitoutoshimitsu.webp"],["saitouyoshitatsu","斎藤義龍","さいとうよしたつ","Tier4",5,"assets/portraits/saitouyoshitatsu.webp"],["sakaimasahisa","坂井政尚","さかいまさひさ","Tier3",4,"assets/portraits/sakaimasahisa.webp"],["sakaitadatsugu","酒井忠次","さかいただつぐ","Tier2",5,"assets/portraits/sakaitadatsugu.webp"],["sakakibarayasumasa","榊原康政","さかきばらやすまさ","Tier2",5,"assets/portraits/sakakibarayasumasa.webp"],["sakumamorimasa","佐久間盛政","さくまもりまさ","Tier3",4,"assets/portraits/sakumamorimasa.webp"],["sakumanobumori","佐久間信盛","さくまのぶもり","Tier2",5,"assets/portraits/sakumanobumori.webp"],["sanadamasayuki","真田昌幸","さなだまさゆき","Tier0",5,"assets/portraits/sanadamasayuki.webp"],["satakeyoshishige","佐竹義重","さたけよししげ","Tier2",5,"assets/portraits/satakeyoshishige.webp"],["satomiyoshitaka","里見義堯","さとみよしたか","Tier3",5,"assets/portraits/satomiyoshitaka.webp"],["sengokugonbee","仙石権兵衛","せんごくごんべえ","Tier3",4,"assets/portraits/sengokugonbee.webp"],["sentouin","仙桃院","せんとういん","Tier3",5,"assets/portraits/sentouin.webp"],["shibatakatsuie","柴田勝家","しばたかついえ","Tier1",5,"assets/portraits/shibatakatsuie.webp"],["shibatashigeie","新発田重家","しばたしげいえ","Tier3",4,"assets/portraits/shibatashigeie.webp"],["shimazutakahisa","島津貴久","しまづたかひさ","Tier2",5,"assets/portraits/shimazutakahisa.webp"],["shimotakasadakiyo","下方貞清","しもたかさだきよ","Tier3",4,"assets/portraits/shimotakasadakiyo.webp"],["sogoukazumasa","十河一存","そごうかずまさ","Tier3",5,"assets/portraits/sogoukazumasa.webp"],["soumamoritane","相馬盛胤","そうまもりたね","Tier3",5,"assets/portraits/soumamoritane.webp"],["sueharukata","陶晴賢","すえはるかた","Tier3",5,"assets/portraits/sueharukata.webp"],["suibarachikanori","水原親憲","すいばらちかのり","Tier3",4,"assets/portraits/suibarachikanori.webp"],["suwahime","諏訪姫","すわひめ","Tier4",5,"assets/portraits/suwahime.webp"],["suzukisadayuu","鈴木佐大夫","すずきさだゆう","Tier2",5,"assets/portraits/suzukisadayuu.webp"],["suzukishigetomo","鈴木重朝","すずきしげとも","Tier3",4,"assets/portraits/suzukishigetomo.webp"],["tachibanadousetsu","立花道雪","たちばなどうせつ","Tier1",5,"assets/portraits/tachibanadousetsu.webp"],["tachibanaginchiyo","立花誾千代","たちばなぎんちよ","Tier0",5,"assets/portraits/tachibanaginchiyo.webp"],["tadasanpachirou","多田三八郎","たださんぱちろう","Tier3",4,"assets/portraits/tadasanpachirou.webp"],["takahashijouun","高橋紹運","たかはしじょううん","Tier2",5,"assets/portraits/takahashijouun.webp"],["takedashingen","武田信玄","たけだしんげん","Tier0",5,"assets/portraits/takedashingen.webp"],["takedayoshinobu","武田義信","たけだよしのぶ","Tier3",4,"assets/portraits/takedayoshinobu.webp"],["takenakahanbee","竹中半兵衛","たけなかはんべえ","Tier3",5,"assets/portraits/takenakahanbee.webp"],["tokugawaieyasu","徳川家康","とくがわいえやす","Tier1",5,"assets/portraits/tokugawaieyasu.webp"],["toriimototada","鳥居元忠","とりいもとただ","Tier3",4,"assets/portraits/toriimototada.webp"],["toyotomihideyoshi","豊臣秀吉","とよとみひでよし","Tier0",5,"assets/portraits/toyotomihideyoshi.webp"],["tsudasanchou","津田算長","つださんちょう","Tier3",5,"assets/portraits/tsudasanchou.webp"],["tsumakihiroko","妻木熙子","つまきひろこ","Tier3",5,"assets/portraits/tsumakihiroko.webp"],["uesugikenshin","上杉謙信","うえすぎけんしん","Tier1",5,"assets/portraits/uesugikenshin.webp"],["ujiiebokuzen","氏家卜全","うじいえぼくぜん","Tier3",4,"assets/portraits/ujiiebokuzen.webp"],["uragamimunekage","浦上宗景","うらがみむねかげ","Tier3",5,"assets/portraits/uragamimunekage.webp"],["usamisadamitsu","宇佐美定満","うさみさだみつ","Tier1",5,"assets/portraits/usamisadamitsu.webp"],["wakizakayasuharu","脇坂安治","わきざかやすはる","Tier3",4,"assets/portraits/wakizakayasuharu.webp"],["yamagatamasakage","山県昌景","やまがたまさかげ","Tier2",5,"assets/portraits/yamagatamasakage.webp"],["yamamotokansuke","山本勘助","やまもとかんすけ","Tier1",5,"assets/portraits/yamamotokansuke.webp"],["yamauchikazutoyo","山内一豊","やまうちかずとよ","Tier3",4,"assets/portraits/yamauchikazutoyo.webp"],["yokoyamakinai","横山喜内","よこやまきない","Tier3",4,"assets/portraits/yokoyamakinai.webp"],["yuukihideyasu","結城秀康","ゆうきひでやす","Tier3",4,"assets/portraits/yuukihideyasu.webp"],["zuikeiin","瑞渓院","ずいけいいん","Tier3",5,"assets/portraits/zuikeiin.webp"]];
  const localLandGenerals = [
    ['anayamanobukimi', '穴山信君', 'あなやまのぶきみ'],
    ['inabashigemichi', '稲葉重通', 'いなばしげみち'],
    ['odanobukiyo', '織田信清', 'おだのぶきよ'],
    ['onoharufusa', '大野治房', 'おおのはるふさ'],
    ['shishidotakaie', '宍戸隆家', 'ししどたかいえ'],
  ];
  const roster = new Map();

  function addRosterRows(rows) {
    for (const row of rows) {
      if (!row || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(row.id) || typeof row.name !== 'string') continue;
      const known = roster.get(row.id);
      const portrait = /^assets\/portraits\/[a-z0-9_.-]+\.(?:webp|png|jpe?g)$/i.test(row.portrait || '') ? row.portrait : null;
      const match = String(row.current_tier || '').match(/^(?:GodTier|Tier\s*(\d+(?:\.\d+)?))$/i);
      const tier = match ? (match[1] === undefined ? -1 : Number(match[1])) : known?.tier ?? 99;
      const rarity = Number(row.rarity) || known?.rarity || 0;
      roster.set(row.id, {name:row.name, tier, rarity, kana:typeof row.kana === 'string' ? row.kana : known?.kana || '',
        src:portrait ? '../' + portrait : known?.src || '../assets/portraits/' + row.id + '.webp'});
    }
  }

  function publishRoster() {
    avatars.clear();
    for (const [id, row] of [...roster].sort(([, a], [, b]) => avatarOrder(a, b))) {
      avatars.set(id, row);
    }
  }

  function loadInitialAvatars() {
    addRosterRows(initialRoster.map(([id,name,kana,current_tier,rarity,portrait]) => ({id,name,kana,current_tier,rarity,portrait})));
    for (const [id, name, kana] of localLandGenerals) {
      if (!roster.has(id)) roster.set(id, {name, kana, tier:99, rarity:0, src:'../assets/portraits/' + id + '.webp'});
    }
    publishRoster();
  }

  async function refreshLiveAvatars() {
    try {
      const response = await fetch('../assets/database.live.json');
      if (!response.ok) return;
      const {generals} = await response.json();
      if (!Array.isArray(generals)) return;
      const before = JSON.stringify([...roster]);
      addRosterRows(generals);
      if (before === JSON.stringify([...roster])) return;
      publishRoster();
      renderAvatarChoices();
      renderChat();
      renderMarkers();
    } catch {
      // The bundled roster remains usable when the live catalog is unavailable.
    }
  }

  avatarSearch.addEventListener('input', renderAvatarChoices);
  loadInitialAvatars();
  refreshLiveAvatars();
  profileForm.onsubmit = event => {
    event.preventDefault();
    const name = $('#chatName').value.trim();
    const icon = $('#chatIcon').value;
    if (!name || !avatars.has(icon)) return;
    profile = { name, icon, author: profile?.author || crypto.randomUUID() };
    saveSharedProfile();
    savePreferences();
    const entering = !joined;
    joined = true;
    joinDialog.close();
    displayProfile();
    renderMarkers();
    if (entering) {
      document.body.classList.remove('join-pending');
      document.body.classList.add('in-room');
      chatOpen.hidden = false;
      controls.hidden = false;
      $('#roomMenuActions').hidden = false;
      $('#chatManage').href = adminEndpoint.href;
      checkChatAdmin();
      $('#routeDetails').open = false;
      $('#mapMenu').querySelector('.menu-panel').append($('#routeDetails'));
      $('#planBar').hidden = false;
      renderPlanTabs();
      pollDiscussion();
      setChatMode('compact');
      if (mobileChat.matches) chatOpen.focus({preventScroll:true});
    }
  };
  joinDialog.addEventListener('cancel', event => {
    if (!joined) event.preventDefault();
  });
  $('#joinCancel').onclick = () => joinDialog.close();
  function noteUpdates(next, change) {
    const current = activePlan?.id || '';
    const planIds = new Set(next.plans.map(plan => plan.id));
    const mark = (mapId, includeCurrent = false) => {
      const id = planIds.has(mapId) ? mapId : '';
      if (id !== current || includeCurrent) unreadTabs.add(id);
    };
    const oldMessages = new Set(data.messages.map(message => message.id));
    const newMessages = next.messages.filter(message => !oldMessages.has(message.id) && message.author !== profile?.author);
    for (const message of newMessages) {
      if (message.mapId || message.planId) mark(message.planId || message.mapId);
    }
    if (newMessages.length && chatMode === 'closed') displayNotice(newMessages.at(-1));

    const previousPieces = new Map(data.pieces.map(piece => [piece.id, JSON.stringify(piece)]));
    for (const piece of next.pieces) {
      if (piece.id !== change?.id && previousPieces.get(piece.id) !== JSON.stringify(piece)) mark(piece.mapId);
    }
    const previousDrawings = new Map(data.drawings.map(layer => [layer.planId + '/' + layer.author, JSON.stringify(layer)]));
    for (const layer of next.drawings) {
      if (layer.author !== layerId && previousDrawings.get(layer.planId + '/' + layer.author) !== JSON.stringify(layer)) mark(layer.planId, true);
    }
  }

  function renderPlanTabs() {
    const tabs = [{id:'', name:'基本地図'}, ...data.plans];
    const scrollLeft = planTabs.scrollLeft;
    planTabs.replaceChildren(...tabs.map(plan => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = plan.name;
      button.classList.toggle('unread', unreadTabs.has(plan.id));
      if (unreadTabs.has(plan.id)) button.setAttribute('aria-label', plan.name + '・新着あり');
      button.setAttribute('aria-pressed', String((activePlan?.id || '') === plan.id));
      button.onclick = () => selectPlan(plan.id);
      return button;
    }));
    planTabs.scrollLeft = scrollLeft;
    $('#showPlan').hidden = !activePlan;
  }

  function selectPlan(id) {
    const plan = id ? data.plans.find(item => item.id === id) : null;
    if (id && !plan) return false;
    if (point && point.mapId !== (plan?.id || state.activeMapId)) {
      point = null;
      selectedAuthor = null;
    }
    unreadTabs.delete(id);
    openPlan(plan);
    renderPlanTabs();
    renderChat();
    return true;
  }

  window.getPlanDrawings = id => Object.fromEntries(drawingKeys.map(key => [key,
    id ? data.drawings.filter(layer => layer.planId === id && layer.author !== layerId)
      .flatMap(layer => layer[key]) : []
  ]));
  window.publishPlanDrawings = (id, drawings) => {
    if (!joined) return;
    pendingDrawings.set(id, drawings);
    clearTimeout(drawingTimer);
    drawingTimer = setTimeout(() => {
      const batch = [...pendingDrawings];
      pendingDrawings.clear();
      drawingRequest = drawingRequest.then(async () => {
        for (const [planId, layer] of batch) {
          if (!await request({action:'drawing', id:layerId, planId, ...layer})) {
            planStatus.textContent = '書き込みを共有できませんでした。';
          }
        }
      });
    }, 180);
  };

  $('#notes').addEventListener('focusout', event => {
    if (activePlan && event.target.matches('textarea')) render();
  });
  $('#newPlan').onclick = () => {
    planForm.hidden = false;
    $('#planName').focus();
  };
  $('#cancelPlan').onclick = () => { planForm.hidden = true; };
  planForm.onsubmit = async event => {
    event.preventDefault();
    const name = $('#planName').value.trim();
    if (!name || !joined) return;
    const id = crypto.randomUUID();
    const submit = event.submitter;
    submit.disabled = true;
    if (await request({action:'plan', id, name, baseMap:$('#planMap').value})) {
      planForm.reset();
      planForm.hidden = true;
      selectPlan(id);
      planStatus.textContent = '作戦案を共有しました。';
    } else {
      planStatus.textContent = status.textContent;
    }
    submit.disabled = false;
  };
  $('#showPlan').onclick = async event => {
    if (!activePlan || !profile) return;
    const button = event.currentTarget;
    button.disabled = true;
    const plan = activePlan;
    const success = await sendMessage({planId:plan.id, text:'「'+plan.name+'」の地図を見てください。'});
    if (success) {
      point = null;
      selectedAuthor = null;
      renderChat();
      renderMarkers();
      chatLog.scrollTop = chatLog.scrollHeight;
    }
    planStatus.textContent = success ? 'チャットに地図タブを案内しました。' : status.textContent;
    button.disabled = false;
  };

  $('#profileEdit').onclick = () => {
    displayProfile();
    $('#joinTitle').textContent = '名前・アイコン';
    $('#joinSubmit').textContent = '保存';
    $('#joinCancel').hidden = false;
    joinDialog.showModal();
    $('#chatName').focus();
  };
  $('#pinChat').onclick = () => choosePoint('chat', '発言を置く地点を地図上で選んでください。');
  $('#addPiece').onclick = () => choosePoint('piece', '部隊を置く地点を地図上で選んでください。');
  $('#movePiece').onclick = () => choosePoint('move', '移動先を地図上で選び、保存してください。');
  $('#closePiece').onclick = () => { pieceForm.hidden = true; selectionMode = null; status.textContent = ''; };
  $('#allChat').onclick = () => { point = null; selectedAuthor = null; renderChat(); renderMarkers(); };
  $('#removePiece').onclick = async () => {
    if (await request({ action: 'remove', id: currentPiece.id })) pieceForm.hidden = true;
  };
  pieceForm.onsubmit = async event => {
    event.preventDefault();
    if (selectionMode === 'move') return;
    const submit = event.submitter;
    submit.disabled = true;
    if (await request({ ...currentPiece, action: 'piece', label: $('#pieceLabel').value,
      count: Number($('#pieceCount').value), side: $('#pieceSide').value, condition: $('#pieceCondition').value })) pieceForm.hidden = true;
    submit.disabled = false;
  };
  $('#chatForm').onsubmit = async event => {
    event.preventDefault();
    const input = $('#chatText');
    const draft = input.value;
    const message = draft.trim();
    if (!message) return;
    const submit = event.submitter;
    submit.disabled = true;
    const location = point ? { ...point, x: Number(point.x), y: Number(point.y) } : {};
    if (await sendMessage({ ...location, text: message })) {
      if (input.value === draft) input.value = '';
      if (point && selectedAuthor) openPoint(point, null);
      chatLog.scrollTop = chatLog.scrollHeight;
    }
    submit.disabled = false;
  };

  displayProfile();
  joinDialog.showModal();
  $('#chatName').focus();
  const screen = window.visualViewport;
  if (screen) {
    const fitScreen = () => document.body.style.setProperty('--strategy-screen-height', screen.height + 'px');
    screen.addEventListener('resize', fitScreen);
    fitScreen();
  }
  const header = document.querySelector('header');
  new ResizeObserver(() => document.body.style.setProperty('--header-height', header.offsetHeight + 'px')).observe(header);
  async function pollDiscussion() {
    await request();
    setTimeout(pollDiscussion, 1000);
  }
}
