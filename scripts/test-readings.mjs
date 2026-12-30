import {test} from 'node:test'
import assert from 'node:assert/strict'
import {samples,displayState,labReadings,readLocalOutput} from './lab-readings.mjs'

const now=Date.parse('2026-12-28T17:33:28+08:00')/1000
const device={lab_id:'LAB-001',id:'CAL-DF6373',driver:'gdw12335',kind:'calibrator',
  simulation:false,online:true,device_info:{device_model:'DF6373'}}
const state={devices:[device],agent_online:true}
const reading={data_time:'2026-12-28 17:33:28',ua:'220.3575',ia:'0.9989',pa:'220.1133',
  ub:221,ib:1,pb:221,uc:222,ic:1,pc:222,freq:'50.0000',error1:'-0.1402',meter_addr:'PRIVATE'}
const cmd={device_id:device.id,status:'COMPLETED',action:'gdw_realtime_read',
  created_at:now,operator_id:'PRIVATE',result:{simulation:false,readback:reading}}
const pulse={...cmd,action:'gdw_pulse_error_read',
  result:{simulation:false,readback:{groups:[reading,{...reading,data_time:'2026-12-28 17:33:25'}]}}}

test('DF6373 pulse results are historical, sorted, limited and stripped of private fields',()=>{
  const result=displayState(state,samples([pulse,pulse]),now)
  assert.equal(result.status,'online')
  assert.equal(result.records.length,2)
  assert.deepEqual(result.records[0],{time:reading.data_time,kind:'pulse',liveMs:0,
    phases:[[220.3575,0.9989,220.1133],[221,1,221],[222,1,222]],frequency:50,error:-0.1402})
  assert.ok(!JSON.stringify(result).includes('PRIVATE'))
  assert.equal(samples(Array.from({length:25},(_,i)=>({...cmd,result:{simulation:false,
    readback:{...reading,data_time:'2026-12-28 17:33:'+String(i).padStart(2,'0')}}}))).length,10)
})
test('only fresh real-time data from an online device is live',()=>{
  const rows=samples([cmd])
  assert.equal(displayState(state,rows,now+2).records[0].liveMs,6000)
  assert.equal(displayState(state,rows,now+8).records[0].liveMs,0)
  assert.equal(displayState(state,rows,now-60).records[0].liveMs,0)
  for(const row of [{...rows[0],stamp:now-300},{...rows[0],requested:now-300}]){
    assert.equal(displayState(state,[row],now).records[0].liveMs,0)
  }
  for(const [change,status] of [[{agent_online:false},'disconnected'],
    [{devices:[{...device,online:false}]},'offline'],[{devices:[{...device,fault:'PRIVATE'}]},'fault']]){
    const result=displayState({...state,...change},rows,now)
    assert.equal(result.status,status)
    assert.equal(result.records[0].liveMs,0)
  }
})
test('ignore simulations, unrelated devices, bad fields, unfinished commands and wrong models',()=>{
  for(const change of [{device_id:'CAL-001'},{action:'gdw_realtime_set'},{status:'UNKNOWN'},
    {result:{simulation:true,readback:reading}},{result:{readback:reading}},
    {result:{simulation:false,readback:{...reading,ua:'garbage'}}},
    {result:{simulation:false,readback:{...reading,data_time:'bad'}}}]){
    assert.deepEqual(samples([{...cmd,...change}]),[])
  }
  for(const change of [{lab_id:'other'},{driver:'mock'},{simulation:true},{device_info:{device_model:'other'}}]){
    assert.deepEqual(displayState({...state,devices:[{...device,...change}]},samples([cmd]),now),
      {status:'unbound',records:[],source:{status:'unconfigured'}})
  }
})
test('actual source samples stay independent of DF6373 history, settings and identity',()=>{
  const actual={sampled_at:now,complete:false,voltage:['219.95','219.97','219.98'],
    current:['005.0004','005.0001','005.0007'],active_power:['+00549.24','+00549.69','+00550.56'],
    reactive_power:['-00952.12','+00951.98','+00951.75'],total_active_power:'+01649.50',private:'PRIVATE'}
  const source={kind:'source',driver:'three_phase_source',lab_id:'LAB-001',simulation:false,
    online:true,actual_output:actual,readback:{frequency:60,voltage:[1,2,3]},connection:'PRIVATE'}
  const snapshot=(devices,at=now)=>displayState({devices,agent_online:true},samples([pulse]),at)
  const only=snapshot([source],now+2)
  assert.equal(only.status,'unbound')
  assert.deepEqual(only.source,{status:'online',sampledAt:now,liveMs:3000,complete:false,totalActive:1649.5,
    phases:[[219.95,5.0004,549.24,-952.12],[219.97,5.0001,549.69,951.98],[219.98,5.0007,550.56,951.75]]})
  assert.equal(snapshot([source,device]).records.length,2)
  const angles={ua_ia:'000.25',ub_ib:'000.00',uc_ic:'359.98',extra:'PRIVATE'}
  const measured=snapshot([{...source,actual_output:{...actual,angles}}]).source
  assert.deepEqual(measured.angles,[.25,0,359.98])
  assert.equal(JSON.stringify(measured).includes('PRIVATE'),false)
  assert.equal(snapshot([{...source,actual_output:{...actual,angles:{...angles,ua_ia:''}}}]).source.angles,undefined)
  assert.deepEqual(snapshot([source],now+5).source,{status:'stale'})
  assert.deepEqual(snapshot([source,source]).source,{status:'ambiguous'})
  assert.deepEqual(displayState({devices:[source],agent_online:false},[],now).source,{status:'disconnected'})
  for(const [change,status] of [[{online:false},'offline'],[{fault:'PRIVATE'},'fault'],
    [{lab_id:'other'},'unconfigured'],[{simulation:true},'unconfigured'],[{driver:'mock'},'unconfigured'],
    [{actual_output:undefined},'waiting'],[{actual_output:{...actual,current:['',0,0]}},'invalid'],
    [{actual_output:{...actual,sampled_at:now+10}},'stale']]){
    assert.deepEqual(snapshot([{...source,...change}]).source,{status})
  }
})
test('the local reader yields to the lab and stops on emergency, ambiguity and lost heartbeat',async()=>{
  const mock={kind:'source',lab_id:'LAB-001',driver:'mock',id:'SRC-001',simulation:true}
  const actual={...mock,driver:'three_phase_source',simulation:false}
  const lab={...state,devices:[mock,device],estop:false}
  let reads=0,closes=0
  const reader={read:async()=>{reads++;return null},close:()=>closes++}
  assert.equal(await readLocalOutput(lab,reader),null)
  assert.deepEqual(displayState({...lab,localOutput:null},[],now).source,{status:'offline'})
  for(const change of [{estop:true},{agent_online:false},{devices:[]},{devices:[actual]},
    {devices:[actual,mock]},{devices:[{...mock,id:'other'}]}]){
    assert.equal(await readLocalOutput({...lab,...change},reader),undefined)
  }
  assert.equal(reads,1)
  assert.equal(closes,6)
})
test('only fixed same-origin reads are accepted and simultaneous viewers share observer requests',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const path=new URL(url).pathname
    calls.push([options.method||'GET',path])
    const body=path==='/api/auth/login'?{token:'PRIVATE',user:{role:'observer'}}:
      path==='/api/state'?state:[pulse]
    return Response.json(body)
  })
  const original=process.env.SHOWROOM_OBSERVER_PASSWORD
  process.env.SHOWROOM_OBSERVER_PASSWORD='test'
  t.after(()=>{
    if(original===undefined)delete process.env.SHOWROOM_OBSERVER_PASSWORD
    else process.env.SHOWROOM_OBSERVER_PASSWORD=original
  })
  const headers={host:'127.0.0.1:4176','x-showroom':'readings','sec-fetch-site':'same-origin'}
  async function request(change={}){
    const res={setHeader(){},writeHead(status){this.status=status;return this},end(body){this.body=body}}
    await labReadings({method:'GET',url:'/api/lab/readings',headers,...change},res)
    return res
  }
  assert.equal((await request({method:'POST'})).status,403)
  assert.equal((await request({headers:{...headers,origin:'https://example.com'}})).status,403)
  assert.equal((await request({url:'/api/lab/readings?device=other'})).status,400)
  assert.equal(calls.length,0)
  for(const res of await Promise.all([request(),request(),request()])){
    assert.equal(res.status,200)
    assert.ok(!res.body.includes('PRIVATE'))
    assert.equal(JSON.parse(res.body).records.length,2)
  }
  assert.deepEqual(calls,[['POST','/api/auth/login'],['GET','/api/state'],['GET','/api/commands']])
})
