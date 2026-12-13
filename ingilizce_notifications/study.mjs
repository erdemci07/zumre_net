import {issue,redeem,device,journal,validLog,validSummary} from './coach.mjs'
import { digest, matchesSecret, validToken } from './rules.mjs'
export const MAX_BYTES=4_000_000
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const str=v=>typeof v==='string'&&v.trim().length>0
const strings=v=>Array.isArray(v)&&v.every(str)
const letters=['A','B','C','D','E']
const tasks=['words','review','grammar','questions','reading']
const full=Array.from({length:80},(_,i)=>i+1)
const sessions={
 '2019-2':full,'2020-1':full,'2020-2':full,'2021-1':full,'2021-2':full,
 '2022-1':[1,8,16,33,43,51,56,61],'2022-2':[5,11,16,32,43,52,57,63],
 '2023-1':[5,10,15,38,45,49,58,60],'2023-2':[1,8,14,33,45,48,55,62],
 '2024-1':[3,12,16,31,42,49,56,63],'2024-2':[6,10,17,32,46,51,57,62],
 '2025-1':[4,10,15,34,45,53,57,64],'2026-1':[3,8,19,36,46,52,54,61],
 '2026-2':[1,9,14,36,45,51,57,61]
}
export function authorized(header,key){
 const token=typeof header==='string'&&header.startsWith('Bearer ')?header.slice(7):''
 return validToken(token)&&validToken(key)&&matchesSecret(digest(token),digest(key))
}
function archiveId(id){
 const m=typeof id==='string'&&id.match(/^yokdil-fen-(\d{4}-[12])-(\d{2})$/)
 return !!m&&!!sessions[m[1]]?.includes(Number(m[2]))
}
const validId=id=>archiveId(id)||/^original-[a-z0-9-]{1,80}$/.test(id)
const normalize=s=>s.trim().replace(/\s+/g,' ').toLowerCase()
function validQuestion(q){
 if(!obj(q)||q.schemaVersion!==1||!archiveId(q.id)||!obj(q.source)||q.source.kind!=='archive'||
 q.id!==q.source.sessionId+'-'+String(q.source.number).padStart(2,'0')||!Number.isInteger(q.source.number)||
 !['vocabulary','grammar','cloze','sentence-completion','translation-en-tr','translation-tr-en','paragraph-completion','irrelevant-sentence','reading'].includes(q.type)||
 !['foundation','intermediate','advanced'].includes(q.difficulty)||!strings(q.topics)||!q.topics.length||
 new Set(q.topics.map(normalize)).size!==q.topics.length||
 !['stem','explanationTr','translationTr','miniLessonTr','strategyTr'].every(k=>str(q[k]))||
 (['reading','cloze','paragraph-completion','irrelevant-sentence'].includes(q.type)&&!str(q.passage))||
 (q.passage!==undefined&&!str(q.passage))||(q.hintTr!==undefined&&!str(q.hintTr))||
 !letters.includes(q.answer)||!Array.isArray(q.options)||q.options.length!==5||
 !q.options.every((o,i)=>obj(o)&&o.id===letters[i]&&str(o.text)&&str(o.explanationTr))||
 new Set(q.options.map(o=>normalize(o.text))).size!==5||
 !Array.isArray(q.vocabulary)||!q.vocabulary.length||!q.vocabulary.every(v=>obj(v)&&['word','partOfSpeech','meaningTr','exampleEn','exampleTr'].every(k=>str(v[k]))&&strings(v.family))||
 new Set(q.vocabulary.map(v=>normalize(v.word))).size!==q.vocabulary.length||
 !obj(q.review)||!['draft','reviewed'].includes(q.review.status)||
 (q.review.status==='reviewed'&&(!str(q.review.reviewer)||!str(q.review.evidence)||!validDay(q.review.date))))return false
 if(q.learning!==undefined){
 const l=q.learning
 if(!obj(l)||!Array.isArray(l.segments)||l.segments.length<2||l.segments.length>120||!l.segments.every(s=>obj(s)&&str(s.en)&&str(s.tr))||
 !Array.isArray(l.steps)||l.steps.length!==3||!l.steps.every(s=>obj(s)&&str(s.title)&&str(s.text)))return false
 if(['grammar','vocabulary'].includes(q.type)){
 const blanks=q.stem.match(/_{3,}|-{4,}/g)??[]
 const correct=q.options.find(o=>o.id===q.answer).text
 const answers=blanks.length===1?[correct]:correct.split(/\s*\/\s*/)
 if(blanks.length&&blanks.length===answers.length){
 let i=0
 if(normalize(q.stem.replace(/_{3,}|-{4,}/g,()=>answers[i++]))!==normalize(l.segments.map(s=>s.en).join(' ')))return false
 }
 }
 }
 return Buffer.byteLength(JSON.stringify(q))<=100_000
}
function validDay(d){
 if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false
 const date=new Date(d+'T00:00:00Z')
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===d
}
function validAttempts(a){return obj(a)&&Object.keys(a).length<=600&&Object.entries(a).every(([id,v])=>validId(id)&&letters.includes(v))}
function validDays(d){return obj(d)&&Object.keys(d).length<=730&&Object.entries(d).every(([day,done])=>validDay(day)&&Array.isArray(done)&&done.length<=5&&new Set(done).size===done.length&&done.every(t=>tasks.includes(t)))}
export function validRequest(b){
 return obj(b)&&Number.isInteger(b.revision)&&b.revision>=-1&&
 validAttempts(b.seedAttempts)&&validAttempts(b.changes)&&validDays(b.seedDays)&&validDays(b.days)&&
 (b.pack===undefined||validPack(b.pack))
}
export function validPack(p){
 return obj(p)&&p.version===1&&str(p.title)&&Array.isArray(p.questions)&&p.questions.length>0&&p.questions.length<=472&&
 obj(p.answerKey)&&Object.keys(p.answerKey).length===p.questions.length&&
 p.questions.every(q=>validQuestion(q)&&Object.hasOwn(p.answerKey,q.id)&&p.answerKey[q.id]===q.answer)&&
 new Set(p.questions.map(q=>q.id)).size===p.questions.length&&
 new Set(p.questions.map(q=>normalize((q.passage?q.passage+' ':'')+q.stem))).size===p.questions.length&&
 Buffer.byteLength(JSON.stringify(p))<=MAX_BYTES
}
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';return JSON.stringify(v)}
function core(q){const copy={...q};delete copy.learning;return stable(copy)}
export function mergeQuestions(old,incoming){
 const map=new Map(old.map(q=>[q.id,q])), writes=[]
 for(const q of incoming){
 const prev=map.get(q.id)
 if(prev&&core(prev)!==core(q))throw new Error('conflict')
 const next=prev?.learning&&!q.learning?prev:q
 if(!prev||stable(prev)!==stable(next)){map.set(q.id,next);writes.push(next)}
 }
 const questions=[...map.values()].sort((a,b)=>a.id.localeCompare(b.id))
 const pack=questions.length?{version:1,title:'Çıkmış soru çalışma paketleri',questions,answerKey:Object.fromEntries(questions.map(q=>[q.id,q.answer]))}:null
 if(pack&&!validPack(pack))throw new Error('invalid catalog')
 return {pack,writes}
}
export function mergeProgress(old,b){
 // Initial migration fills missing entries; explicit edits win on server commit.
 const attempts={...b.seedAttempts,...(old.attempts??{}),...b.changes}
 const days={...b.seedDays,...(old.days??{}),...b.days}
 if(!validAttempts(attempts)||!validDays(days))throw new Error('progress limit')
 return {attempts,days}
}
export function studyHandler(db,secret){
 const meta=db.collection('studyControl').doc('catalog')
 const progress=db.collection('studyControl').doc('student')
 const collection=db.collection('studyQuestions')

 // Public catalog is read-only and isolated from student records, invitations and secrets.
 // Coalesce concurrent cold reads and reuse the validated snapshot for two minutes.
 let cached,loading
 async function publicCatalog(){
  if(cached&&cached.until>Date.now())return cached.value
  if(!loading)loading=db.runTransaction(async tx=>{
   const m=await tx.get(meta)
   const docs=await tx.get(collection.limit(473))
   const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(o,k)).map(k=>[k,o[k]]))
   const questions=docs.docs.map(d=>{
    const q=d.data()
    const out=pick(q,['schemaVersion','id','type','difficulty','topics','stem','passage','answer','explanationTr','translationTr','miniLessonTr','strategyTr','hintTr'])
    out.source=pick(q.source,['kind','sessionId','number'])
    out.options=q.options.map(o=>pick(o,['id','text','explanationTr']))
    out.vocabulary=q.vocabulary.map(v=>pick(v,['word','partOfSpeech','meaningTr','family','exampleEn','exampleTr']))
    out.review=pick(q.review,['status','reviewer','date','evidence'])
    if(q.learning)out.learning={segments:q.learning.segments.map(x=>pick(x,['en','tr'])),steps:q.learning.steps.map(x=>pick(x,['title','text']))}
    return out
   })
   const {pack}=mergeQuestions([],questions)
   if(pack?.questions.length!==472)throw Error('incomplete catalog')
   return {revision:m.data()?.revision??0,count:472,pack}
  }).then(value=>{cached={value,until:Date.now()+120000};return value}).finally(()=>{loading=undefined})
  return loading
 }
 return async(req,res)=>{
 if(req.method==='GET'&&req.query?.catalog==='1'){
  res.set('Access-Control-Allow-Origin','*')
  try{
   const value=await publicCatalog()
   res.set('Cache-Control','public, max-age=120, s-maxage=120')
   return res.json(req.query.meta==='1'?{revision:value.revision,count:value.count}:value)
  }catch{
   res.set('Cache-Control','no-store')
   return res.status(503).json({error:'Soru arşivi şu anda hazır değil.'})
  }
 }
 res.set('Cache-Control','private, no-store')
 res.set('Vary','Origin')
 const origin=req.get('origin')
 if(origin&&!['https://ingilizce-07.web.app','https://ingilizce-07.firebaseapp.com'].includes(origin))return res.status(403).json({error:'Bu siteye izin yok.'})
 if(origin)res.set('Access-Control-Allow-Origin',origin)
 res.set('Access-Control-Allow-Methods','POST, OPTIONS')
 res.set('Access-Control-Allow-Headers','Authorization, Content-Type')
 if(req.method==='OPTIONS')return res.status(204).end()
 if(req.method!=='POST')return res.status(405).json({error:'Yöntem desteklenmiyor.'})
 const b=req.body
 const key=secret.value(),auth=req.get('authorization')
 const owner=authorized(auth,key)
 const invite=db.collection('studyControl').doc('invite')
 try{
 if(b?.op==='redeem'){
 const result=await redeem(db,invite,key,b.code)
 return result?res.json(result):res.status(401).json({error:'Davet geçersiz veya süresi doldu.'})
 }
 if(!owner&&!device(auth,key))return res.status(401).json({error:'Yetki geçersiz.'})
 if(b?.op==='invite'&&owner)return res.json(await issue(invite,key))
 if(!b||Buffer.byteLength(JSON.stringify(b))>MAX_BYTES+350000||!validRequest(b)||
 (b.events!==undefined&&!validLog(b))||(b.summary!==undefined&&!validSummary(b.summary)))return res.status(400).json({error:'Geçersiz çalışma verisi.'})
 const result=await db.runTransaction(async tx=>{
 const m=await tx.get(meta), p=await tx.get(progress)
 let revision=m.data()?.revision??0
 const old=p.data()??{}
 const next=mergeProgress(old,b)
 let pack, writes=[]
 let delta
 const catalog=m.data()??{}
 if(b.partial===true&&!b.pack&&b.revision>0&&b.revision===revision-1&&catalog.ids?.length){
 delta=[]
 for(const id of catalog.ids)delta.push((await tx.get(collection.doc(id))).data())
 }else if(b.pack||b.revision!==revision){
 const docs=await tx.get(collection.limit(473))
 const merged=mergeQuestions(docs.docs.map(d=>d.data()),b.pack?.questions??[])
 pack=merged.pack;writes=merged.writes
 }
 const log=await journal(db,tx,catalog,b)
 if(b.summary&&!log.more&&!log.events?.length&&stable(catalog.summary)!==stable(b.summary))tx.set(meta,{summary:b.summary},{merge:true})
 if(writes.length){
 for(const q of writes)tx.set(collection.doc(q.id),q)
 revision++;tx.set(meta,{revision,ids:writes.length<=40?writes.map(q=>q.id):[]},{merge:true})
 }
 if(stable({attempts:old.attempts??{},days:old.days??{}})!==stable(next))tx.set(progress,next)
 return {revision,...log,...(delta?{delta}:{}),...next,...(pack!==undefined?{pack}:{})}
 })
 return res.json(result)
 }catch(e){
 if(['conflict','invalid catalog','progress limit'].includes(e.message))return res.status(409).json({error:'Veri çakışması veya arşiv sınırı. Mevcut kayıtlar değiştirilmedi.'})
 console.error('English study sync failed',{code:typeof e.code==='number'?e.code:0})
 return res.status(500).json({error:'Bulut kaydı şu anda yapılamadı.'})
 }
 }
}
