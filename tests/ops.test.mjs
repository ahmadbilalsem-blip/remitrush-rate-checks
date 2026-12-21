import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monitor} from '../ops/monitor.mjs';
import {report} from '../ops/report.mjs';
import {check,tick} from '../ops/standby.mjs';
import {generateKeyPairSync} from 'node:crypto';
const now=Date.UTC(2026,11,21,14);
const ago=h=>new Date(now-3600000*h).toISOString();
const publish='Publish eligible rates and verify the production snapshot';
function simulate({hours=1,day=12,failed,active=false,gap=false,expiry,live='wise-2-1',recovery=false,recover=true}={}){
  const run=(id,type,h)=>({id,run_attempt:1,status:'completed',conclusion:'success',display_title:type+' live normal',updated_at:ago(h)});
  const runs=[run(2,'hourly',hours),run(1,'daily',day)];
  if(failed)runs.unshift({...run(3,'hourly',0.3),conclusion:'failure'});
  if(active)runs.unshift({...run(4,'hourly',0),status:'queued'});
  if(recovery)runs[0].display_title='hourly live recovery';
  const request=(path,body)=>{
    if(body){assert.ok(recover);assert.ok(path.endsWith('/dispatches'));assert.ok(body.inputs.recovery);return;}
    if(path.endsWith('yml'))return {state:'active'};
    if(path.includes('runs?'))return {workflow_runs:runs};
    if(path.includes('annotations'))return gap?[{message:'Route gap after refresh: missing'}]:[];
    const id=Number(path.split('/')[2]);
    const steps=[{name:publish,conclusion:'success'}];
    if(id===1)steps.push({name:'Check scheduled direct quotes',conclusion:'success'});
    if(id===3)steps.push({name:failed,conclusion:'failure'});
    return {jobs:[{name:'validate',id,steps}]};
  };
  return monitor({request,live:()=>live,now,recover,expiry});
}
test('current',()=>assert.deepEqual(simulate().problems,[]));
test('missing daily',()=>assert.equal(simulate({day:28}).retry,'daily'));
test('stale',()=>assert.equal(simulate({hours:4}).dispatched,true));
test('setup',()=>assert.ok(simulate({failed:'Prepare isolated dependencies'}).dispatched));
for(const opts of [{active:true},{failed:'Load the reviewed input adapter'},{failed:publish},{failed:'Check comparison estimates'},{live:'wise-1-1'},{recovery:true},{recover:false}]){
  test('no duplicate or unsafe retry '+JSON.stringify(opts),()=>assert.ok(!simulate({hours:4,...opts}).dispatched));
}
test('alerts',()=>assert.equal(simulate({gap:true,expiry:ago(-24)}).problems.length,2));
test('weekly aggregate',()=>assert.match(report(new Date(now),()=>({total_count:1,workflow_runs:[{created_at:ago(24),conclusion:'success'}]})),/2026-12-20 \| 1 \| 1/));
const changes=[];
async function fake(path,method){
  if(method){changes.push(method);return;}
  if(path.includes('runs?'))return {workflow_runs:[]};
  if(path.includes('workflows/'))return {state:path.endsWith('rate-checks.yml')?'disabled_inactivity':'active'};
  return {id:1505446220,private:false,default_branch:'main'};
}
test('standby runs read only by default and recovers inactivity only when enabled',async()=>{
  await check(fake,now);assert.deepEqual(changes,[]);
  await check(fake,now,true);assert.deepEqual(changes,['PUT','POST']);
  changes.length=0;
  await check((p,m)=>p.endsWith('.yml')?{state:'disabled_manually'}:fake(p,m),now,true);
  assert.deepEqual(changes,[]);
});
test('standby revokes temporary access',async()=>{
  const privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({type:'pkcs8',format:'pem'});
  await tick({WATCH_CLIENT_ID:'fixture',WATCH_PRIVATE_KEY:privateKey},now,async(token,p,m,b)=>{
    if(p.endsWith('/installation'))return {id:23,account:{login:'ahmadbilalsem-blip'}};
    if(p.endsWith('access_tokens')){assert.deepEqual(b.repository_ids,[1505446220]);return {token:'fixture'};}
    return fake(p,m);
  });
  assert.deepEqual(changes,['DELETE']);
});
test('public observation cannot write or run recovery without credentials',async()=>{
  const result=await tick({},now,async (token,path,method)=>{
    assert.equal(token,null);
    assert.equal(method,undefined);
    return fake(path);
  });
  assert.equal(result.inactive,1);
  assert.equal(result.repair,false);
  await assert.rejects(tick({RECOVERY_ENABLED:'true'},now),/Missing standby/);
});
test('recovery dispatches only the public monitor after a missed check',async()=>{
  const writes=[];
  let last={created_at:ago(2),status:'completed',conclusion:'success'};
  const call=async (path,method,body)=>{
    if(method)return writes.push([path,method,body]);
    if(path.includes('/runs?'))return {workflow_runs:[last]};
    if(path.endsWith('.yml'))return {state:'active'};
    return fake(path);
  };
  await check(call,now,true);
  assert.deepEqual(writes,[['/repos/ahmadbilalsem-blip/remitrush-rate-checks/actions/workflows/watch.yml/dispatches','POST',{ref:'main',inputs:{recover:true}}]]);
  writes.length=0;
  for (const update of [{status:'in_progress'},{conclusion:'skipped'},{created_at:ago(1)}]){
    last={created_at:ago(2),status:'completed',conclusion:'success',...update};
    await check(call,now,true);
  }
  assert.deepEqual(writes,[]);
});
test('standby refuses private or unexpected repositories before writing',async()=>{
  for(const change of [{private:true},{id:1},{default_branch:'testing'}]){
    await assert.rejects(check(async (path,method)=>{
      assert.equal(method,undefined);
      return {...await fake(path),...change};
    },now,true),/Unexpected repository/);
  }
});
test('standby rejects redirects without forwarding credentials',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls++;
    assert.equal(options.redirect,'manual');
    return new Response(null,{status:302,headers:{Location:'https://example.invalid/'}});
  });
  await assert.rejects(tick({},now),/GitHub returned 302/);
  assert.equal(calls,1);
});
