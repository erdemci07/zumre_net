import {deviceReminder,cleanReminderSummary,updateReminderSummary} from './coach.mjs'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { defineSecret } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import webpush from 'web-push'
import { digest, matchesSecret, validToken, validSubscription, turkeyDay, canTest, canDispatch, canRegister, MAX_DEVICES } from './rules.mjs'

const app = initializeApp({projectId:'zumrenet-657e1'})
const db = getFirestore(app, 'ingilizce-notifications')
const devices = db.collection('push')
const legacy = devices.doc('student')
const registrationLimit = db.collection('pushControl').doc('registration')
const publicKey = defineSecret('INGILIZCE_PUSH_VAPID_PUBLIC')
const privateKey = defineSecret('INGILIZCE_PUSH_VAPID_PRIVATE')
const origins = new Set(['https://ingilizce-07.web.app','https://ingilizce-07.firebaseapp.com'])
const runtime = 'ingilizce-notifications@zumrenet-657e1.iam.gserviceaccount.com'
const base = {region:'us-central1',memory:'256MiB',timeoutSeconds:30,maxInstances:1,serviceAccount:runtime}
const error = (res,status,message) => res.status(status).json({error:message})
function cors(req,res) {
  const origin = req.get('origin')
  res.set('Vary','Origin')
  res.set('Cache-Control','no-store')
  if (origin && !origins.has(origin)) return false
  if (origin) res.set('Access-Control-Allow-Origin',origin)
  res.set('Access-Control-Allow-Methods','GET, POST, OPTIONS')
  res.set('Access-Control-Allow-Headers','Content-Type')
  return true
}
async function send(subscription, test, body) {
  if (!validSubscription(subscription)) throw new Error('Invalid stored subscription')
  webpush.setVapidDetails('https://ingilizce-07.web.app',publicKey.value(),privateKey.value())
  return webpush.sendNotification(subscription,JSON.stringify({
    notification:{title:test?'İngilizce Koçum · Deneme':'İngilizce Koçum',
      body:test?'Bildirim bağlantın hazır.':body},
    data:{link:'/',kind:test?'test':'daily'},
  }),{TTL:test?120:3600,urgency:'normal',timeout:10000})
}
async function removeExpired(device, hash, endpoint) {
  await db.runTransaction(async tx => {
    const snap = await tx.get(device)
    if (snap.exists && matchesSecret(snap.data().hash,hash) &&
        snap.data().subscription.endpoint === endpoint) tx.delete(device)
  })
}
async function deliver(device,data,test,body) {
  try { await send(data.subscription,test,body); return true }
  catch(e) {
    console.warn('English push failed',{status:Number(e.statusCode)||0})
    if (e.statusCode===404 || e.statusCode===410) await removeExpired(device,data.hash,data.subscription.endpoint)
    return false
  }
}
export const ingilizcePushApi = onRequest({...base,invoker:'public',secrets:[publicKey,privateKey]},async(req,res)=>{
  if (!cors(req,res)) return error(res,403,'Bu siteye izin yok.')
  if (req.method==='OPTIONS') return res.status(204).end()
  if (req.method==='GET') return res.json({vapidPublicKey:publicKey.value()})
  if (req.method!=='POST') return error(res,405,'Yöntem desteklenmiyor.')
  try {
    const b=req.body
    if (!b || typeof b!=='object' || Array.isArray(b) || JSON.stringify(b).length>10000 ||
        !validToken(b.deviceSecret)) return error(res,400,'Geçersiz istek.')
    const hash=digest(b.deviceSecret)
    const device=devices.doc(hash)
    if (b.action==='subscribe') {
      if (!validSubscription(b.subscription)) return error(res,400,'Abonelik geçersiz.')
      const outcome=await db.runTransaction(async tx=>{
        const current=await tx.get(device)
        const old=await tx.get(legacy)
        const migrating=!current.exists && old.exists && matchesSecret(old.data().hash,hash)
        const existing=current.exists ? current.data() : migrating ? old.data() : null
        const duplicates=await tx.get(devices.where('subscription.endpoint','==',b.subscription.endpoint).limit(2))
        if (duplicates.docs.some(d=>d.id!==device.id && !(migrating && d.id===legacy.id)))
          return 'duplicate'
        if (!existing) {
          const all=await tx.get(devices.limit(MAX_DEVICES))
          const limit=await tx.get(registrationLimit)
          const today=turkeyDay(new Date())
          const state=limit.data()||{}
          const count=state.day===today ? state.count : 0
          if (!canRegister(all.size,count)) return 'limited'
          tx.set(registrationLimit,{day:today,count:count+1})
        }
        tx.set(device,{hash,coach:existing?.coach===true,subscription:{endpoint:b.subscription.endpoint,
          keys:{p256dh:b.subscription.keys.p256dh,auth:b.subscription.keys.auth}},
          lastTestAt:existing?.lastTestAt??null,lastDay:existing?.lastDay??null,
          ...(existing?.reminderSummary?{reminderSummary:existing.reminderSummary}:{})})
        if (migrating) tx.delete(legacy)
        return 'ok'
      })
      if (outcome==='duplicate') return error(res,409,'Bu tarayıcı aboneliği başka bir cihaz anahtarına bağlı.')
      if (outcome==='limited') return error(res,429,'Yeni cihaz kayıt sınırına ulaşıldı. Daha sonra tekrar dene.')
      return res.json({ok:true})
    }
    if (b.action==='summary') {
      const summary=cleanReminderSummary(b.summary)
      if (!summary) return error(res,400,'Çalışma özeti geçersiz.')
      const ok=await db.runTransaction(tx=>updateReminderSummary(tx,device,legacy,hash,summary))
      return ok?res.json({ok:true}):error(res,403,'Cihaz eşleştirilmemiş.')
    }
    if (!['unsubscribe','test','status'].includes(b.action)) return error(res,400,'Bilinmeyen işlem.')
    const result=await db.runTransaction(async tx=>{
      let snap=await tx.get(device)
      if (!snap.exists) snap=await tx.get(legacy)
      if (!snap.exists || !matchesSecret(snap.data().hash,hash)) return {status:403}
      const data=snap.data()
      if (b.action==='unsubscribe') tx.delete(snap.ref)
      if (b.action==='test') {
        const now=Date.now()
        if (!canTest(data.lastTestAt??undefined,now)) return {status:429}
        tx.update(snap.ref,{lastTestAt:now})
      }
      return {status:200,data,ref:snap.ref}
    })
    if (result.status===403) return error(res,403,'Cihaz eşleştirilmemiş.')
    if (result.status===429) return error(res,429,'Bir dakika bekleyin.')
    if (b.action==='test' && !(await deliver(result.ref,result.data,true))) return error(res,502,'Push sağlayıcısı bildirimi kabul etmedi.')
    return res.json({ok:true})
  } catch(e) {
    console.error('English push API failed',{code:typeof e.code==='number'?e.code:0})
    return error(res,500,'Bildirim sunucusu hatası.')
  }
})
export const dispatchIngilizceReminders=onSchedule({...base,
  schedule:'0 * * * *',timeZone:'Europe/Istanbul',retryCount:0,timeoutSeconds:120,
  secrets:[publicKey,privateKey]},async()=>{
  const today=turkeyDay(new Date())
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',hourCycle:'h23'}).format(new Date()))
  const summary=(await db.collection('studyControl').doc('catalog').get()).data()?.summary
  const snapshot=await devices.limit(MAX_DEVICES).get()
  for (let i=0;i<snapshot.docs.length;i+=5) {
    const results=await Promise.allSettled(snapshot.docs.slice(i,i+5).map(async entry=>{
      const initial=entry.data()
      if(!canDispatch(initial.lastDay,today)||!deviceReminder(initial,summary,today,hour))return
      const data=await db.runTransaction(async tx=>{
        const snap=await tx.get(entry.ref)
        if (!snap.exists || !canDispatch(snap.data().lastDay,today)) return null
        const body=deviceReminder(snap.data(),summary,today,hour)
        if(!body)return null
        tx.update(entry.ref,{lastDay:today})
        return {...snap.data(),body}
      })
      if (data) await deliver(entry.ref,data,false,data.body)
    }))
    for (const result of results) if (result.status==='rejected')
      console.warn('English push dispatch failed')
  }
})

import { studyHandler } from './study.mjs'
const studyKey=defineSecret('INGILIZCE_STUDY_ACCESS_KEY')
export const ingilizceStudyApi=onRequest({...base,invoker:'public',memory:'512MiB',timeoutSeconds:60,secrets:[studyKey]},studyHandler(db,studyKey))
