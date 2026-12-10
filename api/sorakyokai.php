<?php
declare(strict_types=1);
const SORA_CFG='/var/www/.nobunaga-db.ini';
function sora_out(int $status,array $data):never{http_response_code($status);header('Content-Type: application/json; charset=utf-8');header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');echo json_encode($data,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_INVALID_UTF8_SUBSTITUTE);exit;}
function sora_config():array{$ini=is_readable(SORA_CFG)?parse_ini_file(SORA_CFG,true,INI_SCANNER_RAW):false;$c=$ini['mysql']??[];if(empty($c['database'])||empty($c['user'])||!array_key_exists('password',$c))throw new RuntimeException('DB設定を確認してください');return $c;}
function sora_db():PDO{$c=sora_config();$sock=trim((string)($c['unix_socket']??''));$dsn=$sock!==''?'mysql:unix_socket='.$sock.';dbname='.$c['database'].';charset=utf8mb4':'mysql:host='.($c['host']??'localhost').';port='.($c['port']??3306).';dbname='.$c['database'].';charset=utf8mb4';$pdo=new PDO($dsn,(string)$c['user'],(string)$c['password'],[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);$pdo->exec("SET time_zone = '+09:00'");try{$pdo->query('SELECT id FROM sora_submissions LIMIT 0');}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;$pdo->exec("CREATE TABLE IF NOT EXISTS sora_submissions (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, payload MEDIUMTEXT NOT NULL, status VARCHAR(16) NOT NULL DEFAULT 'pending', photo LONGBLOB NULL, photo_mime VARCHAR(32) NULL, ip_hash CHAR(64) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, reviewed_at TIMESTAMP NULL, INDEX(status,id), INDEX(ip_hash,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");}return $pdo;}
function sora_text(mixed $v,int $max):string{if(!is_string($v))return '';$v=trim($v);if(strlen($v)>$max*4||!preg_match('//u',$v)|| (function_exists('mb_strlen')&&mb_strlen($v,'UTF-8')>$max))throw new InvalidArgumentException('入力が長すぎるか不正です');return $v;}
function sora_num(mixed $v,int $max):?int{if($v===null||$v==='')return null;$n=filter_var($v,FILTER_VALIDATE_INT,['options'=>['min_range'=>0,'max_range'=>$max]]);if($n===false)throw new InvalidArgumentException('数値が範囲外です');return (int)$n;}
function sora_rarities():array{static $map=null;if($map!==null)return $map;$map=[];$raw=@file_get_contents(__DIR__.'/../assets/database.json');$db=$raw?json_decode($raw,true):[];foreach(($db['generals']??[]) as $g){if(isset($g['name'],$g['rarity']))$map[$g['name']]=(int)$g['rarity'];}foreach(['柳生宗厳','島津義久','龍造寺隆信','相良義陽','上泉信綱'] as $n)$map[$n]=5;return $map;}
function sora_validate(array $d,bool $publishing=false):array{
 $kind=sora_text($d['kind']??'',20);if(!in_array($kind,['comment','add','edit','photo','battle'],true))throw new InvalidArgumentException('投稿種別が不正です');
 $player=sora_text($d['player']??'',80);$author=sora_text($d['author']??'',80)?:'匿名';$note=sora_text($d['note']??'',1500);$reading=sora_text($d['reading']??'',100);$troop=sora_text($d['troop']??'',20);
 if($troop!==''&&!in_array($troop,['騎馬','弓','鉄砲','槍','兵器'],true))throw new InvalidArgumentException('兵種が不正です');
 $units=[];foreach(($d['units']??[]) as $u){if(!is_array($u)||count($units)>=3)throw new InvalidArgumentException('武将情報が不正です');$name=sora_text($u['name']??'',60);$role=sora_text($u['role']??'',10);if(!in_array($role,['','大将','副将'],true))throw new InvalidArgumentException('役割が不正です');$tactics=[];foreach(($u['tactics']??[]) as $t){if(count($tactics)>=3)throw new InvalidArgumentException('戦法は3件までです');$tactics[]=sora_text($t,80);}$units[]=['name'=>$name,'role'=>$role,'level'=>sora_num($u['level']??null,99),'rank'=>sora_num($u['rank']??null,5),'tactics'=>$tactics];}
 if($kind!=='photo'&&$player==='')throw new InvalidArgumentException('プレイヤー名を入力してください');
 if($kind==='comment'&&$note==='')throw new InvalidArgumentException('コメントを入力してください');
 if(in_array($kind,['add','edit'],true)){if(count($units)!==3||count(array_filter(array_column($units,'name')))!==3||count(array_unique(array_column($units,'name')))!==3)throw new InvalidArgumentException('異なる武将3名を入力してください');if($kind==='add'&&$reading==='')$reading='未確認';
 if($player==='いろは')throw new InvalidArgumentException('このプレイヤーは掲載対象外です');
 $known=sora_rarities();$low=true;foreach($units as $u){if(!isset($known[$u['name']])||$known[$u['name']]>4)$low=false;if(preg_match('/未確認|空き枠|未編成/u',$u['name']))throw new InvalidArgumentException('武将3名を確定してください');if($u['rank']!==null&&isset($known[$u['name']])&&$u['rank']>$known[$u['name']])throw new InvalidArgumentException('赤凸数が範囲外です');}if($low)throw new InvalidArgumentException('紫以下のみの編成は掲載対象外です');}
 if($publishing&&$kind==='photo')throw new InvalidArgumentException('写真を確認し、コメント・編成追加・編成追記のいずれかに変更してください');
 if($kind==='battle'){
  if(count($units)!==3||count(array_filter(array_column($units,'name')))!==3||count(array_unique(array_column($units,'name')))!==3)throw new InvalidArgumentException('対象の敵武将3名を指定してください');
  if($player==='いろは')throw new InvalidArgumentException('このプレイヤーは掲載対象外です');
  foreach($units as $u){if(preg_match('/未確認|空き枠|未編成/u',$u['name']))throw new InvalidArgumentException('敵武将を確定してください');}
  $outcome=sora_text($d['outcome']??'',24);
  if(!in_array($outcome,['win','damage','template_fail'],true))throw new InvalidArgumentException('戦闘結果を指定してください');
  $own=sora_text($d['own']??'',400);if($own==='')throw new InvalidArgumentException('使用した自軍編成を入力してください');
  $template=sora_text($d['template']??'',100);
  if($outcome==='template_fail'&&$template==='')throw new InvalidArgumentException('削れなかった場合はテンプレ編成名を入力してください');
  if($outcome!=='template_fail')$template='';
  $damage=$outcome==='damage'?sora_num($d['damage']??null,100):null;
  if($damage!==null&&($damage<1||$damage>=100))throw new InvalidArgumentException('削減率は1〜99%で入力してください');
  return compact('kind','player','author','note','reading','troop','units','outcome','own','template','damage');
 }
 return compact('kind','player','author','note','reading','troop','units');
}
function sora_origin():bool{$origin=(string)($_SERVER['HTTP_ORIGIN']??'');$host=strtolower((string)($_SERVER['HTTP_HOST']??''));$u=parse_url($origin);if(!is_array($u)||!isset($u['host'],$u['scheme']))return false;$port=isset($u['port'])?':'.$u['port']:'';return hash_equals($host,strtolower($u['host'].$port))&&in_array($u['scheme'],['https','http'],true);}
function sora_payload(string $s):array{$d=json_decode($s,true,32,JSON_THROW_ON_ERROR);if(!is_array($d))throw new InvalidArgumentException('投稿データが不正です');return $d;}
function sora_submission_status(array $data,bool $hasPhoto):string{return $data['kind']==='battle'||(!$hasPhoto&&$data['kind']!=='photo')?'approved':'pending';}
function sora_public_battle_photo(array $data,string $status,?string $mime):bool{return $status==='approved'&&($data['kind']??'')==='battle'&&in_array($mime,['image/jpeg','image/png','image/webp'],true);}
if(defined('SORA_ADMIN'))return;
try{
 $pdo=sora_db();$method=$_SERVER['REQUEST_METHOD']??'GET';
 if($method==='GET'&&isset($_GET['battle_photo'])){
  $id=filter_var($_GET['battle_photo'],FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
  if($id===false)sora_out(404,['ok'=>false,'error'=>'画像がありません']);
  $q=$pdo->prepare("SELECT payload,status,photo_mime,photo FROM sora_submissions WHERE id=? AND status='approved' AND photo IS NOT NULL");$q->execute([$id]);$r=$q->fetch();
  if(!$r||!sora_public_battle_photo(sora_payload($r['payload']),$r['status'],$r['photo_mime'])||!is_string($r['photo']))sora_out(404,['ok'=>false,'error'=>'画像がありません']);
  header('Content-Type: '.$r['photo_mime']);header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');header("Content-Security-Policy: default-src 'none'; sandbox");header('Cross-Origin-Resource-Policy: same-origin');header('Content-Length: '.strlen($r['photo']));echo $r['photo'];exit;
 }
 if($method==='GET'){$s=$pdo->query("SELECT id,payload,created_at,COALESCE(reviewed_at,created_at) AS updated_at,photo_mime,photo IS NOT NULL AS has_photo FROM sora_submissions WHERE status='approved' ORDER BY COALESCE(reviewed_at,created_at) ASC,id ASC");$items=[];foreach($s as $r){$d=sora_payload($r['payload']);$items[]=['id'=>(int)$r['id'],'created_at'=>$r['created_at'],'updated_at'=>$r['updated_at'],'data'=>$d,'has_battle_photo'=>(bool)$r['has_photo']&&sora_public_battle_photo($d,'approved',$r['photo_mime'])];}sora_out(200,['ok'=>true,'items'=>$items]);}
 if($method!=='POST')sora_out(405,['ok'=>false,'error'=>'Method Not Allowed']);
 if(!sora_origin())sora_out(403,['ok'=>false,'error'=>'送信元を確認できません']);
 if(!empty($_POST['website']))sora_out(400,['ok'=>false,'error'=>'送信できません']);
 $data=sora_validate(sora_payload((string)($_POST['payload']??'')));$photo=null;$mime=null;
 $f=$_FILES['photo']??null;
 if(is_array($f)&&($f['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_NO_FILE){if($f['error']!==UPLOAD_ERR_OK||$f['size']>8*1024*1024||!is_uploaded_file($f['tmp_name']))throw new InvalidArgumentException('写真は8MB以下で送信してください');$info=@getimagesize($f['tmp_name']);$mime=$info['mime']??'';if(!in_array($mime,['image/jpeg','image/png','image/webp'],true)||($info[0]??0)*($info[1]??0)>40000000)throw new InvalidArgumentException('JPEG・PNG・WebPの画像を選んでください');$photo=file_get_contents($f['tmp_name']);if($photo===false)throw new RuntimeException('写真を読み込めません');}
 if($data['kind']==='photo'&&$photo===null)throw new InvalidArgumentException('写真を選択してください');
 $c=sora_config();$salt=(string)($c['ip_salt']??'');if(strlen($salt)<32)throw new RuntimeException('投稿制限の設定が必要です');
 $hash=hash('sha256',$salt.'|'.($_SERVER['REMOTE_ADDR']??''));$q=$pdo->prepare('SELECT COUNT(*) FROM sora_submissions WHERE ip_hash=? AND created_at>=NOW()-INTERVAL 10 MINUTE');$q->execute([$hash]);if((int)$q->fetchColumn()>=120){header('Retry-After: 600');sora_out(429,['ok'=>false,'error'=>'10分間に120件の投稿上限に達しました。少し時間をおいて再投稿してください。']);}
 $status=sora_submission_status($data,$photo!==null);
 $q=$pdo->prepare("INSERT INTO sora_submissions(payload,photo,photo_mime,ip_hash,status) VALUES(?,?,?,?,?)");$q->bindValue(1,json_encode($data,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR));$q->bindValue(2,$photo,$photo===null?PDO::PARAM_NULL:PDO::PARAM_LOB);$q->bindValue(3,$mime);$q->bindValue(4,$hash);$q->bindValue(5,$status);$q->execute();$id=(int)$pdo->lastInsertId();if($status==='pending'&&$photo!==null&&is_file('/run/sorakyokai-sync/trigger')){@file_put_contents('/run/sorakyokai-sync/trigger','photo '.$id."\n",LOCK_EX);}sora_out(201,['ok'=>true,'id'=>$id,'status'=>$status,'message'=>$status==='approved'?'投稿を公開しました。':'スクショを保管しました。管理者の確認後に反映します。']);
}catch(InvalidArgumentException|JsonException $e){sora_out(400,['ok'=>false,'error'=>$e->getMessage()]);}catch(Throwable $e){error_log('sorakyokai: '.$e->getMessage());sora_out(503,['ok'=>false,'error'=>'投稿データベースを利用できません。管理者にお問い合わせください。']);}
