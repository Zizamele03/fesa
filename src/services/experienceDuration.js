import { clean, list } from './evidenceModel.js';

export function durationRequirement(text) {
  const match = clean(text).match(/\b(\d+(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*\d+(?:\.\d+)?)?\s*\+?\s*(years?|months?)\b/iu);
  if (!match) return null;
  const amount = Number(match[1]) * (/year/i.test(match[2]) ? 12 : 1);
  return Number.isFinite(amount) && amount >= 0 && amount <= 1200 ? {months:Math.ceil(amount),phrase:match[0]} : null;
}

const monthNames = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function monthBoundary(value, start) {
  const text = clean(value);
  let match = text.match(/^(\d{4})(?:[-/](\d{1,2})(?:[-/](\d{1,2}))?)?$/u);
  if (match) {
    const year=Number(match[1]), month=match[2] ? Number(match[2]) : (start ? 12 : 1);
    if (year<1900 || year>2100 || month<1 || month>12) return null;
    const day=match[3]?Number(match[3]):null;
    if(day!==null&&(day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate()))return null;
    return year*12+month-1+(start&&day!==1?1:0);
  }
  match=text.match(/^([a-zA-Z]+)\s+(\d{4})$/u);
  if (match) {
    const month=monthNames.indexOf(match[1].toLowerCase().slice(0,3));
    const year=Number(match[2]);
    return month>=0 && year>=1900 && year<=2100 ? year*12+month+(start?1:0) : null;
  }
  return null; // no ambiguous locale-dependent dates
}

// Conservative lower-bound months; a year-only start is conservatively the following January, a year-only
// end January of the stated year. Partial months aren't counted. Merge overlaps; never sum jobs
// twice. This measures documented role time, not individual skill tenure.
export function documentedRoleMonths(roles, now = new Date()) {
  const current=now.getUTCFullYear()*12+now.getUTCMonth();
  const intervals=[];
  let incomplete=false;
  for (const role of list(roles)) {
    const start=monthBoundary(role.startDate,true);
    const end=role.current===true && !clean(role.endDate) ? current :
      /^(?:present|current|ongoing)$/iu.test(clean(role.endDate)) ? current : monthBoundary(role.endDate,false);
    if (start===null || end===null || end<start || start>current || end>current) {incomplete=true;continue;}
    intervals.push([start,end]);
  }
  intervals.sort((a,b)=>a[0]-b[0]);
  const merged=[];
  for (const [start,end] of intervals) {
    const last=merged.at(-1);
    if (last && start<=last[1]) last[1]=Math.max(last[1],end);
    else merged.push([start,end]);
  }
  return {months:merged.reduce((n,[start,end])=>n+end-start,0),incomplete,intervals:merged};
}
