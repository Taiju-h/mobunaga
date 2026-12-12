'use strict';

const factions = new Map([
  ['otomo', {name:'大友家', color:'#5bd69a'}],
  ['ryuzoji', {name:'龍造寺家', color:'#ff827b'}],
  ['shimazu', {name:'島津家', color:'#83bbff'}],
  ['other', {name:'その他・不明', color:'#f0c774'}]
]);
const statuses = {
  held:{name:'抑えた', mark:'○'}, partial:{name:'一部を抑えた', mark:'△'},
  open:{name:'抑えられていない', mark:'×'}, split:{name:'意見割れ', mark:'!'},
  unknown:{name:'未確認', mark:'?'}
};
const storeKey = 'sorakyokai-faction-map-v1';
const maxPoints = 100;
const maxVotes = 10;
const byId = id => document.getElementById(id);
const map = byId('map');
const filter = byId('filter');
const pointForm = byId('point-form');
const voteForm = byId('vote-form');
const message = byId('message');
let points = readPoints();
let selected = null;
let pending = null;
let placing = false;

function validPoints(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(point => point && typeof point.id === 'string' &&
    typeof point.name === 'string' && factions.has(point.faction) &&
    [point.x, point.y].every(n => Number.isFinite(n) && n >= 0 && n <= 100))
    .slice(0, maxPoints).map(point => ({
      id:point.id, name:point.name.slice(0, 45), faction:point.faction, x:point.x, y:point.y,
      votes:(Array.isArray(point.votes) ? point.votes : []).filter(vote => vote &&
        typeof vote.observer === 'string' && typeof vote.evidence === 'string' &&
        ['held','partial','open','unknown'].includes(vote.status))
        .slice(0, maxVotes).map(vote => ({observer:vote.observer.slice(0,30),
          status:vote.status, evidence:vote.evidence.slice(0,180)}))
    }));
}

function readPoints() {
  try {
    const shared = new URLSearchParams(location.hash.slice(1)).get('board');
    if (shared !== null) return validPoints(JSON.parse(shared));
    return validPoints(JSON.parse(localStorage.getItem(storeKey)));
  } catch {
    return [];
  }
}

function save() {
  try {
    localStorage.setItem(storeKey, JSON.stringify(points));
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  } catch {
    message.textContent = '端末への保存に失敗しました。共有用リンクに書き出せます。';
  }
}

function statusFor(point) {
  const votes = new Set(point.votes.map(vote => vote.status).filter(status => status !== 'unknown'));
  if (votes.size > 1) return 'split';
  return votes.values().next().value || 'unknown';
}

function render() {
  const visible = points.filter(point => !filter.value || point.faction === filter.value);
  const pins = byId('pins');
  const locations = byId('locations');
  pins.replaceChildren();
  locations.replaceChildren();
  if (!visible.length) locations.textContent = '登録地点なし';
  for (const point of visible) {
    const faction = factions.get(point.faction);
    const status = statuses[statusFor(point)];
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'pin';
    pin.style.left = point.x + '%';
    pin.style.top = point.y + '%';
    pin.style.setProperty('--pin-color', faction.color);
    pin.textContent = status.mark;
    pin.title = point.name + ' ／ ' + faction.name + ' ／ ' + status.name;
    pin.setAttribute('aria-label', pin.title);
    pin.setAttribute('aria-pressed', String(selected === point.id));
    pin.onclick = event => { event.stopPropagation(); selectPoint(point); };
    pins.append(pin);
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = status.mark + ' ' + point.name;
    item.title = pin.title;
    item.setAttribute('aria-pressed', String(selected === point.id));
    item.onclick = () => selectPoint(point);
    locations.append(item);
  }
  if (pending) {
    const indicator = document.createElement('span');
    indicator.className = 'pending';
    indicator.textContent = '＋';
    indicator.style.left = pending.x + '%';
    indicator.style.top = pending.y + '%';
    pins.append(indicator);
  }

  const rows = [...factions].map(([key, faction]) => {
    const counts = {held:0, partial:0, open:0, split:0, unknown:0};
    const group = points.filter(point => point.faction === key);
    for (const point of group) counts[statusFor(point)]++;
    const row = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    name.textContent = faction.name;
    name.style.color = faction.color;
    row.append(name);
    for (const value of [group.length, ...Object.values(counts)]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  });
  byId('stats').replaceChildren(...rows);

  const current = points.find(point => point.id === selected);
  byId('editor').hidden = !current && !pending;
  byId('assessment').hidden = !current;
  byId('point-title').textContent = current?.name || '新しい地点';
  const votes = byId('votes');
  votes.replaceChildren();
  for (const vote of current?.votes || []) {
    const item = document.createElement('li');
    item.textContent = vote.observer + ' · ' + statuses[vote.status].name + (vote.evidence ? ' · ' + vote.evidence : '');
    votes.append(item);
  }
}

function setPlacing(value) {
  placing = value;
  map.classList.toggle('placing', value);
  byId('place').setAttribute('aria-pressed', String(value));
  byId('place').textContent = value ? '追加を取り消す' : '地点を追加';
}

function selectPoint(point) {
  setPlacing(false);
  pending = null;
  selected = point.id;
  pointForm.elements.name.value = point.name;
  pointForm.elements.faction.value = point.faction;
  render();
  if (matchMedia('(max-width:850px)').matches) byId('editor').scrollIntoView({block:'nearest'});
}

for (const [id, faction] of factions) {
  filter.append(new Option(faction.name, id));
  pointForm.elements.faction.append(new Option(faction.name, id));
}
filter.addEventListener('change', render);
byId('place').onclick = () => {
  if (placing) {
    setPlacing(false);
    message.textContent = '地点追加を取り消しました。';
    return;
  }
  if (points.length >= maxPoints) {
    message.textContent = '登録できる地点は100件までです。';
    return;
  }
  pending = null;
  selected = null;
  setPlacing(true);
  message.textContent = '地図上で記録する地点を押してください。';
  render();
};
map.onclick = event => {
  if (!placing) return;
  const rect = map.getBoundingClientRect();
  pending = {x:100 * (event.clientX - rect.left) / rect.width, y:100 * (event.clientY - rect.top) / rect.height};
  pointForm.reset();
  pointForm.elements.faction.value = filter.value || 'other';
  setPlacing(false);
  render();
  pointForm.elements.name.focus();
};
pointForm.onsubmit = event => {
  event.preventDefault();
  const name = pointForm.elements.name.value.trim();
  if (!name) return;
  const faction = pointForm.elements.faction.value;
  let point = points.find(item => item.id === selected);
  if (point) Object.assign(point, {name, faction});
  else if (pending && points.length < maxPoints) {
    point = {id:crypto.randomUUID(), ...pending, name, faction, votes:[]};
    points.push(point);
  }
  if (!point) return;
  if (filter.value && filter.value !== faction) filter.value = faction;
  message.textContent = '地点を保存しました。';
  save();
  selectPoint(point);
};
voteForm.onsubmit = event => {
  event.preventDefault();
  const point = points.find(item => item.id === selected);
  const observer = voteForm.elements.observer.value.trim();
  if (!point || !observer) return;
  const vote = {observer, status:voteForm.elements.status.value, evidence:voteForm.elements.evidence.value.trim()};
  const index = point.votes.findIndex(item => item.observer === observer);
  if (index < 0 && point.votes.length >= maxVotes) {
    message.textContent = '1地点につき10人まで記録できます。';
    return;
  }
  if (index < 0) point.votes.push(vote);
  else point.votes[index] = vote;
  voteForm.elements.evidence.value = '';
  message.textContent = '評価を保存しました。';
  save();
  render();
};
byId('remove').onclick = () => {
  const point = points.find(item => item.id === selected);
  if (!point || !confirm(point.name + ' とその評価を削除しますか？')) return;
  points = points.filter(item => item.id !== selected);
  selected = null;
  message.textContent = '地点を削除しました。';
  save();
  render();
};
byId('share').onclick = async () => {
  const url = new URL(location.href);
  url.hash = new URLSearchParams({board:JSON.stringify(points)}).toString();
  try {
    await navigator.clipboard.writeText(url.href);
    message.textContent = '現時点の地点・評価を含むリンクをコピーしました。';
  } catch {
    prompt('共有用リンク', url.href);
  }
};

render();
