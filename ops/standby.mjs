// Cron only. No website route, storage credentials or access to the private source.
import { createPrivateKey, sign } from 'node:crypto';
import { Buffer } from 'node:buffer';
const repo='ahmadbilalsem-blip/remitrush-rate-checks';
const root='/repos/'+repo;
const flows=root+'/actions/workflows/';
const files=['rate-checks.yml','runner-check.yml','watch.yml'];
function encode(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}
function jwt(env, now) {
  const iat=Math.floor(now/1000)-60;
  const token=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iat,exp:iat+540,iss:env.WATCH_CLIENT_ID});
  const key=createPrivateKey(env.WATCH_PRIVATE_KEY.replaceAll('\\n','\n'));
  return token+'.'+sign('RSA-SHA256',Buffer.from(token),key).toString('base64url');
}
async function request(token,path,method='GET',body) {
  const response=await fetch('https://api.github.com'+path,{
    method,redirect:'manual',signal:AbortSignal.timeout(15000),
    headers:{'User-Agent':'RemitRush-Rate-Standby','Accept':'application/vnd.github+json',
      'Content-Type':'application/json',...(token ? {Authorization:'Bearer '+token} : {})},
    body:body && JSON.stringify(body)
  });
  if (!response.ok) throw new Error('GitHub returned '+response.status);
  return response.status===204 ? null : response.json();
}
export async function check(call,now,repair=false) {
  const repoInfo=await call(root);
  if(repoInfo.id!==1505446220 || repoInfo.private || repoInfo.default_branch!=='main')
    throw new Error('Unexpected repository or visibility');
  const states=await Promise.all(files.map(name=>call(flows+name)));
  let count=0;
  for (let i=0;i<files.length;i++) {
    if (states[i].state!=='disabled_inactivity') continue;
    count++;
    if(repair) await call(flows+files[i]+'/enable','PUT');
  }
  if (![states[0],states[2]].every(f=>['active','disabled_inactivity'].includes(f.state)))
    return {inactive:count,paused:true};
  const history=await call(flows+'watch.yml/runs?branch=main&per_page=5');
  const last=history.workflow_runs[0];
  const late=!last || now-Date.parse(last.created_at)>90*60000;
  // The monitor checks freshness and the repository pause flag before requesting any collection.
  if ((count || late) && repair && (!last || last.status==='completed' && last.conclusion!=='skipped'))
    await call(flows+'watch.yml/dispatches','POST',{ref:'main',inputs:{recover:true}});
  return {inactive:count,late,repair};
}
export async function tick(env,now=Date.now(),send=request) {
  if(!env.WATCH_CLIENT_ID && !env.WATCH_PRIVATE_KEY && env.RECOVERY_ENABLED!=='true') {
    return check(path=>send(null,path),now,false);
  }
  if(!env.WATCH_CLIENT_ID || !env.WATCH_PRIVATE_KEY) throw new Error('Missing standby app');
  const auth=jwt(env,now);
  const installation=await send(auth,root+'/installation');
  if(installation.account?.login!=='ahmadbilalsem-blip' || !Number.isSafeInteger(installation.id))
    throw new Error('Unexpected app installation');
  const session=await send(auth,'/app/installations/'+installation.id+'/access_tokens','POST',
    {repository_ids:[1505446220],permissions:{actions:'write'}});
  if(!session.token) throw new Error('No installation token');
  const call=(...args)=>send(session.token,...args);
  try {
    return await check(call,now,env.RECOVERY_ENABLED==='true');
  } finally {
    await call('/installation/token','DELETE');
  }
}
export default {
  async scheduled(event,env) {
    const status=await tick(env);
    console.log(JSON.stringify(status));
    if (!status.paused && !status.repair && (status.inactive || status.late))
      throw new Error('Check public rate schedules. Standby is in observation mode.');
  }
};
