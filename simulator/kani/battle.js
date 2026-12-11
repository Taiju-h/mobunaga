'use strict';

const SAMPLE_SIZE = 10000;

function battle(config, fighter, start, draws) {
  let attacker = start.attacker;
  let baba = start.baba;
  let enemy = config.enemy;
  let prepared = false;
  let recoveryBlockedThrough = 0;
  let attacks = 0;
  let tacticKills = 0;
  let tacticDamage = 0;
  let blockedRecovery = 0;

  for (let turn = 1; turn <= config.turns && enemy > 0 && attacker > 0; turn++) {
    const [proc, targeting, babaRecovery] = draws[turn - 1];
    enemy = Math.max(0, enemy - config.support);
    if (enemy === 0) break;

    function enemyAction() {
      if (baba > 0 && targeting < config.normalShare * config.intercept / 10000) {
        baba = Math.max(0, baba - config.incoming);
        if (baba > 0 && config.incoming > 0 && babaRecovery < 0.35) {
          baba = Math.min(config.baba, baba + config.babaHeal);
        }
      } else {
        attacker = Math.max(0, attacker - config.incoming);
      }
    }

    if (fighter.order === 'after') enemyAction();
    if (attacker === 0) break;

    if (fighter.prepares && !prepared) {
      prepared = proc < fighter.proc;
    } else if (prepared || proc < fighter.proc) {
      const damage = Math.round(fighter.base * fighter.rate * attacker / config.allies);
      tacticDamage += Math.min(enemy, damage);
      enemy = Math.max(0, enemy - damage);
      attacks++;
      if (enemy === 0) tacticKills++;
      if (fighter.prepares && config.recoveryBlock === 'on') recoveryBlockedThrough = turn + 2;
      prepared = false;
    }

    if (enemy === 0) break;
    if (fighter.order === 'before') enemyAction();
    if (attacker === 0) break;

    const recovery = Math.min(config.enemy - enemy, config.enemyHeal);
    if (turn <= recoveryBlockedThrough) blockedRecovery += recovery;
    else enemy += recovery;
  }

  return { won: enemy === 0, attacker, baba, attacks, tacticKills, tacticDamage, blockedRecovery };
}

function runTrial(config) {
  const fighters = [
    {base:config.kaniBase, rate:5.22, proc:config.kaniProc / 100, order:config.kaniOrder, prepares:true},
    {base:config.rivalBase, rate:config.rivalRate / 100, proc:config.rivalProc / 100, order:config.rivalOrder, prepares:false}
  ];
  const totals = fighters.map(() => ({
    firstWins:0, secondWins:0, firstCasts:0, secondCasts:0, firstTroops:0,
    firstBaba:0, firstKills:0, firstDamage:0, blockedRecovery:0
  }));
  let seed = 26012;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function drawBattle() {
    return Array.from({length:config.turns}, () => [random(), random(), random()]);
  }

  for (let trial = 0; trial < SAMPLE_SIZE; trial++) {
    const openingDraws = drawBattle();
    const nextDraws = drawBattle();
    fighters.forEach((fighter, index) => {
      const row = totals[index];
      const first = battle(config, fighter, {attacker:config.allies, baba:config.baba}, openingDraws);
      row.firstCasts += Number(first.attacks > 0);
      row.firstKills += first.tacticKills;
      row.firstDamage += first.tacticDamage;
      row.blockedRecovery += first.blockedRecovery;
      if (!first.won) return;
      row.firstWins++;
      row.firstTroops += first.attacker;
      row.firstBaba += first.baba;
      const second = battle(config, fighter, first, nextDraws);
      row.secondCasts += Number(second.attacks > 0);
      row.secondWins += Number(second.won);
    });
  }
  return totals;
}

const form = document.getElementById('conditions');
const output = document.getElementById('results');
const summary = document.getElementById('summary');
const enemyFormation = document.getElementById('enemy-formation');
const enemyGeneral = document.getElementById('enemy-general');
const supportGeneral = document.getElementById('support-general');
const rivalGeneral = document.getElementById('rival-general');
const matchupStatus = document.getElementById('matchup-status');
const useStats = document.getElementById('use-stats');
const run = document.getElementById('run');
const integer = new Intl.NumberFormat('ja-JP', {maximumFractionDigits:0});

function percent(count, total) {
  return total ? (100 * count / total).toFixed(1) + '%' : '—';
}

function average(sum, total) {
  return total ? integer.format(sum / total) : '—';
}

function render(config) {
  const enemyName=enemyGeneral.selectedOptions[0].text;
  const teamName=enemyFormation.selectedOptions[0].text;
  const supportName=supportGeneral.selectedOptions[0].text;
  const rivalName=rivalGeneral.selectedOptions[0].text;
  document.getElementById('matchup-result').textContent='馬場信春・'+supportName+'・可児才蔵／'+rivalName+' vs '+teamName+'（攻撃対象 '+enemyName+'）';
  document.getElementById('rival-heading').textContent=rivalName;
  const totals = runTrial(config);
  const rows = [
    ['初戦勝率', row => percent(row.firstWins, SAMPLE_SIZE)],
    ['初戦で戦法が着弾', row => percent(row.firstCasts, SAMPLE_SIZE)],
    ['初戦で戦法がとどめ', row => percent(row.firstKills, SAMPLE_SIZE)],
    ['初戦の戦法による平均兵損', row => average(row.firstDamage, SAMPLE_SIZE)],
    ['初戦で封じた平均回復量', row => average(row.blockedRecovery, SAMPLE_SIZE)],
    ['初戦勝利時の主砲の平均残兵', row => average(row.firstTroops, row.firstWins)],
    ['初戦勝利時の馬場の平均残兵', row => average(row.firstBaba, row.firstWins)],
    ['2戦目で戦法が着弾（進出時）', row => percent(row.secondCasts, row.firstWins)],
    ['2戦目勝率（進出時）', row => percent(row.secondWins, row.firstWins)],
    ['2連勝率（全試行）', row => percent(row.secondWins, SAMPLE_SIZE)]
  ];
  output.replaceChildren(...rows.map(([label, format]) => {
    const tr = document.createElement('tr');
    const title = document.createElement('th');
    title.scope = 'row';
    title.textContent = label;
    tr.append(title);
    for (const result of totals) {
      const cell = document.createElement('td');
      cell.textContent = format(result);
      tr.append(cell);
    }
    return tr;
  }));
  summary.textContent = '試算完了。可児の2連勝率は ' + percent(totals[0].secondWins, SAMPLE_SIZE)
    + '、'+rivalName+'は ' + percent(totals[1].secondWins, SAMPLE_SIZE) + ' です。';
}

function calculate() {
  const config = Object.fromEntries(new FormData(form));
  for (const input of form.querySelectorAll('input[type="number"]')) {
    config[input.name] = input.valueAsNumber;
  }
  render(config);
}

form.addEventListener('submit', event => {
  event.preventDefault();
  calculate();
});

async function loadMatchups() {
  const [database, formations] = await Promise.all(
    ['database.json','formations.json'].map(async file => {
      const response = await fetch('../../assets/'+file);
      if (!response.ok) throw new Error('武将データを取得できません');
      return response.json();
    })
  );
  const generals = new Map(database.generals.map(general => [general.id,general]));
  const teams = new Map(formations.formations.filter(team => team.members?.length).map(team => [team.id,team]));
  const sortedGenerals = [...generals.values()].sort((a,b)=>a.name.localeCompare(b.name,'ja'));
  for(const select of [supportGeneral,rivalGeneral]){
    select.append(...sortedGenerals.filter(g=>!['可児才蔵','馬場信春'].includes(g.name)).map(general=>new Option(general.name,general.id)));
  }
  const teamOptions=[...teams.values()].sort((a,b)=>b.season-a.season).map(team=>
    new Option('S'+team.season+' '+team.members.map(member=>member.general_name).join('・'),team.id));
  enemyFormation.append(...teamOptions);

  const stat=(general,attribute)=>general?.stats?.find(row=>row.attribute===attribute)?.level50;
  function updateControls(){
    const ready=[enemyFormation,enemyGeneral,supportGeneral,rivalGeneral].every(select=>select.value);
    run.disabled=!ready;
    useStats.disabled=!ready;
    matchupStatus.textContent=ready?'能力から概算を入れるか、戦報の実測ダメージを入力してください。':'対戦相手と味方を選択してください。';
  }
  enemyFormation.addEventListener('change',()=>{
    const team=teams.get(enemyFormation.value);
    enemyGeneral.replaceChildren(new Option('武将を選択',''));
    if(team){
      enemyGeneral.append(...team.members.filter(member=>generals.has(member.general_id))
        .map(member=>new Option(member.general_name,member.general_id)));
      if(enemyGeneral.options.length>1)enemyGeneral.selectedIndex=1;
    }
    updateControls();
  });
  for(const select of [enemyGeneral,supportGeneral,rivalGeneral])select.addEventListener('change',updateControls);
  useStats.addEventListener('click',()=>{
    const target=generals.get(enemyGeneral.value);
    const kani=sortedGenerals.find(general=>general.name==='可児才蔵');
    const rival=generals.get(rivalGeneral.value);
    const support=generals.get(supportGeneral.value);
    const targetDefense=stat(target,'統率');
    const inputs=form.elements;
    const setDamage=(field,attacker,defense,troops)=>{
      const valor=stat(attacker,'武勇');
      if(Number.isFinite(valor)&&Number.isFinite(defense)&&Number.isFinite(troops)){
        inputs[field].value=Math.max(0,Math.round(DamageMath.base(valor,defense,troops)));
      }
    };
    for(const [field,attacker] of [['kaniBase',kani],['rivalBase',rival],['support',support]]){
      setDamage(field,attacker,targetDefense,inputs.allies.valueAsNumber);
    }
    setDamage('incoming',target,stat(kani,'統率'),inputs.enemy.valueAsNumber);
    for(const [field,attacker] of [['kaniOrder',kani],['rivalOrder',rival]]){
      const speed=stat(attacker,'速度'), opponentSpeed=stat(target,'速度');
      if(Number.isFinite(speed)&&Number.isFinite(opponentSpeed))inputs[field].value=speed>opponentSpeed?'before':'after';
    }
    matchupStatus.textContent='Lv50の武勇・統率から概算を入力しました。発動率、回復量、行動順は戦報に合わせて修正できます。';
  });
  updateControls();
}
loadMatchups().catch(()=>{matchupStatus.textContent='武将・編成データを読み込めませんでした。ページを再読み込みしてください。'});
