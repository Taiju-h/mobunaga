<?php
declare(strict_types=1);
/* Server-only worker. No web access, no credentials in Git. */
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
define('SORA_ADMIN',true);
require __DIR__.'/../api/sorakyokai.php';
const REPORT_REPO='Taiju-h/sorakyokai-reports';
const REPORT_CONFIG='/var/www/.sorakyokai-github.ini';
const REPORT_BRANCH='main';
const REPORT_INDEX='queue/index.json';
const REPORT_RESULTS='results/index.json';
const CHUNK_BYTES=360000;

function report_json(mixed $value):string{return json_encode($value,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_PRETTY_PRINT|JSON_THROW_ON_ERROR)."\n";}
function report_config():array{
 if(!is_readable(REPORT_CONFIG))throw new RuntimeException('GitHub設定ファイルがありません: '.REPORT_CONFIG);
 $ini=parse_ini_file(REPORT_CONFIG,true,INI_SCANNER_RAW);$c=$ini['github']??[];$token=trim((string)($c['token']??''));
 if($token===''||preg_match('/[\r\n]/',$token))throw new RuntimeException('GitHubトークンが未設定です');
 return ['token'=>$token];
}
final class ReportGit{
 public function __construct(private string $token){}
 private function request(string $method,string $path,?array $body=null,bool $allowMissing=false):?array{
  if(!function_exists('curl_init'))throw new RuntimeException('PHP curl拡張が必要です');
  $ch=curl_init('https://api.github.com/repos/'.REPORT_REPO.$path);
  curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_CUSTOMREQUEST=>$method,CURLOPT_CONNECTTIMEOUT=>10,CURLOPT_TIMEOUT=>60,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_HTTPHEADER=>['Accept: application/vnd.github+json','Authorization: Bearer '.$this->token,'User-Agent: mobunaga-sorakyokai-sync','X-GitHub-Api-Version: 2022-11-28','Content-Type: application/json']]);
  if($body!==null)curl_setopt($ch,CURLOPT_POSTFIELDS,json_encode($body,JSON_THROW_ON_ERROR));
  $raw=curl_exec($ch);$status=(int)curl_getinfo($ch,CURLINFO_RESPONSE_CODE);curl_close($ch);
  if($raw===false)throw new RuntimeException('GitHubに接続できません');
  if($status===404&&$allowMissing)return null;
  if($status<200||$status>=300)throw new RuntimeException('GitHub API HTTP '.$status.' ('.$method.' '.$path.')');
  $d=json_decode($raw,true,64,JSON_THROW_ON_ERROR);if(!is_array($d))throw new RuntimeException('GitHub応答が不正です');return $d;
 }
 public function verifyPrivate():void{
  $d=$this->request('GET','');
  if(($d['full_name']??'')!==REPORT_REPO||($d['private']??false)!==true||($d['visibility']??'')!=='private'||($d['archived']??false))throw new RuntimeException('指定された非公開リポジトリを確認できません。転送を中止しました。');
  if(($d['default_branch']??'')!==REPORT_BRANCH)throw new RuntimeException('保管リポジトリの既定ブランチをmainにしてください');
  $this->request('GET','/branches/'.REPORT_BRANCH);
 }
 private function path(string $path):string{return '/contents/'.implode('/',array_map('rawurlencode',explode('/',$path)));}
 public function get(string $path):?array{return $this->request('GET',$this->path($path).'?ref='.REPORT_BRANCH,null,true);}
 public function readJson(string $path,?array $file=null):?array{
  $file=$file??$this->get($path);if($file===null)return null;
  if(($file['encoding']??'')!=='base64')throw new RuntimeException('JSONを取得できません: '.$path);
  $s=base64_decode(preg_replace('/\s+/','',(string)$file['content']),true);if($s===false)throw new RuntimeException('JSONの復号に失敗しました: '.$path);
  $d=json_decode($s,true,64,JSON_THROW_ON_ERROR);if(!is_array($d))throw new RuntimeException('JSONの形式が不正です: '.$path);return $d;
 }
 public function put(string $path,string $bytes,?array $known=null):bool{
  $file=$known??$this->get($path);
  $sha=sha1('blob '.strlen($bytes)."\0".$bytes);
  if(($file['sha']??null)===$sha)return false;
  $body=['message'=>'Sync private battle report: '.$path,'content'=>base64_encode($bytes),'branch'=>REPORT_BRANCH];
  if(isset($file['sha']))$body['sha']=$file['sha'];
  $r=$this->request('PUT',$this->path($path),$body);
  if(($r['content']['sha']??null)!==$sha)throw new RuntimeException('書き込み後のSHA検証に失敗しました: '.$path);
  return true;
 }
}
function import_results(PDO $pdo,ReportGit $git):int{
 $doc=$git->readJson(REPORT_RESULTS);if($doc===null)return 0;
 if(($doc['schema']??null)!==1||!is_array($doc['items']??null)||!array_is_list($doc['items']))throw new RuntimeException('results/index.json の形式が不正です');
 $done=0;$seen=[];$errors=0;
 foreach($doc['items'] as $item){try{
  if(!is_array($item))throw new RuntimeException('結果形式が不正です');
  $id=filter_var($item['id']??null,FILTER_VALIDATE_INT);$sha=(string)($item['sha256']??'');
  if(!$id||$id<1||isset($seen[$id])||!preg_match('/^[a-f0-9]{64}$/D',$sha))throw new RuntimeException('受付番号またはSHAが不正です');
  $seen[$id]=true;
  $q=$pdo->prepare('SELECT status,payload,SHA2(photo,256) AS sha256 FROM sora_submissions WHERE id=?');$q->execute([$id]);$r=$q->fetch();
  if(!$r)throw new RuntimeException('受付番号が存在しません: '.$id);
  if($r['status']!=='pending')continue; // already applied or removed by administrator
  if((sora_payload((string)$r['payload'])['kind']??'')==='battle')continue; // preserve battle report; manual approval
  if(!is_string($r['sha256'])||!hash_equals($r['sha256'],$sha))throw new RuntimeException('画像SHA不一致: '.$id);
  $decision=$item['decision']??'publish';
  if($decision==='skip'){
   $reason=trim((string)($item['reason']??''));if($reason==='')throw new RuntimeException('除外理由がありません: '.$id);
   $q=$pdo->prepare("UPDATE sora_submissions SET status='rejected',reviewed_at=NOW() WHERE id=? AND status='pending' AND SHA2(photo,256)=?");
   $q->execute([$id,$sha]);
  }elseif($decision==='publish'){
   $data=sora_validate(is_array($item['data']??null)?$item['data']:[],true);
   $q=$pdo->prepare("UPDATE sora_submissions SET payload=?,status='approved',reviewed_at=NOW() WHERE id=? AND status='pending' AND SHA2(photo,256)=?");
   $q->execute([report_json($data),$id,$sha]);
  }else throw new RuntimeException('不正な処理種別: '.$id);
  $done+=$q->rowCount();
 }catch(Throwable $e){$errors++;fwrite(STDERR,'結果の適用保留: '.$e->getMessage()."\n");}}
 if($errors)fwrite(STDERR,$errors."件は未処理として保持しました。\n");
 return $done;
}
function export_queue(PDO $pdo,ReportGit $git):array{
 $prevFile=$git->get(REPORT_INDEX);$prev=$prevFile?$git->readJson(REPORT_INDEX,$prevFile):null;$cached=[];
 foreach(($prev['items']??[]) as $item){if(is_array($item)&&isset($item['id'],$item['sha256'],$item['parts']))$cached[(int)$item['id']]=$item;}
 $rows=$pdo->query("SELECT id,payload,created_at,photo_mime,OCTET_LENGTH(photo) AS bytes,SHA2(photo,256) AS sha256 FROM sora_submissions WHERE status='pending' AND photo IS NOT NULL ORDER BY id")->fetchAll();
 $q=$pdo->prepare("SELECT photo FROM sora_submissions WHERE id=? AND status='pending' AND SHA2(photo,256)=?");
 $items=[];$uploaded=0;$failed=0;
 foreach($rows as $r){try{
  if((sora_payload((string)$r['payload'])['kind']??'')==='battle')continue; // administrator reviews battle evidence directly
  $id=(int)$r['id'];$sha=(string)$r['sha256'];$mime=(string)$r['photo_mime'];$ext=['image/jpeg'=>'jpg','image/png'=>'png','image/webp'=>'webp'][$mime]??null;
  if(!$ext||!preg_match('/^[a-f0-9]{64}$/D',$sha))throw new RuntimeException('画像形式が不正です: '.$id);
  $old=$cached[$id]??null;$parts=[];$encoding='binary';
  if($old&&$old['sha256']===$sha&&is_array($old['parts'])&&count($old['parts'])>0){$parts=$old['parts'];$encoding=$old['encoding']??'binary';}
  else{
   $q->execute([$id,$sha]);$bytes=$q->fetchColumn();if(!is_string($bytes)||!hash_equals($sha,hash('sha256',$bytes)))throw new RuntimeException('画像を再取得できません: '.$id);
   $prefix='queue/images/report-'.$id.'-'.substr($sha,0,16);
   if(strlen($bytes)<=700000){$path=$prefix.'.'.$ext;$uploaded+=(int)$git->put($path,$bytes);$parts[]=$path;}
   else{$encoding='base64-chunks';$n=(int)ceil(strlen($bytes)/CHUNK_BYTES);for($i=0;$i<$n;$i++){$path=$prefix.'/part-'.sprintf('%03d',$i+1).'.b64';$uploaded+=(int)$git->put($path,base64_encode(substr($bytes,$i*CHUNK_BYTES,CHUNK_BYTES)));$parts[]=$path;}}
  }
  $d=sora_payload((string)$r['payload']);
  $items[]=['id'=>$id,'created_at'=>$r['created_at'],'sha256'=>$sha,'mime'=>$mime,'bytes'=>(int)$r['bytes'],'encoding'=>$encoding,'parts'=>$parts,'hint'=>['player'=>$d['player']??'','author'=>$d['author']??'','note'=>$d['note']??'']];
 }catch(Throwable $e){$failed++;fwrite(STDERR,'画像転送保留: '.$e->getMessage()."\n");}}
 $git->put(REPORT_INDEX,report_json(['schema'=>1,'items'=>$items]),$prevFile);
 return ['pending_db'=>count($rows),'available_in_git'=>count($items),'uploaded_files'=>$uploaded,'failed'=>$failed];
}
try{
 $cfg=report_config();$lock=fopen(REPORT_CONFIG,'r');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB)){fwrite(STDERR,"同期処理が実行中です。\n");exit(0);}
 $git=new ReportGit($cfg['token']);$git->verifyPrivate();$pdo=sora_db();
 if(in_array('--check',$argv,true)){echo report_json(['private_repository'=>REPORT_REPO,'database'=>'ok','pending_photos'=>(int)$pdo->query("SELECT COUNT(*) FROM sora_submissions WHERE status='pending' AND photo IS NOT NULL")->fetchColumn()]);exit;}
 $imported=0;try{$imported=import_results($pdo,$git);}catch(Throwable $e){fwrite(STDERR,'結果取り込み保留: '.$e->getMessage()."\n");}
 $result=export_queue($pdo,$git);$result['applied_results']=$imported;echo report_json($result);exit($result['failed']?1:0);
}catch(Throwable $e){fwrite(STDERR,'同期失敗: '.$e->getMessage()."\n");exit(1);}
