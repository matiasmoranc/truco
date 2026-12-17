'use strict';
// How many saw and tapped each ad. The lobby banner and the ad wall of the Lobby Virtual send, per page load,
// a "view" for each ad they show and a "tap" when one is touched. "first" says this device had not sent that
// kind for that ad yet today, so viewers/tappers approximate different people (devices) per day.
// adsStats/daily/{day}/{ad}: {views,viewers,taps,tappers}. Test devices go to adsStatsTest.
// ad: an own ad of the banner (its id), a paid one ('req-'+its request id), or the invitation to advertise
// ('invite' in the banner, 'invite-bar1..3' on the wall).
const {uruguayDate}=require('./activity-service.cjs');
const AD=/^(?:[A-Za-z0-9_-]{1,40}|req-[A-Za-z0-9_-]{1,40}|invite(?:-bar[123])?)$/,KINDS={view:['views','viewers'],tap:['taps','tappers']};
const STATS_DAYS=90;
function adEventUpdates({events,now,increment}){
 if(!Array.isArray(events)||!events.length||events.length>30)throw new Error('Registro inválido.');
 const {day}=uruguayDate(now),out={};
 const add=(path,n)=>{out[path]=(out[path]||0)+n;};
 for(const e of events){
  const kind=KINDS[e?.kind];
  if(!kind||typeof e.ad!=='string'||!AD.test(e.ad)||typeof e.first!=='boolean')throw new Error('Registro inválido.');
  add(day+'/'+e.ad+'/'+kind[0],1);if(e.first)add(day+'/'+e.ad+'/'+kind[1],1);
 }
 return Object.fromEntries(Object.entries(out).map(([k,n])=>[k,increment(n)]));
}
// Totals per ad over the days given (newest days of adsStats/daily), plus each day's numbers.
function adStatsSummary(daily,days){
 const ads={};
 for(const day of days){
  for(const [ad,n] of Object.entries(daily?.[day]||{})){
   const a=ads[ad]||(ads[ad]={views:0,viewers:0,taps:0,tappers:0,days:{}});
   const row={views:Number(n?.views)||0,viewers:Number(n?.viewers)||0,taps:Number(n?.taps)||0,tappers:Number(n?.tappers)||0};
   for(const k of Object.keys(row))a[k]+=row[k];
   a.days[day]=row;
  }
 }
 return ads;
}
module.exports={adEventUpdates,adStatsSummary,STATS_DAYS,AD};
