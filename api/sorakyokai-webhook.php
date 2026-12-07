<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
function reply(int $status,string $message):never{http_response_code($status);echo json_encode(['ok'=>$status<300,'message'=>$message],JSON_UNESCAPED_UNICODE);exit;}
if(($_SERVER['REQUEST_METHOD']??'')!=='POST')reply(405,'POST required');
$secret=@file_get_contents('/var/www/.sorakyokai-webhook.secret');
if(!is_string($secret)||!preg_match('/^[a-f0-9]{64}$/D',trim($secret)))reply(503,'Webhook is not configured');
$raw=file_get_contents('php://input',false,null,0,2*1024*1024+1);
if(!is_string($raw)||strlen($raw)>2*1024*1024)reply(413,'Payload too large');
$signature=(string)($_SERVER['HTTP_X_HUB_SIGNATURE_256']??'');
if(!hash_equals('sha256='.hash_hmac('sha256',$raw,trim($secret)),$signature))reply(403,'Invalid signature');
try{$payload=json_decode($raw,true,32,JSON_THROW_ON_ERROR);}catch(Throwable $e){reply(400,'Invalid JSON');}
if(!is_array($payload)||($payload['repository']['full_name']??'')!=='Taiju-h/sorakyokai-reports'||($payload['repository']['private']??false)!==true)reply(403,'Unexpected repository');
$event=$_SERVER['HTTP_X_GITHUB_EVENT']??'';
if($event==='ping')reply(200,'Webhook connected');
if($event!=='push'||($payload['ref']??'')!=='refs/heads/main')reply(200,'Ignored');
$changed=false;
foreach(($payload['commits']??[]) as $commit){if(!is_array($commit))continue;foreach(['added','modified'] as $type){if(in_array('results/index.json',(array)($commit[$type]??[]),true))$changed=true;}}
if(!$changed)reply(200,'No result changes');
if(@file_put_contents('/run/sorakyokai-sync/trigger','results '.gmdate('c')."\n",LOCK_EX)===false)reply(503,'Sync signal unavailable');
reply(202,'Sync requested');
