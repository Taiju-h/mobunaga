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
  let latestNotice = null;
  const status = $('#roomStatus');
  const endpoint = '../api/strategy-discussion.php?room=' + roomId;
  const roomStoragePrefix = 'strategy-discussion:';
  const storageKey = roomStoragePrefix + roomId;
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
    for (const piece of data.pieces.filter(item => item.mapId === mapId)) {
      const label = [piece.side === 'ally' ? '味方' : '敵', piece.label, piece.count, piece.condition].filter(Boolean).join(' ');
      marker(piece, 'piece ' + piece.side, '凸 ' + (piece.label ? piece.label + ' ' : '') + piece.count + (piece.condition === '未評価' ? '' : ' ' + piece.condition), label, () => {
        if (profile) editPiece(piece);
      });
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
    chatMode = mode;
    panel.hidden = mode === 'closed';
    panel.classList.toggle('expanded', mode === 'expanded');
    chatOpen.setAttribute('aria-expanded', String(mode !== 'closed'));
    $('#chatExpand').setAttribute('aria-pressed', String(mode === 'expanded'));
    $('#chatExpand').textContent = mode === 'expanded' ? '小さくする' : '大きくする';
    if (mode !== 'closed') {
      displayNotice(null);
      $('#mapMenu').open = false;
      renderChat();
      chatLog.scrollTop = chatLog.scrollHeight;
    }
  }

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
    const visible = chatMode === 'compact' ? messages.slice(-4) : messages;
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

  function avatarNode(id) {
    const avatar = avatars.get(id);
    const fallback = document.createElement('span');
    fallback.className = 'portrait fallback';
    fallback.textContent = avatar?.name.slice(0, 1) || (legacyIcons.has(id) ? id : '武');
    fallback.setAttribute('aria-hidden','true');
    if (!avatar) return fallback;
    const img = document.createElement('img');
    img.className = 'portrait';
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(fallback), {once:true});
    img.src = avatar.src;
    return img;
  }

  function renderAvatarChoices() {
    const search = avatarSearch.value.trim().normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0)-96));
    const selected = $('#chatIcon').value;
    const matches = [...avatars].filter(([id, g]) => !search || [g.name, g.kana, id].some(value => value.includes(search)));
    avatarGrid.replaceChildren(...matches.map(([id, general]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(id === selected));
      button.append(avatarNode(id), document.createTextNode(general.name));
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
    if (picked) avatarSelection.prepend(avatarNode($('#chatIcon').value));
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

  async function loadAvatars() {
    const paths = ['database.json', 's4-additions.json', 'database.live.json'];
    const results = await Promise.allSettled(paths.map(async path => {
      const response = await fetch('../assets/' + path);
      if (!response.ok) throw new Error('武将一覧を取得できません');
      return (await response.json()).generals;
    }));
    const localLandGenerals = [
      ['anayamanobukimi', '穴山信君', 'あなやまのぶきみ'],
      ['inabashigemichi', '稲葉重通', 'いなばしげみち'],
      ['odanobukiyo', '織田信清', 'おだのぶきよ'],
      ['onoharufusa', '大野治房', 'おおのはるふさ'],
      ['shishidotakaie', '宍戸隆家', 'ししどたかいえ'],
    ];
    const roster = new Map();
    for (const result of results) {
      if (result.status !== 'fulfilled' || !Array.isArray(result.value)) continue;
      for (const row of result.value) {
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
    if (!roster.size) {
      avatarSelection.textContent = '武将一覧を読み込めません。ページを再読み込みしてください。';
      return;
    }
    for (const [id, name, kana] of localLandGenerals) {
      if (!roster.has(id)) roster.set(id, {name, kana, tier:99, rarity:0, src:'../assets/portraits/' + id + '.webp'});
    }
    for (const [id, row] of [...roster].sort(([, a], [, b]) => avatarOrder(a, b))) {
      avatars.set(id, row);
    }
    displayProfile();
    renderChat();
    renderMarkers();
  }

  avatarSearch.addEventListener('input', renderAvatarChoices);
  loadAvatars();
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
      $('#routeDetails').open = false;
      $('#mapMenu').querySelector('.menu-panel').append($('#routeDetails'));
      $('#planBar').hidden = false;
      renderPlanTabs();
      pollDiscussion();
      chatOpen.focus({preventScroll:true});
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
    const success = await request({action:'message', id:crypto.randomUUID(), ...profile,
      planId:plan.id, text:'「'+plan.name+'」の地図を見てください。'});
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
    if (await request({ action: 'message', id: crypto.randomUUID(), ...profile, ...location, text: message })) {
      if (input.value === draft) input.value = '';
      if (point && selectedAuthor) openPoint(point, null);
      chatLog.scrollTop = chatLog.scrollHeight;
    }
    submit.disabled = false;
  };

  displayProfile();
  joinDialog.showModal();
  $('#chatName').focus();
  const header = document.querySelector('header');
  new ResizeObserver(() => document.body.style.setProperty('--header-height', header.offsetHeight + 'px')).observe(header);
  async function pollDiscussion() {
    await request();
    setTimeout(pollDiscussion, 1000);
  }
}
