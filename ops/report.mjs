import { api } from './monitor.mjs';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function report(now = new Date(), request=api) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()-7));
  const end = new Date(start.getTime()+7*86400000);
  const range = start.toISOString()+'..'+new Date(end.getTime()-1).toISOString();
  const runs=[];
  for(let page=1;page<=10;page++) {
    const batch=request('actions/workflows/rate-checks.yml/runs?event=schedule&branch=main&per_page=100&created='+encodeURIComponent(range)+'&page='+page);
    runs.push(...batch.workflow_runs);
    if(runs.length >= batch.total_count) break;
    if(!batch.workflow_runs.length || page===10) throw new Error('Incomplete run history');
  }
  if(!runs.length) throw new Error('No scheduled checks to report');
  const rows=[];
  for(let day=start;day<end;day=new Date(day.getTime()+86400000)) {
    const date=day.toISOString().slice(0,10);
    const items=runs.filter(r=>r.created_at.startsWith(date));
    const passed=items.filter(r=>r.conclusion==='success').length;
    const failed=items.filter(r=>r.conclusion==='failure').length;
    rows.push([date,items.length,passed,failed,items.length-passed-failed].join(' | '));
  }
  return ['# Scheduled rate checks','','This report counts scheduled workflow runs for the last seven full UTC days. It excludes manual runs. A passing check alone does not establish coverage for every provider.','','Date (UTC) | Started | Passed | Failed | Other','--- | ---: | ---: | ---: | ---:',...rows,''].join('\n');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  writeFileSync('STATUS.md',report());
