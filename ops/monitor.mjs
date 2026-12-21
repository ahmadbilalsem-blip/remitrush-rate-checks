import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const repo = 'ahmadbilalsem-blip/remitrush-rate-checks';
const hour = 3600000;
const workflow = 'actions/workflows/rate-checks.yml';
const published = 'Publish eligible rates and verify the production snapshot';
const setup = /^(Set up job|Run actions\/setup-python@|Prepare isolated dependencies)/;

export function api(path, body) {
  const args = ['api', 'repos/' + repo + '/' + path];
  if (body) args.push('--method','POST','--input','-');
  const text = execFileSync('gh', args, {
    input: body ? JSON.stringify(body) : undefined, encoding:'utf8', maxBuffer:8*1024*1024,
    timeout:25000, stdio:['pipe','pipe','pipe']
  });
  return text ? JSON.parse(text) : null;
}

export function readLive() {
  const raw = execFileSync('curl',['-fsS','--retry','2','--max-time','15',
    'https://remitrush.com/api/health'], {encoding:'utf8',timeout:55000});
  const health = JSON.parse(raw);
  if (health.status !== 'ok' || !health.activeSnapshot || health.pricingStorage !== 'r2') {
    throw new Error('Live storage is unavailable');
  }
  return health.snapshotId;
}

export function inspect({request=api, live=readLive, now=Date.now(), expiry}={}) {
  const problems = [];
  const state = request(workflow).state;
  if (state !== 'active') return {problems:['Collection workflow is disabled.'], retry:null};
  const runs = request(workflow + '/runs?branch=main&per_page=75').workflow_runs;
  const id = /^(wise|direct)-(\d+)-(\d+)$/.exec(live());
  if (!id) return {problems:['Unrecognized production snapshot.'],retry:null};
  const cache = new Map();
  function job(run) {
    if (!cache.has(run.id)) {
      const job = request('actions/runs/' + run.id + '/jobs').jobs.find(j=>j.name==='validate');
      if (!job) throw new Error('Validation job unavailable');
      cache.set(run.id,job);
    }
    return cache.get(run.id);
  }
  const success = (run, step) => job(run).steps.some(s=>s.name===step && s.conclusion==='success');
  const liveRun = runs.find(r=>String(r.id)===id[2] && String(r.run_attempt)===id[3]);
  const running = runs.some(r=>r.status!=='completed');
  if (liveRun && liveRun.status !== 'completed') return {problems, retry:null, pending:true};
  const relevant = runs.filter(r=>r.status==='completed' &&
    (/^(daily|hourly) live /.test(r.display_title) || r.display_title==='Validate rate snapshots'));
  // Recognize verified runs created before the scope was included in run titles.
  const good = [];
  let daily;
  for (const r of relevant) {
    if (r.conclusion!=='success' || /^hourly /.test(r.display_title) && good.length) continue;
    if (!success(r,published)) continue;
    good.push(r);
    if (success(r,'Check scheduled direct quotes')) { daily=r; break; }
    if (good.length>30) break;
  }
  const latest=good[0];
  const age = r => r ? now-Date.parse(r.updated_at) : Infinity;
  const stale = age(liveRun) >= 3*hour;
  const missed = age(daily) >= 27*hour;
  const mismatch = !liveRun || latest?.id!==liveRun.id || !success(liveRun,published);
  if (stale) problems.push('Live snapshot is at least three hours old or outside recent run history.');
  if (missed) problems.push('No confirmed daily publication in 27 hours.');
  if (mismatch) problems.push('The live snapshot does not match the most recent verified publication.');
  if (latest) {
    const annotations = request('check-runs/'+job(latest).id+'/annotations');
    if (annotations.some(a=>a.message.startsWith('History incomplete'))) problems.push('Check private pricing history.');
    if (annotations.some(a=>a.message.startsWith('Route gap after refresh:'))) problems.push('Live route coverage dropped.');
    if (annotations.some(a=>/token expires|App authentication failed|Incomplete GitHub App setup/i.test(a.message)))
      problems.push('Collector credential maintenance required.');
  }
  if (expiry && (!Number.isFinite(Date.parse(expiry)) || Date.parse(expiry)-now<=14*24*hour))
    problems.push('Review R2 expiration and rotate the bucket credential.');
  const lastDaily=relevant.find(r=>r.display_title.startsWith('daily live '));
  const failedDaily=lastDaily?.conclusion==='failure' && age(lastDaily)<age(daily);
  const last=relevant[0];
  const failed=failedDaily ? lastDaily : last?.conclusion==='failure' ? last : null;
  if (failed) problems.push(failedDaily?'Daily refresh failed.':'Most recent refresh failed.');
  const scope=missed || failedDaily ? 'daily':'hourly';
  const recentRecovery=relevant.some(r=>r.display_title.endsWith(' live recovery') && age(r)<6*hour);
  // Never repeat a refusal, an invalid dataset, an auth error or a failed write.
  const transient=failed && job(failed).steps.some(s=>s.conclusion==='failure' && setup.test(s.name));
  const canRetry = !running && !recentRecovery && !mismatch &&
    (failed ? transient && age(failed)>=10*60000 && !failed.display_title.endsWith(' recovery') :
      (missed || stale) && last?.conclusion==='success');
  return {problems,retry:canRetry ? scope:null};
}

export function monitor(options={}) {
  const result = inspect(options);
  if (result.retry && options.recover) {
    const request=options.request || api;
    if (request(workflow).state==='active' &&
      !request(workflow+'/runs?branch=main&per_page=10').workflow_runs.some(r=>r.status!=='completed')) {
      request(workflow+'/dispatches', {ref:'main', inputs:{scope:result.retry,publish:true,recovery:true}});
      result.dispatched=true;
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    const result=monitor({recover:process.argv.includes('--recover'),expiry:process.env.R2_EXPIRES_ON});
    if (result.dispatched) console.log('Queued one bounded recovery run.');
    for (const problem of result.problems) console.error('::error::'+problem);
    if (result.problems.length) process.exitCode=1;
    else console.log(result.pending?'A snapshot switch is in progress.':'The live snapshot and daily update are current.');
  } catch {
    console.error('::error::Could not verify live health or Actions history. No further dispatch attempted.');
    process.exitCode=1;
  }
}
