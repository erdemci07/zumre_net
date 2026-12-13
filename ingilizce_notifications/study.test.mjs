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
