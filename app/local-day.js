/* The calendar day of the person (owner decision, 2026-11-30): "today", week / month boundaries and the day shown for
 * a record that has only a timestamp follow ONE time zone — settings.timeZone (an IANA name) when it is set and valid,
 * otherwise the device's zone. Pure: reads nothing but the getter it is given, writes nothing.
 * Stored dates (recordedDate, practice date, lesson date …) are never recomputed or rewritten from this: a zone only
 * changes what "today" is and the day DERIVED for display from a timestamp; that derived day is never saved.
 *   zone()                 the zone in use
 *   deviceZone()           Intl's zone of this device ('UTC' when unknown)
 *   valid(name)            an IANA name this browser knows
 *   dayOf(ms, zone?)       'YYYY-MM-DD' of a millisecond time in the zone; '' without a positive time
 *   today(now?)            dayOf(now ?? Date.now())
 *   useSettings(getter)    where the setting is read from (the app passes () => VZ.db.settings?.timeZone)
 *   setZone(name|null)     a fixed zone over the setting (tests); null clears it */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.VzipLocalDay=api;})(typeof self!=='undefined'?self:globalThis,()=>{
'use strict';
const formats=new Map();
function format(zone){
 if(!formats.has(zone))formats.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}));
 return formats.get(zone);
}
function valid(name){
 if(typeof name!=='string'||!name.trim()||name.length>64)return false;
 try{format(name);return true;}catch{return false;}
}
function deviceZone(){
 try{const z=Intl.DateTimeFormat().resolvedOptions().timeZone;return valid(z)?z:'UTC';}catch{return 'UTC';}
}
let fixed=null,source=null;
function useSettings(getter){source=typeof getter==='function'?getter:null;}
function setZone(name){fixed=valid(name)?name:null;}
function configured(){
 if(fixed)return fixed;
 try{const z=source?.();return valid(z)?z:'';}catch{return '';}
}
const zone=()=>configured()||deviceZone();
function dayOf(ms,z){
 const n=Number(ms);
 if(ms==null||ms===''||typeof ms==='boolean'||!Number.isFinite(n)||n<=0)return '';
 const parts={};for(const p of format(valid(z)?z:zone()).formatToParts(new Date(n)))parts[p.type]=p.value;
 return parts.year+'-'+parts.month+'-'+parts.day;
}
const today=now=>dayOf(now==null?Date.now():now);
return {zone,deviceZone,valid,dayOf,today,useSettings,setZone,configured};
});
