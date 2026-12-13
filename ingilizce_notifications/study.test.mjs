import {test} from 'node:test'
import assert from 'node:assert/strict'
import {authorized,validRequest,validPack,mergeQuestions,mergeProgress} from './study.mjs'
const q={schemaVersion:1,id:'yokdil-fen-2019-2-01',source:{kind:'archive',sessionId:'yokdil-fen-2019-2',number:1},type:'grammar',difficulty:'foundation',topics:['test'],stem:'Test _____.',options:['A','B','C','D','E'].map(id=>({id,text:id,explanationTr:'örnek'})),answer:'A',explanationTr:'örnek',translationTr:'örnek',miniLessonTr:'örnek',strategyTr:'örnek',vocabulary:[{word:'test',partOfSpeech:'isim',meaningTr:'örnek',family:[],exampleEn:'test',exampleTr:'örnek'}],review:{status:'draft'}}
const pack={version:1,title:'Test',questions:[q],answerKey:{[q.id]:'A'}}
const request={revision:-1,seedAttempts:{},changes:{},seedDays:{},days:{}}
test('only exact high entropy bearer authorizes',()=>{const key='a'.repeat(64);assert.equal(authorized('Bearer '+key,key),true);assert.equal(authorized('Bearer '+key,'b'.repeat(64)),false);assert.equal(authorized('Bearer 1234','1234'),false)})
test('validates source and key',()=>{assert.equal(validPack(pack),true);assert.equal(validPack({...pack,answerKey:{[q.id]:'B'}}),false);assert.equal(validPack({...pack,questions:[{...q,source:{...q.source,number:81}}]}),false)})
test('rejects malformed progress and dates',()=>{assert.equal(validRequest(request),true);assert.equal(validRequest({...request,changes:{bad:'A'}}),false);assert.equal(validRequest({...request,days:{'2026-02-30':['words']}}),false)})
test('merges idempotently and rejects conflicts',()=>{assert.equal(mergeQuestions([],[q]).writes.length,1);assert.equal(mergeQuestions([q],[q]).writes.length,0);assert.throws(()=>mergeQuestions([q],[{...q,answer:'B'}]),/conflict/)})
test('migration does not overwrite cloud; explicit edit does',()=>{const old={attempts:{[q.id]:'B'},days:{'2026-12-12':['words']}};assert.deepEqual(mergeProgress(old,{...request,seedAttempts:{[q.id]:'A'},seedDays:{'2026-12-12':[]}}),old);assert.deepEqual(mergeProgress(old,{...request,changes:{[q.id]:'C'},days:{'2026-12-12':[]}}),{attempts:{[q.id]:'C'},days:{'2026-12-12':[]}})})

import {issue,redeem,device,reminder,journal,validLog} from './coach.mjs'
test('invitation expires, cannot be reused, does not grant owner authority',async()=>{
 let record
 const ref={set:v=>{record=v}}
 const db={runTransaction:fn=>fn({get:()=>({data:()=>record}),update:(_,v)=>Object.assign(record,v)})}
 const key='f'.repeat(64),{code}=await issue(ref,key)
 assert.equal(await redeem(db,ref,key,'d'.repeat(64)),null)
 const {credential}=await redeem(db,ref,key,code)
 assert.equal(await redeem(db,ref,key,code),null)
 assert.equal(device('Bearer '+credential,key),true)
 assert.equal(device('Bearer '+credential,'c'.repeat(64)),false)
 assert.equal(authorized('Bearer '+credential,key),false)
 const next=await issue(ref,key)
 record.expires=1
 assert.equal(await redeem(db,ref,key,next.code),null)
})
test('personalized reminders respect time and completion',()=>{
 const s={hour:8,day:'2026-12-13',due:5,done:[]}
 assert.equal(reminder(s,s.day,19),null)
 assert.match(reminder(s,s.day,8),/5 kart/)
 s.done=['grammar','words','review','reading','questions']
 assert.equal(reminder(s,s.day,8),null)
 assert.equal(reminder(null,s.day,8),null)
})
test('second client downloads only missing pages',async()=>{
 const db={collection:()=>({doc:id=>id})},meta={},store={}
 const tx={get:id=>({data:()=>store[id]}),create:(id,d)=>{store[id]=d},set:(_,d)=>Object.assign(meta,d)}
 const events=[[Date.now()+'-' + crypto.randomUUID(),'2026-12-13','rate','river','3']]
 assert.ok(validLog({cursor:0,events}))
 assert.equal((await journal(db,tx,meta,{cursor:0,events})).cursor,1)
 assert.deepEqual((await journal(db,tx,meta,{cursor:0,events:[]})).events,events)
 assert.deepEqual((await journal(db,tx,meta,{cursor:1,events:[]})).events,[])
})

import {studyHandler} from './study.mjs'
test('private API round trip, incremental revision and invitation boundaries',async()=>{
 const store=new Map()
 const db={collection:path=>({doc:id=>path+'/'+id,limit:()=>({path})}),runTransaction:async fn=>{
 const staging=new Map()
 const result=await fn({
 get:id=>{
 assert.equal(staging.size,0)
 if(id.path)return {docs:[...store].filter(([k])=>k.startsWith(id.path+'/')).map(([,v])=>({data:()=>v}))}
 return {data:()=>store.get(id)}
 },
 set:(id,data,opt)=>staging.set(id,{...(opt?.merge?staging.get(id)??store.get(id):{}),...data}),
 update:(id,data)=>staging.set(id,{...store.get(id),...data}),
 create:(id,data)=>{assert.ok(!store.has(id));staging.set(id,data)}
 })
 for(const [k,v] of staging)store.set(k,v)
 return result
 }}
 const key='9'.repeat(64),api=studyHandler(db,{value:()=>key})
 const call=async(body,auth,origin='https://ingilizce-07.web.app')=>{
 const res={set(){},status(code){this.code=code;return this},json(data){return {status:this.code??200,data}}}
 return api({body,method:'POST',get:k=>k==='origin'?origin:'Bearer '+auth},res)
 }
 assert.equal((await call(request,'')).status,401)
 assert.equal((await call(request,key,'https://invalid.example')).status,403)
 const events=[[Date.now()+'-'+crypto.randomUUID(),'2026-12-13','rate','river','2']]
 const a=await call({...request,pack,cursor:0,events},key)
 assert.equal(a.data.revision,1)
 const b=await call({...request,cursor:0,events:[]},key)
 assert.deepEqual(b.data.events,events)
 assert.equal(b.data.pack.questions.length,1)
 const c=await call({...request,revision:1,cursor:1,events:[]},key)
 assert.equal(c.data.pack,undefined)
 assert.deepEqual(c.data.events,[])
 assert.equal((await call({...request,events:[['invalid']],cursor:1},key)).status,400)
 assert.equal((await call({...request,pack:{...pack,questions:[{...q,stem:'Conflict'}]}},key)).status,409)
 assert.equal(store.get('studyQuestions/'+q.id).stem,q.stem)
})

test('public catalog reads only questions and catalog revision, never student data or secrets',async()=>{
 const ids={'2019-2':80,'2020-1':80,'2020-2':80,'2021-1':80,'2021-2':80,'2022-1':[1,8,16,33,43,51,56,61],'2022-2':[5,11,16,32,43,52,57,63],'2023-1':[5,10,15,38,45,49,58,60],'2023-2':[1,8,14,33,45,48,55,62],'2024-1':[3,12,16,31,42,49,56,63],'2024-2':[6,10,17,32,46,51,57,62],'2025-1':[4,10,15,34,45,53,57,64],'2026-1':[3,8,19,36,46,52,54,61],'2026-2':[1,9,14,36,45,51,57,61]}
 const qs=Object.entries(ids).flatMap(([session,n])=>(typeof n==='number'?Array.from({length:n},(_,i)=>i+1):n).map(number=>{
 const sessionId='yokdil-fen-'+session,id=sessionId+'-'+String(number).padStart(2,'0')
 return {...q,id,source:{kind:'archive',sessionId,number},stem:'Test '+id+' _____.',privateExtra:'must not leak'}
 }))
 let reads=0
 const db={collection:path=>({doc:id=>path+'/'+id,limit:()=>path}),runTransaction:fn=>fn({get:id=>{
 reads++
 if(id==='studyControl/catalog')return {data:()=>({revision:3,summary:{private:true}})}
 assert.equal(id,'studyQuestions')
 return {docs:qs.map(x=>({data:()=>x}))}
 }})}
 const api=studyHandler(db,{value:()=>{throw Error('secret read')}})
 const call=async(query)=>api({method:'GET',query},{set(){},status(code){this.code=code;return this},json(data){return {status:this.code??200,data}}})
 const a=await call({catalog:'1'})
 assert.equal(a.status,200)
 assert.equal(a.data.count,472)
 assert.equal(a.data.pack.questions.length,472)
 assert.equal(a.data.pack.questions[0].privateExtra,undefined)
 assert.deepEqual(Object.keys(a.data).sort(),['count','pack','revision'])
 assert.deepEqual((await call({catalog:'1',meta:'1'})).data,{count:472,revision:3})
 assert.equal(reads,2)
 qs.pop()
 const incomplete=studyHandler(db,{value:()=>{throw Error('secret read')}})
 const response=await incomplete({method:'GET',query:{catalog:'1'}},{set(){},status(code){this.code=code;return this},json(data){return {status:this.code??200,data}}})
 assert.equal(response.status,503)
})

import {cleanReminderSummary,updateReminderSummary,deviceReminder} from './coach.mjs'
test('anonymous push summaries are allowlisted and device-specific',async()=>{
 const day='2026-12-13',a='a'.repeat(64),b='b'.repeat(64)
 const first={day,hour:9,left:4,due:8,done:[],weak:false}
 const second={day,hour:21,left:0,due:0,done:['words','review','grammar','questions','reading'],weak:false}
 const store={a:{hash:a},b:{hash:b}},writes=[]
 const tx={get:id=>({exists:!!store[id],ref:id,data:()=>store[id]}),update:(id,v)=>{writes.push(id);Object.assign(store[id],v)}}
 const clean=cleanReminderSummary({...first,answers:{private:'A'}})
 assert.deepEqual(clean,first)
 assert.equal(cleanReminderSummary({...first,day:'2026-02-30'}),null)
 assert.equal(cleanReminderSummary({...first,done:['words','words']}),null)
 assert.equal(cleanReminderSummary({...first,hour:24}),null)
 assert.equal(await updateReminderSummary(tx,'a','legacy',b,clean),false)
 assert.equal(await updateReminderSummary(tx,'a','legacy',a,clean),true)
 assert.equal(await updateReminderSummary(tx,'b','legacy',b,cleanReminderSummary(second)),true)
 assert.equal(await updateReminderSummary(tx,'a','legacy',a,clean),true)
 assert.deepEqual(writes,['a','b'])
 assert.equal(await updateReminderSummary(tx,'a','legacy',a,{...clean,day:'2026-12-12'}),true)
 assert.equal(store.a.reminderSummary.day,day)
 assert.match(deviceReminder(store.a,second,day,9),/8 kart/)
 assert.equal(deviceReminder(store.a,second,day,19),null)
 assert.equal(deviceReminder(store.b,first,day,21),null)
 assert.equal(deviceReminder(store.b,first,'2026-12-14',21),'Bugünkü çalışma planın hazır.')
 assert.equal(deviceReminder({coach:false},first,day,9),null)
 assert.equal(deviceReminder({coach:false},first,day,19),'Bugünkü çalışma planın hazır.')
 assert.match(deviceReminder({coach:true},first,day,9),/8 kart/)
})
