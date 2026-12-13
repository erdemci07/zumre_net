import {randomBytes,createHmac} from 'node:crypto'
import {digest,validToken,matchesSecret} from './rules.mjs'

const token=()=>randomBytes(32).toString('hex')
const sign=(seed,key)=>createHmac('sha256',key).update('english-device-v1:'+seed).digest('hex')
export function device(header,key){
 if(!validToken(key)||!/^Bearer [a-f0-9]{128}$/.test(header??''))return false
 const value=header.slice(7)
 return matchesSecret(value.slice(64),sign(value.slice(0,64),key))
}
// Only the original owner may issue a link. One live invitation per workspace.
export async function issue(ref,key){
 const nonce=randomBytes(16).toString('hex')
 const code=nonce+sign('invite:'+nonce,key).slice(0,32)
 await ref.set({hash:sign(code,key),expires:Date.now()+300000})
 return {code}
}
export async function redeem(db,ref,key,code){
 if(!validToken(code)||!validToken(key)||code.slice(32)!==sign('invite:'+code.slice(0,32),key).slice(0,32))return null
 return db.runTransaction(async tx=>{
  const ticket=(await tx.get(ref)).data()
  if(!ticket||!(ticket.expires>Date.now())||!matchesSecret(ticket.hash,sign(code,key)))return null
  tx.update(ref,{expires:0,hash:''})
  const seed=token()
  return {credential:seed+sign(seed,key)}
 })
}
const kinds=['rate','save','lesson','read','answer','reason','minutes','goal','duration','hour','task','strategy']
export function validLog(b){
 return Number.isSafeInteger(b.cursor)&&b.cursor>=0&&Array.isArray(b.events)&&b.events.length<=200&&
 b.events.every(e=>Array.isArray(e)&&e.length===5&&/^\d{13}-[a-f0-9-]{36}$/.test(e[0])&&/^\d{4}-\d\d-\d\d$/.test(e[1])&&kinds.includes(e[2])&&
 e.every(x=>typeof x==='string'&&x.length<=160)&&
 (!['hour','duration','goal','rate','minutes','answer','save'].includes(e[2])||
 ({hour:/^(?:[0-9]|1[0-9]|2[0-3])$/,duration:/^(30|60|90|120)$/,goal:/^(5|10|15|20|25|30)$/,rate:/^[0-3]$/,minutes:/^[1-9][0-9]?$/,answer:/^[01]$/,save:/^[01]$/})[e[2]].test(e[4])))&&
 (!b.push||validToken(b.push))
}
// Immutable pages. Event IDs make retries and offline edits idempotent on replay.
export async function journal(db,tx,meta,b){
 if(!b.events)return {}
 const head=meta.log??0
 if(b.cursor>head)throw Error('conflict')
 const end=Math.min(head,b.cursor+8)
 const pages=Array.from({length:end-b.cursor},(_,i)=>db.collection('studyLog').doc(String(b.cursor+i+1)))
 const events=[]
 for(const page of pages)events.push(...JSON.parse((await tx.get(page)).data().json))
 const push=b.push?db.collection('push').doc(digest(b.push)):null
 const sub=push?(await tx.get(push)).data():null
 const batch=digest(JSON.stringify(b.events))
 const write=b.events.length>0&&meta.lastBatch!==batch&&end===head
 if(write){
  tx.create(db.collection('studyLog').doc(String(head+1)),{json:JSON.stringify(b.events)})
  tx.set(db.collection('studyControl').doc('catalog'),{log:head+1,lastBatch:batch},{merge:true})
 }
 if(sub&&matchesSecret(sub.hash,digest(b.push))&&sub.coach!==true)tx.update(push,{coach:true})
 return {events,cursor:end+Number(write),more:end<head}
}
export function reminder(state,day,hour){
 if((state?.hour??19)!==hour)return null
 if(!state||state.day!==day)return 'Bugünkü çalışma planın hazır.'
 if(state.done.length===5)return null
 if(state.due&&!state.done.includes('review'))return 'Tekrar zamanı gelen '+state.due+' kartın var.'
 if(state.left&&!state.done.includes('words'))return 'Bugün '+state.left+' yeni kelime seni bekliyor.'
 if(!state.done.includes('grammar'))return state.weak?'Bağlaçları birlikte tekrar edelim.':'Bugünkü dil bilgisi dersin seni bekliyor.'
 return !state.done.includes('questions')?'Birlikte çıkmış soru çözelim.':'Kalan çalışmana kaldığın yerden devam et.'
}
export function validSummary(s){
 return s&&/^\d{4}-\d\d-\d\d$/.test(s.day)&&[s.left,s.due,s.hour].every(x=>Number.isInteger(x)&&x>=0&&x<=10000)&&s.hour<24&&typeof s.weak==='boolean'&&Array.isArray(s.done)&&s.done.length<=5&&s.done.every(t=>['words','review','grammar','questions','reading'].includes(t))&&JSON.stringify(s).length<300
}

// Only a small allowlisted snapshot is stored on the authenticated push device.
// Never accept question answers, logs or another device's identity through this route.
export function cleanReminderSummary(s){
 if(!validSummary(s)||new Set(s.done).size!==s.done.length)return null
 const date=new Date(s.day+'T00:00:00Z')
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==s.day)return null
 return {day:s.day,hour:s.hour,left:s.left,due:s.due,done:[...s.done].sort(),weak:s.weak}
}
export async function updateReminderSummary(tx,device,legacy,hash,summary){
 let snap=await tx.get(device)
 if(!snap.exists)snap=await tx.get(legacy)
 if(!snap.exists||!matchesSecret(snap.data().hash,hash))return false
 const previous=snap.data().reminderSummary
 // Do not let a stale offline tab replace a newer day's state.
 if(previous?.day>summary.day)return true
 if(JSON.stringify(previous)!==JSON.stringify(summary))tx.update(snap.ref,{reminderSummary:summary})
 return true
}
export function deviceReminder(data,legacySummary,day,hour){
 return reminder(data.reminderSummary??(data.coach?legacySummary:null),day,hour)
}
