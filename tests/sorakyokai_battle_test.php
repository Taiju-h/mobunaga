<?php
declare(strict_types=1);
define('SORA_ADMIN',true);
require __DIR__.'/../api/sorakyokai.php';
$base=['kind'=>'battle','player'=>'試験','units'=>[['name'=>'甲','level'=>50],['name'=>'乙','level'=>50],['name'=>'丙','level'=>50]],'own'=>'自軍3名','outcome'=>'win'];
function check(bool $ok):void{if(!$ok)throw new RuntimeException('test failed');}
function reject(array $d):void{try{sora_validate($d); }catch(InvalidArgumentException $e){return;}throw new RuntimeException('expected rejection');}
check(sora_validate($base)['outcome']==='win');
check(sora_validate(array_replace($base,['outcome'=>'damage','damage'=>70]))['damage']===70);
check(sora_validate(array_replace($base,['outcome'=>'damage']))['damage']===null);
reject(array_replace($base,['outcome'=>'damage','damage'=>100]));
reject(array_replace($base,['outcome'=>'lose']));
reject(array_replace($base,['outcome'=>'template_fail']));
check(sora_validate(array_replace($base,['outcome'=>'template_fail','template'=>'定番A']))['template']==='定番A');
reject(array_replace($base,['own'=>'']));
reject(array_replace($base,['units'=>[]]));
check(sora_validate(['kind'=>'comment','player'=>'試験','note'=>'コメント'])['kind']==='comment');
check(sora_submission_status($base,true)==='approved');
check(sora_submission_status($base,false)==='approved');
check(sora_submission_status(['kind'=>'photo'],true)==='pending');
check(sora_submission_status(['kind'=>'comment'],false)==='approved');
check(sora_public_battle_photo($base,'approved','image/png'));
check(!sora_public_battle_photo($base,'pending','image/png'));
check(!sora_public_battle_photo($base,'deleted','image/png'));
check(!sora_public_battle_photo(['kind'=>'photo'],'approved','image/png'));
check(!sora_public_battle_photo($base,'approved','image/svg+xml'));
check(!sora_public_battle_photo($base,'approved',null));
echo "battle validation OK\n";
