if (roomId) {
  const panel = $('#discussion');
  const controls = $('#roomControls');
  const joinDialog = $('#joinDialog');
  let joined = false;
  const profileForm = $('#profileForm');
  const pieceForm = $('#pieceForm');
  const chatLog = $('#chatLog');
  const status = $('#roomStatus');
  const endpoint = '../api/strategy-discussion.php?room=' + roomId;
  const storageKey = 'strategy-discussion:' + roomId;
  const icons = ['⛩️', '🐦‍⬛', '🐯', '🦊', '🌙', '⚑'];
  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}
  let profile = preferences.profile;
  const seen = new Set(preferences.seen || []);
  let data = { revision: -1, pieces: [], messages: [] };
  let point = null;
  let selectedAuthor = null;
  let selectionMode = null;
  let currentPiece = null;

  function savePreferences() {
    try { localStorage.setItem(storageKey, JSON.stringify({ profile, seen: [...seen] })); } catch {}
  }

  function displayProfile() {
    controls.hidden = !joined;
    if (profile) {
      $('#chatName').value = profile.name;
      $('#chatIcon').value = profile.icon;
    }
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
          last.icon + ' ' + messages.length + (unread ? ' •' : ' ✓'), label, () => openPoint(last, last.author));
        button.style.transform = 'translate(' + offset + 'px,-110%)';
        offset += button.offsetWidth + 3;
      }
    }
  }

  function renderChat() {
    const previousScroll = chatLog.scrollTop;
    const atBottom = chatLog.scrollHeight - chatLog.scrollTop - chatLog.clientHeight < 40;
    const messages = point ? data.messages.filter(message => positionKey(message) === positionKey(point) &&
      (!selectedAuthor || message.author === selectedAuthor)) : data.messages;
    $('#chatScope').textContent = point ? '地点チャット' + (selectedAuthor ? ' ・ ' + (messages.at(-1)?.name || '') : '') : '全体チャット';
    chatLog.replaceChildren();
    for (const message of messages) {
      const article = document.createElement('article');
      const author = document.createElement('strong');
      author.textContent = message.icon + ' ' + message.name;
      const body = document.createElement('div');
      body.textContent = message.text;
      article.append(author, body);
      if (message.mapId && !point) {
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
      if (displayedBoard()) $('#followBtn').click();
      switchMap(point.mapId);
    }
    for (const message of data.messages) {
      if (positionKey(message) === positionKey(point) && (!author || message.author === author)) seen.add(message.id);
    }
    savePreferences();
    renderChat();
    renderMarkers();
    panel.scrollIntoView({ block: 'nearest' });
  }

  async function request(change) {
    try {
      const response = await fetch(endpoint, change ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change)
      } : { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (!selectionMode) status.textContent = '';
      if (result.revision > data.revision) {
        data = result;
        renderChat();
        renderMarkers();
      }
      return true;
    } catch (error) {
      status.textContent = change ? (error.message || '保存できませんでした') : '接続が切れました。再接続しています。';
      return false;
    }
  }

  function editPiece(piece) {
    currentPiece = piece;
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
    viewport.scrollIntoView({ block: 'nearest' });
  }

  window.pickDiscussionPoint = event => {
    if (!joined || !selectionMode || !profile) return false;
    if (!builtInMaps.some(map => map.id === displayedMapId())) {
      status.textContent = '共有には地図ライブラリの地図を使用してください。';
      return true;
    }
    const location = { ...getPoint(event), mapId: displayedMapId() };
    if (selectionMode === 'chat') {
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
    return true;
  };
  window.renderDiscussion = renderMarkers;

  $('#chatIcon').replaceChildren(...icons.map(icon => new Option(icon, icon)));
  profileForm.onsubmit = event => {
    event.preventDefault();
    const name = $('#chatName').value.trim();
    if (!name) return;
    profile = { name, icon: $('#chatIcon').value, author: profile?.author || crypto.randomUUID() };
    savePreferences();
    const entering = !joined;
    joined = true;
    joinDialog.close();
    displayProfile();
    renderMarkers();
    if (entering) {
      document.body.classList.remove('join-pending');
      panel.hidden = false;
      $('#routeDetails').open = false;
      pollRoom();
      pollDiscussion();
      $('#chatText').focus({preventScroll:true});
    }
  };
  joinDialog.addEventListener('cancel', event => {
    if (!joined) event.preventDefault();
  });
  $('#joinCancel').onclick = () => joinDialog.close();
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
